// Vexorium для ПК (Windows): окно WebView2 + встроенный локальный веб-сервер с файлами игры.
// Сборка: tools/pc/build-pc.sh (кросс-компиляция с Linux, без cgo).
package main

import (
	"embed"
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

func main() {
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
	if perr != nil {
		message("VEXORIUM", perr.Error()+".\n\nСкачайте vex1.bin, vex2.bin, vex3.bin и vex4.bin в одну папку с Vexorium.exe и запустите его снова.")
		return
	}
	if _, err := fs.Stat(root, "need-map"); err == nil && pk == nil {
		message("VEXORIUM", "Рядом нет файлов игры.\n\nПоложите Vexorium.exe, vex1.bin, vex2.bin, vex3.bin и vex4.bin в одну папку и запустите Vexorium.exe снова.")
		return
	}
	saved := make(chan bool)
	go func() {
		defer close(saved)
		if pk != nil && !pk.ready {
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
	if pk != nil {
		base, read = pk, pk.read
	}
	data := filepath.Join(os.Getenv("LOCALAPPDATA"), "Vexorium")
	fsrv := newPatcher(filepath.Join(data, "update"), patchURL, base, read)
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
	// обновление по частям: карта и сохранения не трогаются
	_ = w.Bind("vxPatchStart", func() {
		go func() {
			js := "window.vxPatchDone&&vxPatchDone()"
			if err := fsrv.run(func(k float64) {
				w.Dispatch(func() { w.Eval(fmt.Sprintf("window.vxUpdateProgress&&vxUpdateProgress(%f)", k)) })
			}); err != nil {
				js = "window.vxUpdateError&&vxUpdateError(" + strconv.Quote(err.Error()) + ")"
			}
			w.Dispatch(func() { w.Eval(js) })
		}()
	})
	_ = w.Bind("vxBooted", func() { fsrv.booted() })
	w.Init("window.vxPC = true; window.vxPatch = " + strconv.Itoa(patchShell) + ";")
	w.Navigate("http://" + ln.Addr().String() + "/index.html")
	w.Run()
}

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
