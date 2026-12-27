package usecase

import (
	"errors"
	"path/filepath"
	"strings"
	"stroka/internal/domain"
	"unicode/utf8"
)

// Entries отделяет создание объектов от сохранения существующего документа.
// Реализация обязана атомарно отказать, если имя уже занято.
type Entries interface {
	CreateFile(string) error
	CreateDirectory(string) error
}
type Navigation struct{ entries Entries }

func NewNavigation(entries Entries) *Navigation { return &Navigation{entries: entries} }

func entryPath(parent, name string, markdown bool) (string, error) {
	// Принимаем ровно одно имя; запрещаем обход пути и имена, несовместимые
	// с Windows. Каталог должен быть выбран явно, а не получен из cwd.
	if !filepath.IsAbs(parent) {
		return "", errors.New("выберите абсолютный путь каталога")
	}
	if name == "" || !utf8.ValidString(name) || strings.TrimSpace(name) != name || name == "." || name == ".." || strings.HasSuffix(name, ".") || strings.ContainsAny(name, "/\\<>:\"|?*") {
		return "", errors.New("недопустимое имя: укажите имя без пути и специальных символов")
	}
	for _, char := range name {
		if char < 32 {
			return "", errors.New("имя не должно содержать управляющие символы")
		}
	}
	base := strings.ToUpper(strings.SplitN(name, ".", 2)[0])
	if base == "CON" || base == "PRN" || base == "AUX" || base == "NUL" || (len(base) == 4 && (strings.HasPrefix(base, "COM") || strings.HasPrefix(base, "LPT")) && base[3] >= '1' && base[3] <= '9') {
		return "", errors.New("имя зарезервировано операционной системой")
	}
	if markdown && !strings.HasSuffix(strings.ToLower(name), ".md") {
		name += ".md"
	}
	if len(name) > 255 {
		return "", errors.New("имя слишком длинное")
	}
	return filepath.Join(parent, name), nil
}

// CreateFile оставляет точное имя, включая Dockerfile, Makefile и скрытые файлы.
func (n *Navigation) CreateFile(parent, name string) (*domain.Document, error) {
	path, err := entryPath(parent, name, false)
	if err != nil {
		return nil, err
	}
	format := documentFormat(path)
	if strings.EqualFold(filepath.Ext(path), ".svg") {
		format = "text"
	}
	if format == "image" {
		return nil, errors.New("для создания выберите имя текстового файла")
	}
	if err = n.entries.CreateFile(path); err != nil {
		return nil, err
	}
	return &domain.Document{Path: path, Format: format}, nil
}

func (n *Navigation) CreateMarkdown(parent, name string) (*domain.Document, error) {
	path, err := entryPath(parent, name, true)
	if err != nil {
		return nil, err
	}
	if err = n.entries.CreateFile(path); err != nil {
		return nil, err
	}
	return &domain.Document{Path: path, Text: ""}, nil
}
func (n *Navigation) CreatePlantUML(parent, name string) (*domain.Document, error) {
	if _, err := entryPath(parent, name, false); err != nil {
		return nil, err
	}
	if !strings.HasSuffix(strings.ToLower(name), ".puml") {
		name += ".puml"
	}
	path, err := entryPath(parent, name, false)
	if err != nil {
		return nil, err
	}
	if err = n.entries.CreateFile(path); err != nil {
		return nil, err
	}
	return &domain.Document{Path: path, Text: ""}, nil
}
func (n *Navigation) CreateDirectory(parent, name string) (string, error) {
	path, err := entryPath(parent, name, false)
	if err != nil {
		return "", err
	}
	if err = n.entries.CreateDirectory(path); err != nil {
		return "", err
	}
	return path, nil
}

// Создание эксклюзивно: существующий файл и символическая ссылка не перезаписываются.
func (n *Navigation) CreateMindmap(parent, name string) (*domain.Document, error) {
	if _, err := entryPath(parent, name, false); err != nil {
		return nil, err
	}
	if !strings.HasSuffix(strings.ToLower(name), ".stroka") {
		name += ".stroka"
	}
	path, err := entryPath(parent, name, false)
	if err != nil {
		return nil, err
	}
	if err = n.entries.CreateFile(path); err != nil {
		return nil, err
	}
	return &domain.Document{Path: path, Format: "mindmap"}, nil
}
