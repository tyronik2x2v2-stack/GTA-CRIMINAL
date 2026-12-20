// Vexorium для ПК (Windows): окно WebView2 + встроенный локальный веб-сервер с файлами игры.
// Сборка: tools/pc/build-pc.sh (кросс-компиляция с Linux, без cgo).
package main

import (
	"embed"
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

	webview2 "github.com/jchv/go-webview2"
)

//go:embed all:www
var files embed.FS

func main() {
	root, _ := fs.Sub(files, "www")
	mime.AddExtensionType(".glb", "model/gltf-binary")
	mime.AddExtensionType(".m4a", "audio/mp4")
	mime.AddExtensionType(".hdr", "application/octet-stream")
	mime.AddExtensionType(".webmanifest", "application/manifest+json")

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
	fsrv := http.FileServer(http.FS(root))
	go http.Serve(ln, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-cache")
		fsrv.ServeHTTP(w, r)
	}))

	data := filepath.Join(os.Getenv("LOCALAPPDATA"), "Vexorium")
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
	enterFullscreen(w)
	// открыть ссылку в системном браузере (обновления и т.п.)
	_ = w.Bind("vxOpen", func(u string) bool {
		if strings.HasPrefix(u, "https://") {
			openURL(u)
			return true
		}
		return false
	})
	w.Init("window.vxPC = true;")
	w.Navigate("http://" + ln.Addr().String() + "/index.html")
	w.Run()
}

// enterFullscreen превращает главное окно WebView2 в безрамочное полноэкранное окно.
func enterFullscreen(w webview2.WebView) {
	hwnd := uintptr(w.Window())
	user32 := syscall.NewLazyDLL("user32.dll")
	getSystemMetrics := user32.NewProc("GetSystemMetrics")
	setWindowLongPtr := user32.NewProc("SetWindowLongPtrW")
	setWindowPos := user32.NewProc("SetWindowPos")

	width, _, _ := getSystemMetrics.Call(0)  // SM_CXSCREEN
	height, _, _ := getSystemMetrics.Call(1) // SM_CYSCREEN
	if width == 0 || height == 0 {
		width, height = 1280, 760
	}

	const (
		wsPopup       = uintptr(0x80000000)
		wsVisible     = uintptr(0x10000000)
		wsClipSiblings = uintptr(0x04000000)
		wsClipChildren = uintptr(0x02000000)
		swpNoZOrder   = uintptr(0x0004)
		swpFrameChanged = uintptr(0x0020)
		swpShowWindow = uintptr(0x0040)
	)
	gwlStyle := int32(-16) // GWL_STYLE
	style := wsPopup | wsVisible | wsClipSiblings | wsClipChildren
	setWindowLongPtr.Call(hwnd, uintptr(gwlStyle), style)
	setWindowPos.Call(hwnd, 0, 0, 0, width, height, swpNoZOrder|swpFrameChanged|swpShowWindow)
}

func openURL(u string) {
	cmd := exec.Command("rundll32", "url.dll,FileProtocolHandler", u)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	_ = cmd.Start()
}
