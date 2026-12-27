package files

import (
	"fmt"
	"os"
	"path/filepath"
)

// session.json и workspace.json заменяются атомарно. Поэтому блокируем
// отдельный постоянный файл, а не изменяющийся при замене системный объект.
// Закрытие дескриптора освобождает блокировку и при аварийном выходе.
func lockSettings(directory string) (func(), error) {
	if err := os.MkdirAll(directory, 0700); err != nil {
		return nil, err
	}
	f, err := os.OpenFile(filepath.Join(directory, "settings.lock"), os.O_CREATE|os.O_RDWR|copyOpenFlags, 0600)
	if err != nil {
		return nil, err
	}
	if err = lockFile(f); err != nil {
		f.Close()
		return nil, fmt.Errorf("не удалось заблокировать настройки Stroka: %w", err)
	}
	return func() { _ = f.Close() }, nil
}
