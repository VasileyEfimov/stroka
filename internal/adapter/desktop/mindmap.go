package desktop

import (
	"os"
	"path/filepath"
)

// Нативный диалог подтверждает выбранное имя, но не имя после добавления
// расширения. Проверяем именно конечный путь, как в экспорте PNG.
func mindmapSavePath(path string, confirm func(string) (bool, error)) (string, error) {
	if filepath.Ext(path) != "" {
		return path, nil
	}
	path += ".stroka"
	if _, err := os.Lstat(path); err == nil {
		accepted, err := confirm(path)
		if err != nil || !accepted {
			return "", err
		}
	} else if !os.IsNotExist(err) {
		return "", err
	}
	return path, nil
}
