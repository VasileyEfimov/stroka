//go:build lang_index

// Package indexbin разворачивает встроенный индексатор по первому запросу.
// Во время работы IDE экземпляр один на процесс, независимо от числа проектов.
package indexbin

import (
	_ "embed"
	"errors"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"sync"
)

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
	n, err := io.WriteString(f, data)
	if err == nil && n != len(data) {
		err = io.ErrShortWrite
	}
	if err = errors.Join(err, f.Close()); err != nil {
		_ = os.Remove(path)
		_ = os.Remove(dir)
		return "", err
	}
	e.file = path
	return path, nil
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
