//go:build lang_index

// Package indexbin разворачивает встроенный индексатор по первому запросу.
// Во время работы IDE экземпляр один на процесс, независимо от числа проектов.
package indexbin

import (
	"compress/gzip"
	_ "embed"
	"errors"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
)

const maxExecutableSize = 256 << 20

// Строка хранится в отображении самого исполняемого файла. До первого
// запроса её страницы не нужно читать, распаковывать или копировать в кучу.
//
//go:embed worker.bin
var image string

var worker executable

func Path() (string, error) {
	return worker.path(image)
}

func Close() {
	worker.close()
}

type executable struct {
	mu     sync.Mutex
	file   string
	closed bool
}

func (e *executable) path(data string) (string, error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.closed {
		return "", os.ErrClosed
	}
	if e.file != "" {
		return e.file, nil
	}
	// Не запускаем ничего из открытого проекта или PATH. У каждого окна
	// свой каталог с правами 0700. Файл закрывается до передачи exec.
	dir, err := os.MkdirTemp("", "stroka-index-")
	if err != nil {
		return "", err
	}
	name := "stroka-index"
	if runtime.GOOS == "windows" {
		name += ".exe"
	}
	path := filepath.Join(dir, name)
	f, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0700)
	if err != nil {
		_ = os.Remove(dir)
		return "", err
	}
	err = unpack(f, data, maxExecutableSize)
	if err = errors.Join(err, f.Close()); err != nil {
		_ = os.Remove(path)
		_ = os.Remove(dir)
		return "", err
	}
	e.file = path
	return path, nil
}

// Распаковываем из отображения программы сразу в закрытый для других
// пользователей каталог. Проверку CRC gzip выполняет только при чтении до
// конца потока. На точной границе лимита дочитываем его без записи на диск.
func unpack(out io.Writer, data string, limit int64) error {
	src := strings.NewReader(data)
	reader, err := gzip.NewReader(src)
	if err != nil {
		return err
	}
	defer reader.Close()
	reader.Multistream(false)
	n, err := io.Copy(out, io.LimitReader(reader, limit))
	if err != nil {
		return err
	}
	if n == 0 {
		return errors.New("пустой образ индексатора")
	}
	if n == limit {
		extra, err := io.Copy(io.Discard, io.LimitReader(reader, 1))
		if err != nil {
			return err
		}
		if extra > 0 {
			return errors.New("превышен размер образа индексатора")
		}
	}
	if src.Len() != 0 {
		return errors.New("лишние данные после образа индексатора")
	}
	return nil
}

func (e *executable) close() {
	e.mu.Lock()
	defer e.mu.Unlock()
	e.closed = true
	if e.file != "" {
		_ = os.Remove(e.file)
		_ = os.Remove(filepath.Dir(e.file))
		e.file = ""
	}
}
