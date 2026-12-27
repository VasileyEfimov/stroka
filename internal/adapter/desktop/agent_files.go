package desktop

import (
	"bytes"
	"encoding/base64"
	"errors"
	"image"
	_ "image/gif"
	_ "image/jpeg"
	_ "image/png"
	"os"
	"path/filepath"
	"strings"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

type AgentFiles interface {
	Write(path string, data []byte) error
	CopyRegular(source, destination string) error
}

func (a *App) ConfigureAgentFiles(read func() []string, imageData func() []byte, store AgentFiles) {
	a.clipboardFiles = read
	a.clipboardImage = imageData
	a.agentFiles = store
	a.agentSave = func(opts runtime.SaveDialogOptions) (string, error) { return runtime.SaveFileDialog(a.ctx, opts) }
}

// Не читаем файлы при прикреплении. В чат попадут только видимые пользователю
// пути. Содержимое буфера запрашивается исключительно при вставке.
func (c *Commands) AgentFiles(paths []string, fromClipboard bool) ([]string, error) {
	if fromClipboard && c.app.clipboardFiles != nil {
		paths = c.app.clipboardFiles()
		if len(paths) == 0 && c.app.clipboardImage != nil {
			if data := c.app.clipboardImage(); len(data) > 0 {
				path, err := c.pasteImage(data)
				if err != nil {
					return nil, err
				}
				return []string{path}, nil
			}
		}
	}
	if len(paths) > 256 {
		return nil, errors.New(c.app.t("За раз можно прикрепить до 256 файлов"))
	}
	var accepted []string
	for _, path := range paths {
		if !filepath.IsAbs(path) {
			continue
		}
		path = filepath.Clean(path)
		if st, err := os.Stat(path); err == nil && st.Mode().IsRegular() {
			accepted = append(accepted, path)
		}
	}
	if len(paths) > 0 && len(accepted) == 0 {
		return nil, errors.New(c.app.t("Выберите обычные файлы на диске"))
	}
	return accepted, nil
}

// Путь из ответа определяет только источник копии. Место назначения всегда
// выбирает пользователь. Вложения и фрагменты кода не требуют временного
// файла в проекте и не исполняются при сохранении.
func (c *Commands) AgentSaveFile(source, name, format, content string) (bool, error) {
	a := c.app
	if a.agentFiles == nil || a.agentSave == nil {
		return false, errors.New(c.app.t("Сохранение файлов не подключено"))
	}
	var data []byte
	if len(content) > 8<<20 {
		return false, errors.New(c.app.t("Слишком большое вложение"))
	}
	switch format {
	case "file":
		if !filepath.IsAbs(source) || strings.HasPrefix(source, `\\`) || strings.HasPrefix(source, "//") || strings.ContainsAny(source, "\x00\r\n") {
			return false, errors.New(c.app.t("Нужен путь к локальному файлу"))
		}
		name = filepath.Base(source)
	case "text":
		data = []byte(content)
	case "base64":
		var err error
		data, err = base64.StdEncoding.DecodeString(content)
		if err != nil {
			return false, errors.New(c.app.t("Повреждённое вложение"))
		}
	default:
		return false, errors.New(c.app.t("Неизвестный тип вложения"))
	}
	if !filepath.IsLocal(name) || filepath.Base(name) != name || name == "." || strings.ContainsAny(name, "\x00\r\n/\\:") {
		return false, errors.New(c.app.t("Некорректное имя файла"))
	}
	title := a.t("Сохранить вложение")
	if format == "file" {
		title = a.t("Сохранить копию") + " · " + source
	}
	dest, err := a.agentSave(runtime.SaveDialogOptions{Title: title, DefaultFilename: name, CanCreateDirectories: true, ShowHiddenFiles: true})
	if err != nil || dest == "" {
		return false, err
	}
	if format == "file" {
		err = a.agentFiles.CopyRegular(source, dest)
	} else {
		err = a.agentFiles.Write(dest, data)
	}
	return err == nil, err
}

// Снимок из буфера не имеет пути. Выдаём его клиенту как обычное
// вложение только после вставки. Один файл может быть нужен нескольким
// сообщениям, в том числе в очереди, до завершения процессов этого окна.
func (c *Commands) AgentPasteImage(encoded string) (string, error) {
	const limit = 32 << 20
	if len(encoded) > base64.StdEncoding.EncodedLen(limit) {
		return "", errors.New(c.app.t("Изображение превышает 32 МиБ"))
	}
	data, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil || len(data) > limit {
		return "", errors.New(c.app.t("Некорректное изображение"))
	}
	return c.pasteImage(data)
}

func (c *Commands) pasteImage(data []byte) (string, error) {
	if len(data) > 32<<20 {
		return "", errors.New(c.app.t("Изображение превышает 32 МиБ"))
	}
	cfg, format, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || cfg.Width <= 0 || cfg.Height <= 0 || int64(cfg.Width)*int64(cfg.Height) > 64_000_000 {
		return "", errors.New(c.app.t("Нужен PNG, JPEG или GIF до 64 млн пикселей"))
	}
	a := c.app
	a.imagesMu.Lock()
	defer a.imagesMu.Unlock()
	if a.imagesClosed {
		return "", errors.New(c.app.t("Окно закрыто"))
	}
	f, err := os.CreateTemp("", "stroka-clipboard-*."+format)
	if err != nil {
		return "", err
	}
	_, err = f.Write(data)
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		os.Remove(f.Name())
		return "", err
	}
	a.pastedImages = append(a.pastedImages, f.Name())
	return f.Name(), nil
}

func (a *App) closeImages() {
	a.imagesMu.Lock()
	defer a.imagesMu.Unlock()
	a.imagesClosed = true
	for _, path := range a.pastedImages {
		_ = os.Remove(path)
	}
	a.pastedImages = nil
}
