package desktop

import (
	"errors"
	"os"
	"path/filepath"

	"github.com/wailsapp/wails/v2/pkg/runtime"
	"stroka/internal/domain"
	"stroka/internal/usecase"
)

func (a *App) ConfigureSheets(service *usecase.CommandSheets, buttons func(bool, func(string), func(string, float64, uint)) bool) {
	a.sheets = service
	a.sheetButtons = buttons
}

func (c *Commands) InstallSheetButtons(visible bool) bool {
	a := c.app
	return a.sheetButtons != nil && a.sheetButtons(visible,
		func(name string) { runtime.EventsEmit(a.ctx, "command-sheet", name) },
		func(name string, center float64, seq uint) {
			runtime.EventsEmit(a.ctx, "command-sheet-hint", name, center, seq)
		},
	)
}

func (c *Commands) CommandSheets() (domain.Sheets, error) { return c.app.sheets.List() }
func (c *Commands) ChangeSheet(section, action string, before, after domain.SheetEntry) (domain.Sheets, error) {
	return c.app.sheets.Edit(section, action, before, after)
}

var yamlFilter = []runtime.FileFilter{{DisplayName: "YAML", Pattern: "*.yaml;*.yml"}}

func (c *Commands) PreviewSheetImport(section string) (domain.Sheets, error) {
	path, err := runtime.OpenFileDialog(c.app.ctx, runtime.OpenDialogOptions{Title: c.app.t("Импорт шпаргалок"), Filters: yamlFilter})
	if err != nil || path == "" {
		return nil, err
	}
	return c.app.sheets.Preview(path, section)
}
func (c *Commands) ImportSheets(entries domain.Sheets) (domain.Sheets, error) {
	return c.app.sheets.Import(entries)
}
func (c *Commands) ExportSheets(section string) (bool, error) {
	name := "Stroka"
	if section != "" {
		if !domain.SheetSection(section) {
			return false, errors.New(c.app.t("неизвестный раздел"))
		}
		name = section
	}
	path, err := runtime.SaveFileDialog(c.app.ctx, runtime.SaveDialogOptions{Title: c.app.t("Экспорт шпаргалок"), DefaultFilename: name + ".yaml", Filters: yamlFilter, CanCreateDirectories: true})
	if err != nil || path == "" {
		return false, err
	}
	if filepath.Ext(path) == "" {
		path += ".yaml"
		if _, err := os.Lstat(path); err == nil {
			ok, err := c.app.confirmOverwrite("Заменить файл YAML?", path)
			if err != nil || !ok {
				return false, err
			}
		} else if !os.IsNotExist(err) {
			return false, err
		}
	}
	if err = c.app.sheets.Export(path, section); err != nil {
		return false, err
	}
	return true, nil
}

func (a *App) ConfigureFileClipboard(copyFile func(string) error) { a.copyFile = copyFile }
func (c *Commands) WorkspaceCopyToClipboard(root, rel string, directory bool) error {
	a := c.app
	if a.workspaces == nil || a.copyFile == nil || rel == "" {
		return errors.New(c.app.t("копирование объекта недоступно"))
	}
	path, err := a.workspaces.EntryPath(root, rel, directory)
	if err != nil {
		return err
	}
	return a.copyFile(path)
}

func (c *Commands) DefaultCommandSheets() domain.Sheets {
	return usecase.DefaultCommandSheets()
}
