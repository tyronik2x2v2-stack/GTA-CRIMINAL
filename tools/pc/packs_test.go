package main

import (
	"archive/zip"
	"bytes"
	"compress/flate"
	"crypto/aes"
	"crypto/cipher"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"hash/crc32"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

const testKey = "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f"

func seal(l packList) []byte {
	b, _ := json.Marshal(l)
	k := make([]byte, 32)
	for i := range k {
		k[i] = byte(i)
	}
	a, _ := aes.NewCipher(k)
	g, _ := cipher.NewGCM(a)
	n := make([]byte, 12)
	return g.Seal(n, n, b, nil)
}

func makePack(files ...string) (b []byte, list string) {
	var o, sums bytes.Buffer
	o.WriteString("VXMAP01\n")
	for _, v := range []uint32{1, 1, 1, uint32(len(files) / 2)} {
		binary.Write(&o, binary.LittleEndian, v)
	}
	for i := 0; i < len(files); i += 2 {
		var z bytes.Buffer
		f, _ := flate.NewWriter(&z, 9)
		f.Write([]byte(files[i+1]))
		f.Close()
		binary.Write(&o, binary.LittleEndian, uint16(len(files[i])))
		binary.Write(&o, binary.LittleEndian, uint32(len(files[i+1])))
		binary.Write(&o, binary.LittleEndian, uint32(z.Len()))
		binary.Write(&o, binary.LittleEndian, crc32.ChecksumIEEE([]byte(files[i+1])))
		o.WriteString(files[i])
		o.Write(z.Bytes())
		fmt.Fprintf(&sums, "%s %s\n", sum([]byte(files[i+1])), files[i])
	}
	return o.Bytes(), sum(sums.Bytes())
}

// сервер с докачкой, который обрывает связь
type flaky struct {
	files map[string][]byte
	sent  map[string]int
	cut   int // обрывать каждый ответ после стольких байт
	down  bool
}

func (s *flaky) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	n := strings.TrimPrefix(r.URL.Path, "/")
	b, ok := s.files[n]
	if !ok || s.down {
		w.WriteHeader(503)
		return
	}
	at := 0
	if _, err := fmt.Sscanf(r.Header.Get("Range"), "bytes=%d-", &at); err == nil {
		w.Header().Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", at, len(b)-1, len(b)))
		w.Header().Set("Content-Length", fmt.Sprint(len(b)-at))
		w.WriteHeader(206)
	} else {
		w.Header().Set("Content-Length", fmt.Sprint(len(b)))
	}
	b = b[at:]
	if s.cut > 0 && len(b) > s.cut {
		b = b[:s.cut]
	}
	s.sent[n] += len(b)
	w.Write(b)
	if s.cut > 0 {
		w.(http.Flusher).Flush()
		panic(http.ErrAbortHandler)
	}
}

func TestPacks(t *testing.T) {
	retryStep = time.Millisecond
	srv := &flaky{files: map[string][]byte{}, sent: map[string]int{}}
	h := httptest.NewServer(srv)
	defer h.Close()
	add := func(id, dir string, over bool, files ...string) packInfo {
		b, l := makePack(files...)
		n := id + sum(b)[:6]
		srv.files[n] = b
		return packInfo{id, h.URL + "/" + n, int64(len(b)), sum(b), l, dir, over}
	}
	big := strings.Repeat("ячейка карты ", 9)
	m1 := add("map1", "gtasa", false, "hd/1.bin", big+"1", "manifest.json", "M")
	m2 := add("map2", "gtasa", false, "hd/2.bin", big+"2")
	g1 := add("gta1", "gta", false, "cars/a.glb", "машина")
	cur := map[string][]byte{"assets/private.enc": seal(packList{"", []packInfo{m1, m2, g1}})}
	read := func(n string) ([]byte, error) {
		if b, ok := cur[n]; ok {
			return b, nil
		}
		return nil, os.ErrNotExist
	}
	d := t.TempDir()
	open := func(key string) *store { s := newStore(d, key, read, nil); s.https = "http://"; return s }
	inst := func(s *store) error {
		return s.install(func(k float64, _ string) {
			if k < 0 || k > 1.0001 {
				t.Fatal("доля", k)
			}
		})
	}
	got := func(s *store, n string) string { b, _ := os.ReadFile(s.find(n)); return string(b) }

	if e := t.TempDir(); true { // код доступа, введённый в игре
		s := newStore(e, "", read, nil)
		s.https = "http://"
		if s.opened() || s.setKey("00") || s.setKey(strings.Repeat("ab", 32)) || s.opened() || !s.setKey(testKey) || s.needSize() == 0 || !newStore(e, "", read, nil).opened() {
			t.Fatal("код доступа")
		}
	}
	if s := newStore(t.TempDir(), "", read, nil); s.needSize() != 0 || s.find("assets/gta/cars/a.glb") != "" {
		t.Fatal("публичная сборка не должна знать о личных файлах")
	}
	s := open(testKey)
	if s.needSize() != m1.Size+m2.Size+g1.Size {
		t.Fatal("размер", s.needSize())
	}
	// связь рвётся каждые 40 байт: докачиваем, лишнего не берём
	srv.cut = 40
	if err := inst(s); err != nil {
		t.Fatal(err)
	}
	srv.cut = 0
	for n, k := range srv.sent {
		if k != len(srv.files[n]) {
			t.Fatal("скачано лишнее", n, k, len(srv.files[n]))
		}
	}
	// новая публичная оболочка без ключа внутри берёт ключ из папки данных
	s = open("")
	if s.needSize() != 0 || got(s, "assets/gtasa/hd/1.bin") != big+"1" || got(s, "assets/gta/cars/a.glb") != "машина" {
		t.Fatal("после установки")
	}
	if s.find("assets/gtasa/../../key") != "" || s.find("js/x.js") != "" {
		t.Fatal("чужой путь")
	}
	if n := s.verify(func(float64) {}); n != 0 {
		t.Fatal("ложная порча", n)
	}
	// обновилась одна часть и появилось дополнение: качаются только они
	srv.sent = map[string]int{}
	m2 = add("map2", "gtasa", false, "hd/2.bin", big+"новая")
	fix := add("fix1", "gtasa", true, "hd/1.bin", "исправлено")
	cur["assets/private.enc"] = seal(packList{"", []packInfo{m1, m2, g1, fix}})
	if s.needSize() != m2.Size+fix.Size {
		t.Fatal("размер обновления", s.needSize())
	}
	if err := inst(s); err != nil || len(srv.sent) != 2 || got(s, "assets/gtasa/hd/2.bin") != big+"новая" || got(s, "assets/gtasa/hd/1.bin") != "исправлено" {
		t.Fatal(err, srv.sent)
	}
	if n := s.verify(func(float64) {}); n != 0 {
		t.Fatal("ложная порча после дополнения", n)
	}
	// порча основы: ставится она и снятое ею дополнение
	os.WriteFile(filepath.Join(s.files(), "gtasa", "manifest.json"), []byte("взлом"), 0o644)
	if s.verify(func(float64) {}) != 1 || s.needSize() != m1.Size {
		t.Fatal("порча не найдена", s.needSize())
	}
	if err := inst(s); err != nil || got(s, "assets/gtasa/manifest.json") != "M" || got(s, "assets/gtasa/hd/1.bin") != "исправлено" || s.needSize() != 0 {
		t.Fatal("восстановление", err)
	}
	// испорченный на сервере файл не ставится, прежний остаётся
	g2 := add("gta1", "gta", false, "cars/a.glb", "новая машина")
	srv.files[strings.TrimPrefix(g2.URL, h.URL+"/")][30] ^= 1
	cur["assets/private.enc"] = seal(packList{"", []packInfo{m1, m2, g2, fix}})
	if inst(s) == nil || got(s, "assets/gta/cars/a.glb") != "машина" {
		t.Fatal("принят испорченный файл")
	}
	srv.down = true
	if err := inst(s); err == nil {
		t.Fatal("сервер лежит")
	}
	// карта из старых файлов рядом с программой
	d = t.TempDir()
	s = newStore(d, testKey, read, func(string) ([]byte, error) { return []byte("M"), nil })
	s.https = "http://"
	cur["assets/private.enc"] = seal(packList{sum([]byte("M")), []packInfo{m1, m2, g1}})
	if s.needSize() != g1.Size {
		t.Fatal("старая карта не учтена", s.needSize())
	}
}

// обрыв обновления: уже скачанные файлы остаются, испорченное обновление откатывается
func TestResumeVerify(t *testing.T) {
	d := t.TempDir()
	base := tree{"index.html": "a", "js/x.js": "1", "js/y.js": "1"}.with("4.1.0", 1)
	srv := &remote{files: tree{"index.html": "b", "js/x.js": "2", "js/y.js": "2"}.with("4.2.0", 1)}
	h := httptest.NewServer(srv)
	defer h.Close()
	next := http.NotFoundHandler()
	good := srv.files["js/y.js"]
	srv.files["js/y.js"] = "?"
	p := newPatcher(d, h.URL+"/", next, base.read)
	_ = p.run(func(float64) {})
	srv.files["js/y.js"] = good
	srv.hits = nil
	p = newPatcher(d, h.URL+"/", next, base.read)
	if err := p.run(func(float64) {}); err != nil {
		t.Fatal(err)
	}
	if len(srv.hits) > 3 {
		t.Fatal("скачано заново", srv.hits)
	}
	if !p.verify() || p.active() != "4.2.0" {
		t.Fatal("ложная порча")
	}
	os.WriteFile(filepath.Join(d, "4.2.0", "js", "x.js"), []byte("взлом"), 0o644)
	if p.verify() || p.active() != "" {
		t.Fatal("порча не найдена")
	}
}

func TestSelfUpdate(t *testing.T) {
	d := t.TempDir()
	mk := func(name string, data []byte) string {
		f := filepath.Join(d, "a.zip")
		o, _ := os.Create(f)
		z := zip.NewWriter(o)
		w, _ := z.Create(name)
		w.Write(data)
		z.Close()
		o.Close()
		return f
	}
	dst := filepath.Join(d, "x.new")
	if takeExe(mk("Vexorium/Vexorium.exe", append([]byte("MZ"), make([]byte, 2<<20)...)), dst) != nil {
		t.Fatal("нормальный архив")
	}
	if takeExe(mk("Vexorium/Vexorium.exe", []byte("<html>")), dst) == nil || takeExe(mk("readme.txt", nil), dst) == nil {
		t.Fatal("принят не exe")
	}
	// не запустилась — прежняя программа на месте
	exe := filepath.Join(d, "Vexorium.exe")
	os.WriteFile(exe, []byte("старая"), 0o755)
	os.WriteFile(dst, []byte("битая"), 0o644)
	if swap(exe, dst) == nil {
		t.Fatal("битая программа принята")
	}
	if b, _ := os.ReadFile(exe); string(b) != "старая" {
		t.Fatal("нет отката")
	}
}
