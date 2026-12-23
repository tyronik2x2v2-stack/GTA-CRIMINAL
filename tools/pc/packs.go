package main

// Личные файлы игры (карта, машины и анимации GTA SA), которых нет в открытом репозитории.
// Список пакетов карты лежит в www/assets/private.json; private.enc остаётся для совместимости со старыми личными сборками.
// Файлы скачиваются с докачкой, сверяются по SHA-256 и распаковываются в <данные>/files/<dir>/.
// Готовое второй раз не качается; новая оболочка без ключа берёт его из папки данных.

import (
	"bufio"
	"bytes"
	"compress/flate"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"hash/crc32"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
)

type packInfo struct {
	ID   string `json:"id"`
	URL  string `json:"url"`
	Size int64  `json:"size"`
	Sha  string `json:"sha"`
	List string `json:"list"` // SHA-256 списка «сумма путь» всех файлов внутри
	Dir  string `json:"dir"`  // gtasa или gta
	Over bool   `json:"over"` // дополнение: ставится поверх остальных
}
type packList struct {
	Legacy string     `json:"legacy"` // manifest.json карты, при котором годится карта из старых vex*.bin
	Packs  []packInfo `json:"packs"`
}

type store struct {
	dir   string
	key   []byte
	read  func(string) ([]byte, error) // файл игры, действующий сейчас
	old   func(string) ([]byte, error) // карта из vex*.bin или nil
	https string
	mu    sync.Mutex
	busy  sync.Mutex
}

var packID = regexp.MustCompile(`^[a-z0-9]{1,24}$`)

func newStore(dir, key string, read, old func(string) ([]byte, error)) *store {
	s := &store{dir: dir, read: read, old: old, https: "https://"}
	f := filepath.Join(dir, "key")
	key = strings.TrimSpace(key)
	if key != "" {
		_ = os.MkdirAll(dir, 0o755)
		_ = os.WriteFile(f, []byte(key), 0o600)
	} else if b, err := os.ReadFile(f); err == nil {
		key = strings.TrimSpace(string(b))
	}
	if k, err := hex.DecodeString(key); err == nil && len(k) == 32 {
		s.key = k
	}
	return s
}

func (s *store) opened() bool { return s.key != nil || len(s.list().Packs) > 0 }

// код доступа, введённый игроком: подходит, если открывает список личных файлов
func (s *store) setKey(key string) bool {
	k, err := hex.DecodeString(key)
	if err != nil || len(k) != 32 {
		return false
	}
	was := s.key
	s.key = k
	if len(s.list().Packs) == 0 {
		s.key = was
		return false
	}
	_ = os.MkdirAll(s.dir, 0o755)
	_ = os.WriteFile(filepath.Join(s.dir, "key"), []byte(key), 0o600)
	return true
}

func (s *store) validList(l packList) bool {
	if len(l.Packs) == 0 {
		return false
	}
	seen := map[string]bool{}
	for _, p := range l.Packs {
		if !packID.MatchString(p.ID) || seen[p.ID] || !hashRe.MatchString(p.Sha) || !hashRe.MatchString(p.List) || !strings.HasPrefix(p.URL, s.https) || (p.Dir != "gtasa" && p.Dir != "gta") || p.Size <= 0 {
			return false
		}
		seen[p.ID] = true
	}
	return true
}

func (s *store) list() (l packList) {
	// Новый публичный список не требует ключа, поэтому карта доступна всем игрокам.
	if b, err := s.read("assets/private.json"); err == nil {
		var public packList
		if json.Unmarshal(b, &public) == nil && s.validList(public) {
			return public
		}
	}
	// Старые личные сборки продолжают работать с зашифрованным списком и сохранённым ключом.
	if s.key == nil {
		return
	}
	b, err := s.read("assets/private.enc")
	if err != nil {
		return
	}
	a, _ := aes.NewCipher(s.key)
	g, _ := cipher.NewGCM(a)
	if len(b) < g.NonceSize() {
		return
	}
	if b, err = g.Open(nil, b[:g.NonceSize()], b[g.NonceSize():], nil); err != nil {
		return
	}
	var old packList
	if json.Unmarshal(b, &old) != nil || !s.validList(old) {
		return
	}
	return old
}

func (s *store) files() string { return filepath.Join(s.dir, "files") }
func (s *store) marks() map[string]string {
	s.mu.Lock()
	defer s.mu.Unlock()
	m := map[string]string{}
	b, _ := os.ReadFile(filepath.Join(s.dir, "packs.json"))
	_ = json.Unmarshal(b, &m)
	return m
}
func (s *store) setMarks(m map[string]string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	b, _ := json.Marshal(m)
	f := filepath.Join(s.dir, "packs.json")
	_ = os.MkdirAll(s.dir, 0o755)
	if err := os.WriteFile(f+".tmp", b, 0o644); err != nil {
		return err
	}
	return os.Rename(f+".tmp", f)
}

// legacy: карта этой же версии уже лежит в старых файлах vex*.bin
func (s *store) legacy(l packList) bool {
	if s.old == nil || l.Legacy == "" {
		return false
	}
	b, err := s.old("assets/gtasa/manifest.json")
	return err == nil && sum(b) == l.Legacy
}

// need: чего не хватает или что изменилось
func (s *store) need() (n []packInfo) {
	l := s.list()
	m, old := s.marks(), s.legacy(l)
	for _, p := range l.Packs {
		if m[p.ID] == p.Sha || old && p.Dir == "gtasa" && !p.Over {
			continue
		}
		n = append(n, p)
	}
	return
}
func (s *store) needSize() (n int64) {
	for _, p := range s.need() {
		n += p.Size
	}
	return
}

// find: путь к личному файлу или ""
func (s *store) find(name string) string {
	if !(strings.HasPrefix(name, "assets/gtasa/") || strings.HasPrefix(name, "assets/gta/")) || !safeName(name) {
		return ""
	}
	f := filepath.Join(s.files(), filepath.FromSlash(strings.TrimPrefix(name, "assets/")))
	if st, err := os.Stat(f); err != nil || st.IsDir() {
		return ""
	}
	return f
}

func safeName(n string) bool {
	if n == "" || strings.ContainsAny(n, "\\:") {
		return false
	}
	for _, c := range strings.Split(n, "/") {
		if c == "" || c[0] == '.' {
			return false
		}
	}
	return true
}

// fetchTo докачивает файл url в dst (dst+".part"); size < 0 — размер неизвестен. progress получает число скачанных байт.
func fetchTo(url, dst string, size int64, progress func(done, total int64)) error {
	part := dst + ".part"
	_ = os.MkdirAll(filepath.Dir(dst), 0o755)
	last := errors.New("нет сети")
	var best int64
	done := func() error {
		if err := os.Rename(part, dst); err != nil {
			return diskFail(err)
		}
		return nil
	}
	for try := 0; try < 6; try++ {
		if try > 0 {
			time.Sleep(time.Duration(try) * retryStep)
		}
		var at int64
		if st, err := os.Stat(part); err == nil {
			at = st.Size()
		}
		if size >= 0 && at > size {
			_ = os.Remove(part)
			at = 0
		}
		if at == size {
			return done()
		}
		got, err := fetchPart(url, part, at, size, progress)
		if err == nil {
			return done()
		}
		last = err
		if got > best {
			best, try = got, 0 // связь есть, просто рвётся; без продвижения вперёд повторы не бесконечны
		}
		var d diskError
		if errors.As(err, &d) {
			break // повторное скачивание не поможет
		}
	}
	return last
}

var retryStep = time.Second

// возвращает, сколько байт файла уже на диске
func fetchPart(url, part string, at, size int64, progress func(done, total int64)) (int64, error) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	stall := time.AfterFunc(45*time.Second, cancel) // сервер молчит
	defer stall.Stop()
	q, err := http.NewRequestWithContext(ctx, "GET", url, nil)
	if err != nil {
		return 0, errors.New("неверный адрес файла")
	}
	if at > 0 {
		q.Header.Set("Range", fmt.Sprintf("bytes=%d-", at))
	}
	r, err := http.DefaultClient.Do(q)
	if err != nil {
		return 0, netFail(err)
	}
	defer r.Body.Close()
	switch {
	case r.StatusCode == 200:
		at = 0
	case r.StatusCode == 206:
		if !strings.HasPrefix(r.Header.Get("Content-Range"), fmt.Sprintf("bytes %d-", at)) {
			_ = os.Remove(part)
			return 0, errors.New("сервер отдал не ту часть файла")
		}
	case r.StatusCode == 416:
		_ = os.Remove(part)
		return 0, errors.New("загрузка начата заново")
	default:
		return 0, fmt.Errorf("сервер не отдал файл (HTTP %d)", r.StatusCode)
	}
	if size >= 0 && strings.HasPrefix(r.Header.Get("Content-Type"), "text/html") {
		return 0, errors.New("сервер не отдал файл")
	}
	total := size
	if total < 0 && r.ContentLength > 0 {
		total = at + r.ContentLength
	}
	mode := os.O_CREATE | os.O_WRONLY
	if at == 0 {
		mode |= os.O_TRUNC
	} else {
		mode |= os.O_APPEND
	}
	f, err := os.OpenFile(part, mode, 0o644)
	if err != nil {
		return 0, diskFail(err)
	}
	defer f.Close()
	buf := make([]byte, 256<<10)
	var got int64
	for {
		n, e := r.Body.Read(buf)
		if n > 0 {
			stall.Reset(45 * time.Second)
			if _, err := f.Write(buf[:n]); err != nil {
				return at + got, diskFail(err)
			}
			got += int64(n)
			if size >= 0 && at+got > size {
				f.Close()
				_ = os.Remove(part)
				return 0, errors.New("файл больше ожидаемого")
			}
			progress(at+got, total)
		}
		if e == io.EOF {
			break
		}
		if e != nil {
			return at + got, netFail(e)
		}
	}
	if total >= 0 && at+got != total {
		return at + got, errors.New("соединение прервалось")
	}
	return at + got, nil
}

func fileSum(f string) (string, error) {
	r, err := os.Open(f)
	if err != nil {
		return "", err
	}
	defer r.Close()
	h := sha256.New()
	_, err = io.Copy(h, r)
	return hex.EncodeToString(h.Sum(nil)), err
}

// install скачивает и ставит всё недостающее. progress(доля, текст)
func (s *store) install(progress func(float64, string)) error {
	if !s.busy.TryLock() {
		return errors.New("файлы уже скачиваются")
	}
	defer s.busy.Unlock()
	if err := s.installNeeded(progress); err != nil {
		return err
	}
	return s.installNeeded(progress) // дополнения, снятые заменой основы
}

func (s *store) installNeeded(progress func(float64, string)) error {
	todo := s.need()
	var all, done int64
	for _, p := range todo {
		all += p.Size
	}
	say := func(what string, k int64) {
		progress(float64(done+k)/float64(max(all, 1)), fmt.Sprintf("%s: %.0f из %.0f МБ", what, float64(done+k)/1e6, float64(all)/1e6))
	}
	keep := map[string]bool{}
	for _, p := range todo {
		keep[p.Sha] = true
	}
	tmp := filepath.Join(s.dir, "load")
	if l, err := os.ReadDir(tmp); err == nil { // недокачанное от прошлых версий
		for _, e := range l {
			if !keep[strings.TrimSuffix(e.Name(), ".part")] {
				_ = os.Remove(filepath.Join(tmp, e.Name()))
			}
		}
	}
	for _, p := range todo {
		f := filepath.Join(tmp, p.Sha)
		var last time.Time
		if _, err := os.Stat(f); err != nil {
			// архив и его распакованные файлы вместе занимают не меньше 2,5 размера архива
			var have int64
			if st, err := os.Stat(f + ".part"); err == nil {
				have = st.Size()
			}
			if free, want := freeSpace(s.dir), p.Size*5/2-have; free > 0 && free < want {
				return diskError{fmt.Sprintf("нет места на диске: свободно %.0f МБ, для этой части нужно %.0f МБ", float64(free)/1e6, float64(want)/1e6)}
			}
			say("Скачиваю", 0)
			if err := fetchTo(p.URL, f, p.Size, func(k, _ int64) {
				if time.Since(last) > 200*time.Millisecond {
					last = time.Now()
					say("Скачиваю", k)
				}
			}); err != nil {
				return err
			}
		}
		say("Устанавливаю", p.Size)
		h, err := fileSum(f)
		if err != nil {
			return diskFail(err)
		}
		if h != p.Sha {
			_ = os.Remove(f)
			return errors.New("файл повреждён при загрузке, повторите")
		}
		m := s.marks()
		delete(m, p.ID)
		if !p.Over { // основа перезапишет дополнения — поставим их заново
			for _, q := range s.list().Packs {
				if q.Over && q.Dir == p.Dir {
					delete(m, q.ID)
				}
			}
		}
		_ = s.setMarks(m)
		if err := s.unpack(f, p); err != nil {
			return err
		}
		m[p.ID] = p.Sha
		if err := s.setMarks(m); err != nil {
			return diskFail(err)
		}
		_ = os.Remove(f)
		done += p.Size
	}
	return nil
}

// unpack: формат описан в tools/ios/mappack.h
func (s *store) unpack(f string, p packInfo) error {
	bad := errors.New("файл игры повреждён")
	short := func(err error) error { // архив кончился раньше времени или диск не читается
		if err == io.EOF || err == io.ErrUnexpectedEOF {
			return bad
		}
		return diskFail(err)
	}
	r, err := os.Open(f)
	if err != nil {
		return diskFail(err)
	}
	defer r.Close()
	in := bufio.NewReaderSize(r, 1<<20)
	h := make([]byte, 24)
	if _, err := io.ReadFull(in, h); err != nil || string(h[:8]) != "VXMAP01\n" {
		return errors.New("это не файл игры")
	}
	dst := filepath.Join(s.files(), p.Dir)
	made := map[string]bool{}
	var sums bytes.Buffer
	for i := binary.LittleEndian.Uint32(h[20:]); i > 0; i-- {
		e := make([]byte, 14)
		if _, err := io.ReadFull(in, e); err != nil {
			return short(err)
		}
		raw, packed := binary.LittleEndian.Uint32(e[2:]), binary.LittleEndian.Uint32(e[6:])
		if raw > 64<<20 || packed > 64<<20 {
			return bad
		}
		b := make([]byte, int(binary.LittleEndian.Uint16(e))+int(packed))
		if _, err := io.ReadFull(in, b); err != nil {
			return short(err)
		}
		name := string(b[:len(b)-int(packed)])
		if !safeName(name) {
			return bad
		}
		d, err := io.ReadAll(io.LimitReader(flate.NewReader(bytes.NewReader(b[len(name):])), int64(raw)+1))
		if err != nil || len(d) != int(raw) || crc32.ChecksumIEEE(d) != binary.LittleEndian.Uint32(e[10:]) {
			return bad
		}
		o := filepath.Join(dst, filepath.FromSlash(name))
		if q := filepath.Dir(o); !made[q] {
			if err := os.MkdirAll(q, 0o755); err != nil {
				return diskFail(err)
			}
			made[q] = true
		}
		if err := os.WriteFile(o, d, 0o644); err != nil {
			return diskFail(err)
		}
		fmt.Fprintf(&sums, "%s %s\n", sum(d), name)
	}
	if sum(sums.Bytes()) != p.List {
		return bad
	}
	if err := os.WriteFile(filepath.Join(s.dir, p.ID+".sum"), sums.Bytes(), 0o644); err != nil {
		return diskFail(err)
	}
	return nil
}

// verify сверяет все установленные файлы; испорченные части помечаются к повторной загрузке. Возвращает число плохих файлов.
func (s *store) verify(progress func(float64)) int {
	l, m := s.list(), s.marks()
	type job struct{ id, dir, name, sum string }
	last := map[string]job{} // дополнение заменяет файл основы — сверяем с последним
	bad, order := 0, []string{}
	drop := map[string]bool{}
	for _, over := range []bool{false, true} {
		for _, p := range l.Packs {
			if m[p.ID] != p.Sha || p.Over != over {
				continue
			}
			b, _ := os.ReadFile(filepath.Join(s.dir, p.ID+".sum"))
			if sum(b) != p.List {
				bad++
				drop[p.ID] = true
				continue
			}
			for _, line := range strings.Split(strings.TrimSpace(string(b)), "\n") {
				h, n, _ := strings.Cut(line, " ")
				k := p.Dir + "/" + n
				if _, ok := last[k]; !ok {
					order = append(order, k)
				}
				last[k] = job{p.ID, p.Dir, n, h}
			}
		}
	}
	for i, k := range order {
		j := last[k]
		if h, err := fileSum(filepath.Join(s.files(), j.dir, filepath.FromSlash(j.name))); err != nil || h != j.sum {
			bad++
			drop[j.id] = true
		}
		if i%64 == 0 {
			progress(float64(i) / float64(len(order)))
		}
	}
	if len(drop) > 0 {
		for id := range drop {
			delete(m, id)
		}
		_ = s.setMarks(m)
	}
	return bad
}
