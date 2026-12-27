package desktop

import (
	"errors"
	"github.com/wailsapp/wails/v2/pkg/runtime"
	"os"
	"path/filepath"
	"strings"
	"stroka/internal/usecase"
)

// ConfigurePNGExports подключает файловый сценарий и нативные диалоги.
func (a *App) ConfigurePNGExports(exports *usecase.PNGExports) {
	a.pngExports = exports
	a.pngDialog = func(options runtime.SaveDialogOptions) (string, error) { return runtime.SaveFileDialog(a.ctx, options) }
	a.pngOverwrite = func(path string) (bool, error) {
		return a.confirmOverwrite("Заменить PNG?", path)
	}
}
func (c *Commands) ExportPNG(dataURL, name, directory string) (string, error) {
	a := c.app
	if a.pngExports == nil || a.pngDialog == nil {
		return "", errors.New(c.app.t("экспорт PNG не подключён"))
	}
	data, err := usecase.DecodePNG(dataURL)
	if err != nil {
		return "", err
	}
	name = filepath.Base(name)
	if name == "." || name == "" {
		name = a.t("Диаграмма") + ".png"
	}
	if !strings.EqualFold(filepath.Ext(name), ".png") {
		name = strings.TrimSuffix(name, filepath.Ext(name)) + ".png"
	}
	if info, err := os.Stat(directory); err != nil || !info.IsDir() || !filepath.IsAbs(directory) {
		directory = ""
	}
	path, err := a.pngDialog(runtime.SaveDialogOptions{Title: c.app.t("Экспорт схемы в PNG"), DefaultDirectory: directory, DefaultFilename: name, CanCreateDirectories: true, Filters: []runtime.FileFilter{{DisplayName: c.app.t("Изображение PNG"), Pattern: "*.png"}}})
	if err != nil || path == "" {
		return "", err
	}
	if filepath.Ext(path) == "" {
		path += ".png"
		// Нативный диалог не мог подтвердить замену имени, дополненного расширением.
		if _, err := os.Lstat(path); err == nil {
			confirmed, err := a.pngOverwrite(path)
			if err != nil || !confirmed {
				return "", err
			}
		} else if !os.IsNotExist(err) {
			return "", err
		}
	}
	if err = a.pngExports.Save(path, data); err != nil {
		return "", err
	}
	return path, nil
}
