package main

// Личная сборка с картой: игра читается прямо из Vexorium.ipa или из его частей vex1.bin, vex2.bin…
// рядом с Vexorium.exe. Из частей заодно собирается целый Vexorium-<версия>.ipa для iPhone.
// Старая сборка превращается в новую с помощью отличий внутри exe (delta.go).

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
)

// части как один файл
type joined struct {
	files []*os.File
	ends  []int64
	size  int64
}

func (j *joined) ReadAt(p []byte, off int64) (int, error) {
	n := 0
	for i, f := range j.files {
		start := j.ends[i]
		end := j.size
		if i+1 < len(j.ends) {
			end = j.ends[i+1]
		}
		if off >= end || len(p) == 0 {
			continue
		}
		k := int(min(int64(len(p)), end-off))
		m, err := f.ReadAt(p[:k], off-start)
		n, off, p = n+m, off+int64(m), p[m:]
		if m < k {
			if err == nil || err == io.EOF {
				err = io.ErrUnexpectedEOF
			}
			return n, err
		}
	}
	if len(p) > 0 {
		return n, io.EOF
	}
	return n, nil
}

type pack struct {
	src   io.ReaderAt
	size  int64
	hash  string // ожидаемая сумма всего архива, если известна
	files map[string]*zip.File // путь внутри www → файл
	ready bool // уже лежит целым файлом
	dir   string
	close func()
}

var partName = regexp.MustCompile(`(?i)^vex(\d+)(?: ?\(\d+\))?\.bin$`)

// findPack: nil, nil — рядом ничего нет; ошибка — файлы есть, но не все или повреждены
func findPack(up *delta, dirs ...string) (*pack, error) {
	var last error
	for _, d := range dirs {
		// готовые сборки, самая новая первой; сборки без карты с GitHub называются так же — их пропускаем
		full, _ := filepath.Glob(filepath.Join(d, "Vexorium-*.ipa"))
		sort.Slice(full, func(a, b int) bool { return cmpVer(ipaVersion(full[a]), ipaVersion(full[b])) > 0 })
		for _, f := range full {
			if p, err := openPack([]string{f}, d, up); err == nil {
				if p.files["/assets/gtasa/manifest.json"] != nil {
					return p, nil
				}
				p.close()
			}
		}
		if p, err := openPack([]string{filepath.Join(d, "Vexorium.ipa")}, d, up); err == nil {
			return p, nil
		} else if !errors.Is(err, os.ErrNotExist) {
			last = err
		}
		list, _ := os.ReadDir(d)
		byNum := map[int]string{}
		for _, e := range list {
			if m := partName.FindStringSubmatch(e.Name()); m != nil {
				n, _ := strconv.Atoi(m[1])
				if old, ok := byNum[n]; !ok || len(e.Name()) < len(old) {
					byNum[n] = e.Name()
				}
			}
		}
		if len(byNum) == 0 {
			continue
		}
		nums := []int{}
		for n := range byNum {
			nums = append(nums, n)
		}
		sort.Ints(nums)
		names := []string{}
		for i, n := range nums {
			if n != i+1 {
				return nil, fmt.Errorf("Не хватает файла vex%d.bin", i+1)
			}
			names = append(names, filepath.Join(d, byNum[n]))
		}
		p, err := openPack(names, d, up)
		if err != nil {
			return nil, fmt.Errorf("Скачаны не все части игры или одна повреждена (найдено частей: %d)", len(names))
		}
		return p, nil
	}
	return nil, last
}

var ipaName = regexp.MustCompile(`Vexorium-(\d+\.\d+\.\d+)`)

func ipaVersion(f string) string {
	if m := ipaName.FindStringSubmatch(filepath.Base(f)); m != nil {
		return m[1]
	}
	return "0.0.0"
}

func openPack(names []string, dir string, up *delta) (*pack, error) {
	j := &joined{}
	fail := func(err error) (*pack, error) {
		for _, f := range j.files {
			f.Close()
		}
		return nil, err
	}
	for _, n := range names {
		f, err := os.Open(n)
		if err != nil {
			return fail(err)
		}
		j.files = append(j.files, f)
		s, err := f.Stat()
		if err != nil {
			return fail(err)
		}
		j.ends = append(j.ends, j.size)
		j.size += s.Size()
	}
	p := &pack{src: j, size: j.size, files: map[string]*zip.File{}, dir: dir, ready: len(names) == 1, close: func() { fail(nil) }}
	if up != nil && up.fits(j, j.size) {
		n, err := up.apply(j)
		if err != nil {
			return fail(err)
		}
		p.src, p.size, p.hash, p.ready = n, n.size, up.Hash, false
	}
	z, err := zip.NewReader(p.src, p.size)
	if err != nil {
		return fail(fmt.Errorf("Файл игры повреждён: %w", err))
	}
	for _, f := range z.File {
		if i := strings.Index(f.Name, ".app/www/"); i > 0 && !strings.HasSuffix(f.Name, "/") {
			p.files["/"+f.Name[i+9:]] = f
		}
	}
	if p.files["/index.html"] == nil {
		return fail(errors.New("В файле нет игры VEXORIUM"))
	}
	// архив с пропущенной серединой открывается, но первая запись не на месте
	if _, err := p.files["/index.html"].DataOffset(); err != nil {
		return fail(fmt.Errorf("Файл игры повреждён: %w", err))
	}
	return p, nil
}

func (p *pack) read(name string) ([]byte, error) {
	f := p.files["/"+name]
	if f == nil {
		return nil, os.ErrNotExist
	}
	rc, err := f.Open()
	if err != nil {
		return nil, err
	}
	defer rc.Close()
	return io.ReadAll(rc)
}

func (p *pack) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	name := path.Clean("/" + r.URL.Path)
	if name == "/" {
		name = "/index.html"
	}
	f := p.files[name]
	if f == nil {
		http.NotFound(w, r)
		return
	}
	if b, err := p.read(name[1:]); err == nil {
		http.ServeContent(w, r, path.Base(name), time.Time{}, bytes.NewReader(b))
		return
	}
	http.Error(w, "файл повреждён: "+name, http.StatusInternalServerError)
}

// saveIPA складывает части в целый Vexorium-<версия>.ipa
func (p *pack) saveIPA() error {
	name := "Vexorium.ipa"
	var v struct{ Version string }
	if b, err := p.read("version.json"); err == nil && json.Unmarshal(b, &v) == nil && ipaName.MatchString("Vexorium-"+v.Version) {
		name = "Vexorium-" + ipaVersion("Vexorium-"+v.Version) + ".ipa"
	}
	dst := filepath.Join(p.dir, name)
	if s, err := os.Stat(dst); err == nil && s.Size() == p.size {
		return nil
	}
	tmp := dst + ".tmp"
	f, err := os.Create(tmp)
	if err != nil {
		return err
	}
	h := sha256.New()
	_, err = io.CopyBuffer(io.MultiWriter(f, h), io.NewSectionReader(p.src, 0, p.size), make([]byte, 1<<20))
	if err == nil && p.hash != "" && hex.EncodeToString(h.Sum(nil)) != p.hash {
		err = errors.New("одна из частей vex1.bin–vex4.bin повреждена, скачайте их ещё раз")
	}
	if e := f.Close(); err == nil {
		err = e
	}
	if err != nil {
		os.Remove(tmp)
		return err
	}
	return os.Rename(tmp, dst)
}
