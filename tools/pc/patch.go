package main

// Обновление по частям: докачиваются только изменившиеся файлы (сверка SHA-256), карта и сама игра не трогаются.
// Новые файлы лежат в <папка>/<версия>/ и имеют приоритет над встроенными. Не запустилось — возврат к прежней версии.

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

const patchShell = 1 // растёт, когда обновлению нужна новая оболочка (см. SHELL в tools/build-version.mjs)
const patchURL = "https://raw.githubusercontent.com/tyronik2x2v2-stack/Vexorium/main/www/"

type manifest struct {
	Version string `json:"version"`
	Shell   int    `json:"shell"`
	Files   []struct {
		Path string `json:"path"`
		Size int64  `json:"size"`
		Hash string `json:"hash"`
	} `json:"files"`
}

type patchState struct {
	Dir   string `json:"dir"`
	Tries int    `json:"tries"`
}

type patcher struct {
	base  func(name string) ([]byte, error) // файл встроенной игры
	next  http.Handler
	dir   string
	url   string
	mu    sync.RWMutex
	state patchState
	busy  sync.Mutex
}

var verRe = regexp.MustCompile(`^\d+\.\d+\.\d+$`)
var hashRe = regexp.MustCompile(`^[0-9a-f]{64}$`)

func cmpVer(a, b string) int {
	x, y := strings.Split(a, "."), strings.Split(b, ".")
	for i := 0; i < 3; i++ {
		var m, n int
		if i < len(x) {
			m, _ = strconv.Atoi(x[i])
		}
		if i < len(y) {
			n, _ = strconv.Atoi(y[i])
		}
		if m != n {
			if m > n {
				return 1
			}
			return -1
		}
	}
	return 0
}

func goodPath(p string) bool {
	return p != "" && !strings.ContainsAny(p, "\\:") && !strings.HasPrefix(p, "/") && path.Clean(p) == p && p != ".." && !strings.HasPrefix(p, "../") && !strings.HasPrefix(p, "assets/gtasa/") && p != "version.json"
}

func sum(b []byte) string { h := sha256.Sum256(b); return hex.EncodeToString(h[:]) }

func newPatcher(dir, url string, next http.Handler, base func(string) ([]byte, error)) *patcher {
	p := &patcher{base: base, next: next, dir: dir, url: url}
	b, _ := os.ReadFile(filepath.Join(dir, "state.json"))
	_ = json.Unmarshal(b, &p.state)
	if p.state.Dir == "" {
		return p
	}
	_, err := os.Stat(filepath.Join(dir, p.state.Dir, "version.json"))
	// встроенная игра новее, файлы пропали или обновление трижды не дошло до меню — берём встроенную
	if err != nil || !verRe.MatchString(p.state.Dir) || cmpVer(p.baseVersion(), p.state.Dir) >= 0 || p.state.Tries >= 3 {
		old := p.state.Dir
		p.save(patchState{})
		if verRe.MatchString(old) {
			os.RemoveAll(filepath.Join(dir, old))
		}
		return p
	}
	p.save(patchState{p.state.Dir, p.state.Tries + 1})
	return p
}

func (p *patcher) baseVersion() string {
	var m manifest
	b, _ := p.base("version.json")
	_ = json.Unmarshal(b, &m)
	return m.Version
}

func (p *patcher) save(s patchState) error {
	b, _ := json.Marshal(s)
	f := filepath.Join(p.dir, "state.json")
	_ = os.MkdirAll(p.dir, 0o755)
	if err := os.WriteFile(f+".tmp", b, 0o644); err != nil {
		return err
	}
	if err := os.Rename(f+".tmp", f); err != nil {
		return err
	}
	p.mu.Lock()
	p.state = s
	p.mu.Unlock()
	return nil
}

func (p *patcher) active() string {
	p.mu.RLock()
	defer p.mu.RUnlock()
	return p.state.Dir
}

// booted: игра дошла до меню — обновление рабочее
func (p *patcher) booted() {
	if d := p.active(); d != "" {
		_ = p.save(patchState{d, 0})
	}
}

func (p *patcher) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	name := strings.TrimPrefix(path.Clean("/"+r.URL.Path), "/")
	if name == "" {
		name = "index.html"
	}
	if d := p.active(); d != "" && (goodPath(name) || name == "version.json") {
		if b, err := os.ReadFile(filepath.Join(p.dir, d, filepath.FromSlash(name))); err == nil {
			http.ServeContent(w, r, path.Base(name), time.Time{}, bytes.NewReader(b))
			return
		}
	}
	p.next.ServeHTTP(w, r)
}

func (p *patcher) get(name string, limit int64) ([]byte, error) {
	u := p.url
	for i, s := range strings.Split(name, "/") {
		if i > 0 {
			u += "/"
		}
		u += url.PathEscape(s)
	}
	c := http.Client{Timeout: 5 * time.Minute}
	var last error
	for try := 0; try < 3; try++ {
		if try > 0 {
			time.Sleep(time.Duration(try) * time.Second)
		}
		r, err := c.Get(u + "?t=" + strconv.FormatInt(time.Now().UnixNano(), 10))
		if err != nil {
			last = errors.New("нет сети")
			continue
		}
		b, err := io.ReadAll(io.LimitReader(r.Body, limit+1))
		r.Body.Close()
		if r.StatusCode != 200 {
			last = fmt.Errorf("HTTP %d", r.StatusCode)
			continue
		}
		if err != nil {
			last = errors.New("загрузка прервалась")
			continue
		}
		if int64(len(b)) > limit {
			return nil, errors.New("файл больше ожидаемого")
		}
		return b, nil
	}
	return nil, last
}

func (p *patcher) run(progress func(float64)) error {
	if !p.busy.TryLock() {
		return errors.New("обновление уже идёт")
	}
	defer p.busy.Unlock()
	raw, err := p.get("version.json", 4<<20)
	if err != nil {
		return err
	}
	var m manifest
	if json.Unmarshal(raw, &m) != nil || !verRe.MatchString(m.Version) || len(m.Files) == 0 {
		return errors.New("неверный список файлов")
	}
	if m.Shell > patchShell {
		return errors.New("для этой версии нужно установить игру заново")
	}
	cur := p.active()
	have := p.baseVersion()
	if cur != "" {
		have = cur
	}
	if cmpVer(m.Version, have) <= 0 {
		return errors.New("новая версия ещё публикуется, повторите через несколько минут")
	}
	type job struct {
		path, hash string
		size       int64
	}
	var jobs []job
	var total, done int64
	stage := filepath.Join(p.dir, m.Version+".tmp")
	_ = os.RemoveAll(stage)
	defer os.RemoveAll(stage)
	put := func(name string, b []byte) error {
		f := filepath.Join(stage, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(f), 0o755); err != nil {
			return errors.New("нет места на диске")
		}
		if err := os.WriteFile(f, b, 0o644); err != nil {
			return errors.New("нет места на диске")
		}
		return nil
	}
	for _, f := range m.Files {
		if !goodPath(f.Path) || !hashRe.MatchString(f.Hash) || f.Size < 0 {
			return errors.New("неверный список файлов")
		}
		if b, err := p.base(f.Path); err == nil && sum(b) == f.Hash {
			continue
		}
		if cur != "" { // уже скачано прошлым обновлением
			if b, err := os.ReadFile(filepath.Join(p.dir, cur, filepath.FromSlash(f.Path))); err == nil && sum(b) == f.Hash {
				if err := put(f.Path, b); err != nil {
					return err
				}
				continue
			}
		}
		jobs = append(jobs, job{f.Path, f.Hash, f.Size})
		total += f.Size
	}
	for _, j := range jobs {
		b, err := p.get(j.path, j.size)
		if err != nil {
			return err
		}
		if sum(b) != j.hash {
			return errors.New("файл повреждён при загрузке, повторите через несколько минут")
		}
		if err := put(j.path, b); err != nil {
			return err
		}
		done += j.size
		progress(float64(done) / float64(max(total, 1)))
	}
	if err := put("version.json", raw); err != nil {
		return err
	}
	dst := filepath.Join(p.dir, m.Version)
	_ = os.RemoveAll(dst)
	if err := os.Rename(stage, dst); err != nil {
		return errors.New("не удалось сохранить обновление")
	}
	if err := p.save(patchState{m.Version, 1}); err != nil {
		return errors.New("не удалось сохранить обновление")
	}
	if cur != "" {
		_ = os.RemoveAll(filepath.Join(p.dir, cur))
	}
	return nil
}
