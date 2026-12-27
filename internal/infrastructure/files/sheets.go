package files

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"unicode/utf8"

	"gopkg.in/yaml.v3"
	"stroka/internal/domain"
)

type SheetProfile struct{ Directory string }

const sheetLimit = 2 << 20

// Читаем дерево YAML без раскрытия ссылок. Проверка типов до преобразования
// в Go не позволяет превратить null, число или вложенный объект в команду.
func sheetMap(node *yaml.Node) (map[string]*yaml.Node, error) {
	if node == nil || node.Kind != yaml.MappingNode || node.ShortTag() != "!!map" {
		return nil, errors.New("ожидался набор полей")
	}
	fields := make(map[string]*yaml.Node)
	for i := 0; i < len(node.Content); i += 2 {
		key := node.Content[i]
		if !sheetString(key) || fields[key.Value] != nil {
			return nil, fmt.Errorf("строка %d: неверное или повторное поле", key.Line)
		}
		fields[key.Value] = node.Content[i+1]
	}
	return fields, nil
}

func sheetString(n *yaml.Node) bool {
	return n != nil && n.Kind == yaml.ScalarNode && n.ShortTag() == "!!str"
}

func decodeSheets(raw []byte) (domain.Sheets, error) {
	if !utf8.Valid(raw) {
		return nil, errors.New("шпаргалка должна быть в UTF-8")
	}
	decoder := yaml.NewDecoder(bytes.NewReader(raw))
	var doc, extra yaml.Node
	if err := decoder.Decode(&doc); err != nil {
		if err == io.EOF {
			return nil, errors.New("файл шпаргалок пуст")
		}
		return nil, err
	}
	if err := decoder.Decode(&extra); err != io.EOF {
		return nil, errors.New("ожидался один документ YAML")
	}
	top, err := sheetMap(doc.Content[0])
	if err != nil {
		return nil, err
	}
	version := top["version"]
	if len(top) != 2 || version == nil || version.Kind != yaml.ScalarNode || version.ShortTag() != "!!int" || version.Value != "1" || top["sections"] == nil {
		return nil, errors.New("ожидаются только version: 1 и sections")
	}
	sections, err := sheetMap(top["sections"])
	if err != nil {
		return nil, fmt.Errorf("sections: %w", err)
	}
	if len(sections) == 0 {
		return nil, errors.New("в sections нужен хотя бы один раздел")
	}
	result := domain.Sheets{}
	for i := 0; i < len(top["sections"].Content); i += 2 {
		key := top["sections"].Content[i]
		name := key.Value
		list := sections[name]
		if !domain.SheetSection(name) {
			return nil, fmt.Errorf("строка %d: неизвестный раздел %q", key.Line, name)
		}
		if list.Kind != yaml.SequenceNode || list.ShortTag() != "!!seq" {
			return nil, fmt.Errorf("%s, строка %d: нужен список команд", name, list.Line)
		}
		if len(list.Content) > domain.SheetMaxEntries {
			return nil, fmt.Errorf("%s: больше %d команд", name, domain.SheetMaxEntries)
		}
		result[name] = []domain.SheetEntry{}
		for i, node := range list.Content {
			fields, err := sheetMap(node)
			if err != nil {
				return nil, fmt.Errorf("%s, запись %d: %w", name, i+1, err)
			}
			if len(fields) != 2 || !sheetString(fields["command"]) || !sheetString(fields["description"]) {
				return nil, fmt.Errorf("%s, запись %d, строка %d: нужны два строковых поля command и description", name, i+1, node.Line)
			}
			entry := domain.SheetEntry{Command: fields["command"].Value, Description: fields["description"].Value}
			if err := entry.Validate(); err != nil {
				return nil, fmt.Errorf("%s, запись %d, строка %d: %w", name, i+1, node.Line, err)
			}
			result[name] = append(result[name], entry)
		}
	}
	return result, nil
}

func (SheetProfile) ReadYAML(path string) (domain.Sheets, error) {
	info, err := os.Lstat(path)
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() {
		return nil, errors.New("выберите обычный файл YAML")
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	raw, err := io.ReadAll(io.LimitReader(f, sheetLimit+1))
	if err != nil {
		return nil, err
	}
	if len(raw) > sheetLimit {
		return nil, errors.New("размер файла шпаргалок превышает 2 МиБ")
	}
	return decodeSheets(raw)
}

func (p SheetProfile) WriteYAML(path string, value domain.Sheets) error {
	if filepath.Clean(filepath.Dir(path)) == filepath.Clean(p.Directory) {
		return errors.New("выберите файл вне служебных настроек")
	}
	return saveSheetYAML(path, value)
}

func saveSheetYAML(path string, value domain.Sheets) error {
	for name, list := range value {
		if len(list) > domain.SheetMaxEntries {
			return fmt.Errorf("%s: максимум %d команд", name, domain.SheetMaxEntries)
		}
	}
	data, err := yaml.Marshal(struct {
		Version  int           `yaml:"version"`
		Sections domain.Sheets `yaml:"sections"`
	}{1, value})
	if err != nil {
		return err
	}
	if len(data) > sheetLimit {
		return errors.New("размер шпаргалок превышает 2 МиБ")
	}
	return (Local{}).Write(path, data)
}

// Между окнами сериализуем весь цикл чтение → изменение → замена.
// Существующий профиль без изменений не перезаписывается.
func (p SheetProfile) Update(change func(domain.Sheets) error) (domain.Sheets, error) {
	unlock, err := lockSettings(p.Directory)
	if err != nil {
		return nil, err
	}
	defer unlock()
	path := filepath.Join(p.Directory, "commands.yaml")
	current, err := p.ReadYAML(path)
	if err != nil && !os.IsNotExist(err) {
		return nil, fmt.Errorf("не удалось прочитать commands.yaml: %w", err)
	}
	next := domain.Sheets{}
	for name, list := range current {
		next[name] = slices.Clone(list)
	}
	if err := change(next); err != nil {
		return nil, err
	}
	if !maps.EqualFunc(current, next, slices.Equal[[]domain.SheetEntry]) {
		if err := saveSheetYAML(path, next); err != nil {
			return nil, err
		}
	}
	return next, nil
}
