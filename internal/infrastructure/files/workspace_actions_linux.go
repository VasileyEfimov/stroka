package files

import (
	"crypto/rand"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"golang.org/x/sys/unix"
)

// Если после Lstat файл подменили на FIFO, не ждать подключения писателя.
const copyOpenFlags = unix.O_NONBLOCK

// Удерживаем дескрипторы обоих родителей до завершения системного вызова.
// В отличие от проверки существования перед Rename, RENAME_NOREPLACE
// защищает и от конкурирующего создания в момент публикации.
func renameEntry(from *os.Root, src string, to *os.Root, target string) error {
	left, err := from.OpenFile(filepath.Dir(src), unix.O_PATH|unix.O_DIRECTORY, 0)
	if err != nil {
		return err
	}
	defer left.Close()
	right, err := to.OpenFile(filepath.Dir(target), unix.O_PATH|unix.O_DIRECTORY, 0)
	if err != nil {
		return err
	}
	defer right.Close()
	return unix.Renameat2(int(left.Fd()), filepath.Base(src), int(right.Fd()), filepath.Base(target), unix.RENAME_NOREPLACE)
}

// Домашняя корзина по спецификации freedesktop.org. При разных разделах
// системный вызов вернёт EXDEV. В этом случае исходник не копируем и не удаляем.
func trashEntry(root *os.Root, src string) error {
	data := os.Getenv("XDG_DATA_HOME")
	if data == "" {
		home, err := os.UserHomeDir()
		if err != nil {
			return err
		}
		data = filepath.Join(home, ".local", "share")
	}
	if !filepath.IsAbs(data) {
		return errors.New("для корзины нужен абсолютный путь XDG_DATA_HOME")
	}
	data = filepath.Clean(data)
	original := filepath.Join(root.Name(), src)
	trash := filepath.Join(data, "Trash")
	if original == trash || strings.HasPrefix(original, trash+"/") || strings.HasPrefix(trash, original+"/") {
		return errors.New("нельзя переместить системную корзину в себя")
	}
	if _, err := workspacePath("/", strings.TrimPrefix(data, "/")); err != nil {
		return err
	}
	if err := os.MkdirAll(data, 0700); err != nil {
		return err
	}
	base, err := os.OpenRoot(data)
	if err != nil {
		return err
	}
	defer base.Close()
	for _, name := range []string{"Trash", "Trash/info", "Trash/files"} {
		if err := base.Mkdir(name, 0700); err != nil && !errors.Is(err, os.ErrExist) {
			return err
		}
		fi, err := base.Lstat(name)
		if err != nil {
			return err
		}
		if !fi.IsDir() || fi.Sys().(*syscall.Stat_t).Uid != uint32(os.Geteuid()) || fi.Mode().Perm()&0022 != 0 {
			return errors.New("небезопасный каталог системной корзины")
		}
	}

	// Уникальный идентификатор не зависит от длины исходного имени. Менеджер
	// файлов восстанавливает полный путь из Path с экранированием для URL.
	id := "stroka-" + rand.Text()
	meta := "Trash/info/" + id + ".trashinfo"
	f, err := base.OpenFile(meta, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	path := (&url.URL{Path: original}).EscapedPath()
	_, err = fmt.Fprintf(f, "[Trash Info]\nPath=%s\nDeletionDate=%s\n", path, time.Now().Format("2006-01-02T15:04:05"))
	if err == nil {
		err = f.Sync()
	}
	closeErr := f.Close()
	if err == nil {
		err = closeErr
	}
	if err == nil {
		err = renameEntry(root, src, base, "Trash/files/"+id)
	}
	if err != nil {
		_ = base.Remove(meta)
	}
	return err
}
