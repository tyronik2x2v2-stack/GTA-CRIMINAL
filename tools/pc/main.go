// Vexorium для ПК (Windows): окно WebView2 + встроенный локальный веб-сервер с файлами игры.
// Сборка: tools/pc/build-pc.sh (кросс-компиляция с Linux, без cgo).
package main

import (
	"embed"
	"encoding/json"
	"fmt"
	"io/fs"
	"mime"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"unsafe"

	webview2 "github.com/jchv/go-webview2"
)

//go:embed all:www
var files embed.FS

//go:embed key.txt
var packKey string // ключ личной сборки (build-pc.sh, VXKEY); в публичной пусто

func main() {
	afterSelfUpdate()
	root, _ := fs.Sub(files, "www")
	// типы из реестра Windows бывают испорчены другими программами — задаём свои
	mime.AddExtensionType(".js", "text/javascript")
	mime.AddExtensionType(".css", "text/css")
	mime.AddExtensionType(".json", "application/json")
	mime.AddExtensionType(".glb", "model/gltf-binary")
	mime.AddExtensionType(".m4a", "audio/mp4")
	mime.AddExtensionType(".hdr", "application/octet-stream")
	mime.AddExtensionType(".webmanifest", "application/manifest+json")

	// личная сборка с картой: файлы рядом с exe или в «Загрузках»
	exe, _ := os.Executable()
	home, _ := os.UserHomeDir()
	var up *delta
	if b, err := fs.ReadFile(root, "delta.gz"); err == nil {
		up, _ = readDelta(b)
	}
	pk, perr := findPack(up, filepath.Dir(exe), filepath.Join(home, "Downloads"))
	_, e := fs.Stat(root, "need-map")
	needMap := e == nil
	if perr != nil && needMap {
		message("VEXORIUM", perr.Error()+".\n\nСкачайте vex1.bin, vex2.bin, vex3.bin и vex4.bin в одну папку с Vexorium.exe и запустите его снова.")
		return
	}
	if needMap && pk == nil {
		message("VEXORIUM", "Рядом нет файлов игры.\n\nПоложите Vexorium.exe, vex1.bin, vex2.bin, vex3.bin и vex4.bin в одну папку и запустите Vexorium.exe снова.")
		return
	}
	saved := make(chan bool)
	go func() {
		defer close(saved)
		if pk != nil && needMap && !pk.ready {
			if err := pk.saveIPA(); err != nil {
				message("VEXORIUM", "Игра работает, но файл Vexorium.ipa для iPhone не создан:\n"+err.Error())
			}
		}
	}()
	defer func() { <-saved }()

	// постоянный порт — чтобы сохранения (localStorage) не терялись между запусками
	var ln net.Listener
	var err error
	for p := 47321; p < 47331; p++ {
		if ln, err = net.Listen("tcp", "127.0.0.1:"+strconv.Itoa(p)); err == nil {
			break
		}
	}
	if ln == nil {
		os.Exit(1)
	}
	var base http.Handler = http.FileServer(http.FS(root))
	read := func(n string) ([]byte, error) { return fs.ReadFile(root, n) }
	var old func(string) ([]byte, error)
	if pk != nil {
		if _, err := fs.Stat(root, "index.html"); err != nil {
			base, read = pk, pk.read // игра только в файлах рядом
		} else {
			inner := base // игра внутри exe, рядом осталась карта от старой сборки
			base = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if strings.HasPrefix(r.URL.Path, "/assets/gtasa/") {
					pk.ServeHTTP(w, r)
				} else {
					inner.ServeHTTP(w, r)
				}
			})
			old = pk.read
		}
	}
	data := filepath.Join(os.Getenv("LOCALAPPDATA"), "Vexorium")
	freeSpace = func(string) int64 { // папка может ещё не существовать, поэтому спрашиваем о её диске
		var n uint64
		d, err := syscall.UTF16PtrFromString(filepath.VolumeName(data) + `\`)
		if err != nil {
			return 0
		}
		if ok, _, _ := syscall.NewLazyDLL("kernel32.dll").NewProc("GetDiskFreeSpaceExW").Call(uintptr(unsafe.Pointer(d)), uintptr(unsafe.Pointer(&n)), 0, 0); ok == 0 {
			return 0
		}
		return int64(n)
	}
	fsrv := newPatcher(filepath.Join(data, "update"), patchURL, base, read)
	packs := newStore(filepath.Join(data, "private"), packKey, fsrv.read, old)
	fsrv.find = packs.find
	go http.Serve(ln, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-cache")
		fsrv.ServeHTTP(w, r)
	}))

	_ = os.MkdirAll(data, 0o755)
	w := webview2.NewWithOptions(webview2.WebViewOptions{
		Debug:     false,
		AutoFocus: true,
		DataPath:  data,
		WindowOptions: webview2.WindowOptions{
			Title:  "Vexorium RolePlay",
			Width:  1280,
			Height: 760,
			IconId: 1,
			Center: true,
		},
	})
	if w == nil {
		// нет WebView2 Runtime (старые Windows) — открываем страницу установки
		openURL("https://go.microsoft.com/fwlink/p/?LinkId=2124703")
		return
	}
	defer w.Destroy()
	w.SetSize(1280, 760, webview2.HintNone)
	// открыть ссылку в системном браузере (обновления и т.п.)
	_ = w.Bind("vxOpen", func(u string) bool {
		if strings.HasPrefix(u, "https://") {
			openURL(u)
			return true
		}
		return false
	})
	eval := func(js string, a ...any) { w.Dispatch(func() { w.Eval(fmt.Sprintf(js, a...)) }) }
	// что умеет оболочка и сколько личных файлов ещё не скачано
	_ = w.Bind("vxInfo", func() map[string]any { return map[string]any{"need": packs.needSize(), "open": packs.opened()} })
	// те же сообщения, что и у оболочки iPhone (tools/ios/main.m)
	_ = w.Bind("vxPost", func(msg string) {
		var m struct{ A, K string }
		_ = json.Unmarshal([]byte(msg), &m)
		go func() {
			switch m.A {
			case "booted":
				fsrv.booted()
			case "key":
				eval("window.vxKeyDone&&vxKeyDone(%t)", packs.setKey(m.K))
			case "patch": // только изменившиеся файлы: карта и сохранения не трогаются
				if err := fsrv.run(func(k float64) { eval("window.vxUpdateProgress&&vxUpdateProgress(%f)", k) }); err != nil {
					eval("window.vxUpdateError&&vxUpdateError(%s)", quote(err.Error()))
					return
				}
				eval("window.vxPatchDone&&vxPatchDone()")
			case "map":
				if err := packs.install(func(k float64, t string) { eval("window.vxMapProgress&&vxMapProgress(%f,%s)", k, quote(t)) }); err != nil {
					eval("window.vxMapError&&vxMapError(%s)", quote(err.Error()))
					return
				}
				eval("window.vxMapDone&&vxMapDone()")
			case "verify":
				if !fsrv.verify() {
					eval("location.reload()")
					return
				}
				n := packs.verify(func(k float64) { eval("window.vxVerifyProgress&&vxVerifyProgress(%f)", k) })
				eval("window.vxVerifyDone&&vxVerifyDone({game:0,map:%d})", n)
			case "shell": // сама программа: заменяем exe и перезапускаемся
				if err := selfUpdate(filepath.Join(data, "load"), func(k float64) { eval("window.vxUpdateProgress&&vxUpdateProgress(%f)", k) }); err != nil {
					eval("window.vxUpdateError&&vxUpdateError(%s)", quote(err.Error()))
					return
				}
				w.Dispatch(func() { w.Terminate() })
			}
		}()
	})
	w.Init("window.vxPC = true; window.vxVerify = 1; window.vxPatch = " + strconv.Itoa(patchShell) + ";")
	w.Navigate("http://" + ln.Addr().String() + "/index.html")
	w.Run()
}

func quote(s string) string { b, _ := json.Marshal(s); return string(b) }

func message(title, text string) {
	t, _ := syscall.UTF16PtrFromString(text)
	c, _ := syscall.UTF16PtrFromString(title)
	syscall.NewLazyDLL("user32.dll").NewProc("MessageBoxW").Call(0, uintptr(unsafe.Pointer(t)), uintptr(unsafe.Pointer(c)), 0x40)
}

func openURL(u string) {
	cmd := exec.Command("rundll32", "url.dll,FileProtocolHandler", u)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	_ = cmd.Start()
}
