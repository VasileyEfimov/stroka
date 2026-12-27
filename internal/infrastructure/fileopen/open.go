// Package fileopen передаёт локальные документы зарегистрированному просмотрщику ОС.
package fileopen

import (
	"os"
	"path/filepath"
	"strings"
)

// Open не запускает сам файл, ярлык или установщик. Отсутствие приложения
// для типа документа — штатный исход без диалога выбора.
func Open(path string) error {
	if !filepath.IsAbs(path) {
		return nil
	}
	info, err := os.Lstat(path)
	if err != nil {
		return err
	}
	if !info.Mode().IsRegular() {
		return nil
	}
	switch strings.ToLower(filepath.Ext(strings.TrimRight(path, " ."))) {
	case ".exe", ".com", ".msi", ".msp", ".msix", ".bat", ".cmd", ".ps1", ".vbs", ".scr", ".cpl", ".pif", ".lnk", ".url", ".hta",
		".desktop", ".appimage", ".run", ".jar", ".sh", ".command", ".app", ".pkg", ".workflow", ".webloc", ".scpt":
		return nil
	}
	return openAssociated(path)
}
