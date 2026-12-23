package main

// Замена самой программы: новый Vexorium.exe скачивается из релиза, встаёт на место старого, и игра перезапускается.
// Нужна редко — когда растёт patchShell; обычные обновления приходят файлами (patch.go).

import (
	"archive/zip"
	"errors"
	"io"
	"io/fs"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

var exeURL = "https://github.com/tyronik2x2v2-stack/Vexorium/releases/latest/download/Vexorium-PC.zip"

// afterSelfUpdate: новая программа ждёт, пока закроется старая, и убирает её файл
func afterSelfUpdate() {
	exe, err := os.Executable()
	if err != nil {
		return
	}
	if pid, _ := strconv.Atoi(os.Getenv("VX_WAIT")); pid > 0 {
		os.Unsetenv("VX_WAIT")
		if p, err := os.FindProcess(pid); err == nil {
			done := make(chan bool)
			go func() { _, _ = p.Wait(); close(done) }()
			select {
			case <-done:
			case <-time.After(20 * time.Second):
			}
		}
	}
	_ = os.Remove(exe + ".old")
}

func selfUpdate(tmp string, progress func(float64)) error {
	exe, err := os.Executable()
	if err != nil {
		return errors.New("не удалось найти файл программы")
	}
	next := exe + ".new"
	f, err := os.Create(next) // до загрузки: можно ли писать в папку игры
	if err != nil {
		return errors.New(diskFail(err).Error() + " (попробуйте переместить Vexorium.exe на рабочий стол)")
	}
	f.Close()
	defer os.Remove(next)
	arc := filepath.Join(tmp, "Vexorium-PC.zip")
	_ = os.Remove(arc)
	_ = os.Remove(arc + ".part") // в релизе мог появиться другой файл
	var last time.Time
	if err := fetchTo(exeURL, arc, -1, func(n, all int64) {
		if all > 0 && time.Since(last) > 200*time.Millisecond {
			last = time.Now()
			progress(float64(n) / float64(all))
		}
	}); err != nil {
		return err
	}
	defer os.Remove(arc)
	if err := takeExe(arc, next); err != nil {
		return err
	}
	return swap(exe, next)
}

func takeExe(arc, dst string) error {
	bad := errors.New("файл повреждён при загрузке, повторите")
	z, err := zip.OpenReader(arc)
	if err != nil {
		return bad
	}
	defer z.Close()
	for _, e := range z.File {
		if !strings.EqualFold(path.Base(e.Name), "Vexorium.exe") {
			continue
		}
		r, err := e.Open()
		if err != nil {
			return bad
		}
		defer r.Close()
		o, err := os.Create(dst)
		if err != nil {
			return diskFail(err)
		}
		n, err := io.Copy(o, r) // CRC проверяет сам архив
		if e := o.Close(); err == nil {
			err = e
		}
		var disk *fs.PathError
		if errors.As(err, &disk) {
			return diskFail(err)
		}
		if err != nil {
			return bad
		}
		h := make([]byte, 2)
		if f, err := os.Open(dst); err == nil {
			_, _ = io.ReadFull(f, h)
			f.Close()
		}
		if n < 1<<20 || string(h) != "MZ" {
			return bad
		}
		return nil
	}
	return bad
}

// работающий exe нельзя перезаписать, но можно переименовать
func swap(exe, next string) error {
	old := exe + ".old"
	_ = os.Remove(old)
	if os.Rename(exe, old) != nil {
		return errors.New("не удалось заменить файл программы")
	}
	if os.Rename(next, exe) != nil {
		_ = os.Rename(old, exe)
		return errors.New("не удалось заменить файл программы")
	}
	c := exec.Command(exe)
	c.Env = append(os.Environ(), "VX_WAIT="+strconv.Itoa(os.Getpid()))
	if c.Start() != nil {
		_ = os.Remove(exe)
		_ = os.Rename(old, exe)
		return errors.New("новая версия не запустилась, осталась прежняя")
	}
	return nil
}
