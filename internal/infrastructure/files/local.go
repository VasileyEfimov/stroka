package files

import (
	"bytes"
	"fmt"
	"io"
	"os"
	"path/filepath"
)

type Local struct{}

func (Local) Read(path string) ([]byte, error) {
	// Открытие FIFO без писателя может заблокировать все файловые команды.
	info, err := os.Stat(path)
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() {
		return nil, fmt.Errorf("открыть можно только обычный файл")
	}
	return os.ReadFile(path)
}

// Сначала полностью записываем временный файл рядом с документом, затем заменяем
// оригинал: ошибка записи не должна обрезать ранее сохраненный Markdown.
func (Local) Write(path string, data []byte) error {
	return writeFrom(path, bytes.NewReader(data), nil)
}

// Локальные результаты агента могут быть большими и двоичными. Не передаём
// их в WebView и не загружаем целиком в память.
func (Local) CopyRegular(source, destination string) error {
	info, err := os.Lstat(source)
	if err != nil {
		return err
	}
	if !info.Mode().IsRegular() {
		return fmt.Errorf("копировать можно только обычный файл")
	}
	if target, err := os.Stat(destination); err == nil && os.SameFile(info, target) {
		return fmt.Errorf("выберите другое место для копии")
	}
	f, err := os.Open(source)
	if err != nil {
		return err
	}
	defer f.Close()
	if current, err := f.Stat(); err != nil || !os.SameFile(info, current) {
		return fmt.Errorf("исходный файл изменился")
	}
	return writeFrom(destination, f, nil)
}

func (Local) WriteIfUnchanged(path string, data []byte, before string) error {
	actual, err := filepath.EvalSymlinks(path)
	if err != nil {
		return err
	}
	if actual != filepath.Clean(path) {
		return fmt.Errorf("путь изменился или содержит ссылку")
	}
	// Другой редактор или второе окно могли уже записать тот же снимок.
	// В таком случае не создаём временный файл и сохраняем время изменения.
	info, err := os.Lstat(path)
	if err != nil {
		return err
	}
	if info.Mode().IsRegular() && info.Size() == int64(len(data)) {
		current, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		if bytes.Equal(current, data) {
			last, err := os.Lstat(path)
			if err != nil || !os.SameFile(info, last) || !info.ModTime().Equal(last.ModTime()) {
				return fmt.Errorf("файл изменён на диске")
			}
			return nil
		}
	}
	return writeFrom(path, bytes.NewReader(data), &before)
}

func writeFrom(path string, source io.Reader, before *string) error {
	info, err := os.Lstat(path)
	mode := os.FileMode(0600)
	if err == nil {
		if !info.Mode().IsRegular() {
			return fmt.Errorf("сохранение разрешено только в обычный файл")
		}
		mode = info.Mode().Perm()
	} else if !os.IsNotExist(err) {
		return err
	}
	temp, err := os.CreateTemp(filepath.Dir(path), ".stroka-*")
	if err != nil {
		return err
	}
	defer os.Remove(temp.Name())
	if err = temp.Chmod(mode); err != nil {
		temp.Close()
		return err
	}
	if _, err = io.Copy(temp, source); err != nil {
		temp.Close()
		return err
	}
	if err = temp.Sync(); err != nil {
		temp.Close()
		return err
	}
	if err = temp.Close(); err != nil {
		return err
	}
	if before != nil {
		// Проверяем оригинал после Sync, как можно ближе к замене. При удалении,
		// подмене файла или несовпадении хотя бы одного байта сохраняем обе версии
		// на прежних местах (на диске и во вкладке).
		current, err := os.Lstat(path)
		if err != nil {
			return err
		}
		if info == nil || !os.SameFile(info, current) || current.Size() != int64(len(*before)) {
			return fmt.Errorf("файл изменён на диске")
		}
		raw, err := (Local{}).Read(path)
		if err != nil {
			return err
		}
		last, err := os.Lstat(path)
		if err != nil || !os.SameFile(current, last) || !current.ModTime().Equal(last.ModTime()) || string(raw) != *before {
			return fmt.Errorf("файл изменён на диске")
		}
	}
	return os.Rename(temp.Name(), path)
}

// O_EXCL защищает существующий файл и символическую ссылку, в том числе
// при одновременном создании из другого процесса; Save здесь не используется.
func (Local) CreateFile(path string) error {
	file, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return err
	}
	return file.Close()
}
func (Local) CreateDirectory(path string) error { return os.Mkdir(path, 0700) }
