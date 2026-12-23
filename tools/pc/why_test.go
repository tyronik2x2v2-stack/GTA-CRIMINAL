package main

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"testing"
	"time"
)

// «нет места» — только когда диск действительно полон
func TestDiskReasons(t *testing.T) {
	for n, want := range map[syscall.Errno]string{112: "нет места", 39: "нет места", 5: "нет доступа", 32: "занят другой программой", 1455: "не выделила память", 225: "антивирус", 23: "ошибке чтения"} {
		if got := errnoText(n, true); !strings.Contains(got, want) {
			t.Fatal("Windows", n, got)
		}
	}
	for n, want := range map[syscall.Errno]string{syscall.ENOSPC: "нет места", syscall.EACCES: "нет доступа", syscall.ENOMEM: "не выделила память", syscall.EIO: "ошибке чтения"} {
		if got := errnoText(n, false); !strings.Contains(got, want) {
			t.Fatal("Linux", n, got)
		}
	}
	if s := diskFail(errors.New("что-то")).Error(); strings.Contains(s, "места") || strings.Contains(s, "память") {
		t.Fatal("неизвестный сбой назван нехваткой", s)
	}
	if runtime.GOOS == "linux" {
		if err := os.WriteFile("/dev/full", []byte("x"), 0); err == nil || diskFail(err).Error() != "нет места на диске" {
			t.Fatal("настоящий ENOSPC", err)
		}
	}
}

func TestFetchReasons(t *testing.T) {
	retryStep = time.Millisecond
	d := t.TempDir()
	hits, mode := 0, ""
	h := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits++
		if mode == "503" {
			w.WriteHeader(503)
			return
		}
		w.Header().Set("Content-Length", "100") // без докачки: каждый раз с начала и каждый раз обрыв
		w.Write(make([]byte, 40))
		w.(http.Flusher).Flush()
		panic(http.ErrAbortHandler)
	}))
	defer h.Close()
	no := func(int64, int64) {}
	mode = "503"
	if err := fetchTo(h.URL, filepath.Join(d, "a"), 100, no); err == nil || !strings.Contains(err.Error(), "HTTP 503") {
		t.Fatal("ошибка сервера", err)
	}
	mode, hits = "", 0
	if err := fetchTo(h.URL, filepath.Join(d, "b"), 100, no); err == nil || !strings.Contains(err.Error(), "прервалось") || hits > 12 {
		t.Fatal("обрыв без продвижения должен закончиться", err, hits)
	}
	os.WriteFile(filepath.Join(d, "f"), nil, 0o644)
	hits = 0
	if err := fetchTo(h.URL, filepath.Join(d, "f", "x"), 100, no); err == nil || strings.Contains(err.Error(), "места") || strings.Contains(err.Error(), "сети") || hits != 1 {
		t.Fatal("сбой записи — не место и не сеть, повторять незачем", err, hits)
	}
	h.Close()
	if err := fetchTo(h.URL, filepath.Join(d, "c"), 100, no); err == nil || err.Error() != "сервер файлов недоступен" {
		t.Fatal("сервер выключен", err)
	}
}

// часть скачалась, но не распаковалась: второй раз не качаем; после перезапуска карта на месте и ничего не качается
func TestInstallOnce(t *testing.T) {
	retryStep = time.Millisecond
	b, l := makePack("hd/1.bin", "ячейка", "manifest.json", "M")
	srv := &flaky{files: map[string][]byte{"m": b}, sent: map[string]int{}}
	h := httptest.NewServer(srv)
	defer h.Close()
	p := packInfo{"map1", h.URL + "/m", int64(len(b)), sum(b), l, "gtasa", false}
	read := func(string) ([]byte, error) { return seal(packList{"", []packInfo{p}}), nil }
	d := t.TempDir()
	open := func() *store { s := newStore(d, testKey, read, nil); s.https = "http://"; return s }
	inst := func() error { return open().install(func(float64, string) {}) }

	was := freeSpace
	freeSpace = func(string) int64 { return 10 }
	if err := inst(); err == nil || !strings.Contains(err.Error(), "нет места") || srv.sent["m"] != 0 {
		t.Fatal("места нет — скачивать незачем", err, srv.sent)
	}
	freeSpace = was

	s := open()
	os.MkdirAll(filepath.Join(s.files(), "gtasa"), 0o755)
	block := filepath.Join(s.files(), "gtasa", "hd")
	os.WriteFile(block, nil, 0o644) // папку создать нельзя
	if err := inst(); err == nil || strings.Contains(err.Error(), "места") || strings.Contains(err.Error(), "повреждён") {
		t.Fatal("сбой записи назван неверно", err)
	}
	if s.needSize() == 0 {
		t.Fatal("недоставленная карта отмечена установленной")
	}
	os.Remove(block)
	if err := inst(); err != nil || srv.sent["m"] != len(b) {
		t.Fatal("скачано второй раз", err, srv.sent, len(b))
	}
	srv.down = true
	if s := open(); s.needSize() != 0 || inst() != nil || s.find("assets/gtasa/manifest.json") == "" {
		t.Fatal("после перезапуска карта должна быть на месте")
	}
}
