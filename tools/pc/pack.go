package main

// Личная сборка с картой: игра читается прямо из Vexorium.ipa или из его частей vex1.bin, vex2.bin…
// рядом с Vexorium.exe. Из частей заодно собирается целый Vexorium.ipa для iPhone.

import (
	"archive/zip"
	"bytes"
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
	src   *joined
	files map[string]*zip.File // путь внутри www → файл
	parts bool
	dir   string
}

var partName = regexp.MustCompile(`(?i)^vex(\d+)(?: ?\(\d+\))?\.bin$`)

// findPack: nil, nil — рядом ничего нет; ошибка — файлы есть, но не все или повреждены
func findPack(dirs ...string) (*pack, error) {
	var last error
	for _, d := range dirs {
		if p, err := openPack([]string{filepath.Join(d, "Vexorium.ipa")}, d); err == nil {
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
		p, err := openPack(names, d)
		if err != nil {
			return nil, fmt.Errorf("Скачаны не все части игры или одна повреждена (найдено частей: %d)", len(names))
		}
		p.parts = true
		return p, nil
	}
	return nil, last
}

func openPack(names []string, dir string) (*pack, error) {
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
	z, err := zip.NewReader(j, j.size)
	if err != nil {
		return fail(fmt.Errorf("Файл игры повреждён: %w", err))
	}
	p := &pack{src: j, files: map[string]*zip.File{}, dir: dir}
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

// saveIPA складывает части в целый Vexorium.ipa
func (p *pack) saveIPA() error {
	dst := filepath.Join(p.dir, "Vexorium.ipa")
	if s, err := os.Stat(dst); err == nil && s.Size() == p.src.size {
		return nil
	}
	tmp := dst + ".tmp"
	f, err := os.Create(tmp)
	if err != nil {
		return err
	}
	_, err = io.CopyBuffer(f, io.NewSectionReader(p.src, 0, p.src.size), make([]byte, 1<<20))
	if e := f.Close(); err == nil {
		err = e
	}
	if err != nil {
		os.Remove(tmp)
		return err
	}
	return os.Rename(tmp, dst)
}
