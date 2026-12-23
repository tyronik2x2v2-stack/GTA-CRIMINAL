package main

import (
	"encoding/json"
	"errors"
	"maps"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

type tree map[string]string

func (t tree) manifest(v string, shell int) string {
	l := []map[string]any{}
	for _, n := range slices.Sorted(maps.Keys(t)) {
		l = append(l, map[string]any{"path": n, "size": len(t[n]), "hash": sum([]byte(t[n]))})
	}
	b, _ := json.Marshal(map[string]any{"version": v, "shell": shell, "files": l})
	return string(b)
}
func (t tree) with(v string, shell int) tree {
	o := tree{"version.json": t.manifest(v, shell)}
	for k, s := range t {
		o[k] = s
	}
	return o
}
func (t tree) read(n string) ([]byte, error) {
	if s, ok := t[n]; ok {
		return []byte(s), nil
	}
	return nil, errors.New("нет")
}

type remote struct {
	files tree
	hits  []string
}

func (s *remote) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	n := strings.TrimPrefix(r.URL.Path, "/")
	s.hits = append(s.hits, n)
	b, err := s.files.read(n)
	if err != nil {
		w.WriteHeader(404)
		return
	}
	w.Write(b)
}

func page(p http.Handler, n string) string {
	w := httptest.NewRecorder()
	p.ServeHTTP(w, httptest.NewRequest("GET", "/"+n, nil))
	return w.Body.String()
}

func TestPatch(t *testing.T) {
	d := t.TempDir()
	base := tree{"index.html": "a", "js/x.js": "старый", "img/o k.png": "картинка"}.with("4.1.0", 1)
	base["assets/gtasa/manifest.json"] = "карта"
	next := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := base.read(strings.TrimPrefix(r.URL.Path, "/"))
		w.Write(b)
	})
	srv := &remote{files: tree{"index.html": "a", "js/x.js": "новый", "img/o k.png": "картинка", "js/new.js": "ещё"}.with("4.2.0", 1)}
	h := httptest.NewServer(srv)
	defer h.Close()
	open := func() *patcher { return newPatcher(d, h.URL+"/", next, base.read) }
	p := open()
	if err := p.run(func(float64) {}); err != nil {
		t.Fatal(err)
	}
	if len(srv.hits) != 3 {
		t.Fatal("скачано лишнее", srv.hits)
	}
	if page(p, "js/x.js") != "новый" || page(p, "index.html") != "a" || page(p, "assets/gtasa/manifest.json") != "карта" {
		t.Fatal("не те файлы")
	}
	p.booted()
	// второе обновление берёт уже скачанное с диска
	srv.files = tree{"index.html": "b", "js/x.js": "новый", "img/o k.png": "картинка", "js/new.js": "ещё"}.with("4.3.0", 1)
	srv.hits = nil
	p = open()
	if err := p.run(func(float64) {}); err != nil || len(srv.hits) != 2 {
		t.Fatal(err, srv.hits)
	}
	if page(p, "js/x.js") != "новый" || page(p, "index.html") != "b" {
		t.Fatal("не те файлы")
	}
	if _, err := os.Stat(filepath.Join(d, "4.2.0")); err == nil {
		t.Fatal("старое обновление не удалено")
	}
	// испорченный файл не должен сломать рабочую версию
	srv.files = tree{"index.html": "c"}.with("4.4.0", 1)
	srv.files["index.html"] = "?"
	if p.run(func(float64) {}) == nil || page(p, "index.html") != "b" {
		t.Fatal("принят испорченный файл")
	}
	for _, bad := range []string{"../x", "/x", "assets/gtasa/manifest.json", "a\\b", "C:x"} {
		srv.files = tree{bad: "x"}.with("4.5.0", 1)
		if p.run(func(float64) {}) == nil {
			t.Fatal("принят путь", bad)
		}
	}
	srv.files = tree{"index.html": "z"}.with("5.0.0", patchShell+1)
	if p.run(func(float64) {}) == nil {
		t.Fatal("нужна новая оболочка")
	}
	// меню не открылось несколько раз подряд — возврат к встроенной игре
	for i := 0; i < 3; i++ {
		p = open()
	}
	if p.active() != "" || page(p, "index.html") != "a" {
		t.Fatal("нет отката", p.state)
	}
}
