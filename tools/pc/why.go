package main

// Настоящая причина сбоя. «Нет места» пишем, только если об этом сказала система: раньше так назывался любой сбой записи,
// а любой сбой связи назывался «нет сети».

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"errors"
	"io/fs"
	"net"
	"runtime"
	"syscall"
)

type diskError struct{ text string }

func (e diskError) Error() string { return e.text }

// коды Windows и Linux пересекаются (112 и 39 на Linux — совсем другое), поэтому смотрим на систему
func errnoText(n syscall.Errno, windows bool) string {
	if windows {
		switch n {
		case 112, 39, 1295: // DISK_FULL, HANDLE_DISK_FULL, DISK_QUOTA_EXCEEDED
			return "нет места на диске"
		case 5, 19: // ACCESS_DENIED, WRITE_PROTECT
			return "нет доступа к папке игры"
		case 32, 33: // SHARING_VIOLATION, LOCK_VIOLATION
			return "файл игры занят другой программой, закройте её и повторите"
		case 8, 14, 1450, 1455: // NOT_ENOUGH_MEMORY, OUTOFMEMORY, NO_SYSTEM_RESOURCES, COMMITMENT_LIMIT
			return "система не выделила память"
		case 225, 226: // VIRUS_INFECTED, VIRUS_DELETED
			return "антивирус заблокировал файл игры"
		case 23, 1117: // CRC, IO_DEVICE
			return "диск сообщил об ошибке чтения или записи"
		}
		return ""
	}
	switch n {
	case syscall.ENOSPC, syscall.EDQUOT:
		return "нет места на диске"
	case syscall.EACCES, syscall.EPERM, syscall.EROFS:
		return "нет доступа к папке игры"
	case syscall.ENOMEM:
		return "система не выделила память"
	case syscall.EIO:
		return "диск сообщил об ошибке чтения или записи"
	}
	return ""
}

func diskFail(err error) error {
	var d diskError
	if errors.As(err, &d) {
		return d
	}
	var n syscall.Errno
	if errors.As(err, &n) {
		if t := errnoText(n, runtime.GOOS == "windows"); t != "" {
			return diskError{t}
		}
	}
	if errors.Is(err, fs.ErrPermission) {
		return diskError{"нет доступа к папке игры"}
	}
	return diskError{"не удалось записать или прочитать файл на диске"}
}

func netFail(err error) error {
	var t net.Error
	var dns *net.DNSError
	var op *net.OpError
	var cert *tls.CertificateVerificationError
	var auth x509.UnknownAuthorityError
	switch {
	case errors.Is(err, context.Canceled), errors.Is(err, context.DeadlineExceeded), errors.As(err, &t) && t.Timeout(): // отменяет загрузку только таймер молчания сервера
		return errors.New("сервер файлов не ответил вовремя")
	case errors.As(err, &cert), errors.As(err, &auth):
		return errors.New("не удалось установить защищённое соединение, проверьте дату и время")
	case errors.As(err, &dns):
		return errors.New("нет сети")
	case errors.As(err, &op) && op.Op == "dial":
		return errors.New("сервер файлов недоступен")
	}
	return errors.New("соединение прервалось")
}

// свободное место на диске с папкой; 0 — неизвестно. Для Windows задаёт main.go
var freeSpace = func(dir string) int64 { return 0 }
