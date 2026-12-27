package usecase

import (
	"errors"
	"fmt"
	"slices"
	"stroka/internal/domain"
)

type SheetStore interface {
	Update(func(domain.Sheets) error) (domain.Sheets, error)
	ReadYAML(path string) (domain.Sheets, error)
	WriteYAML(path string, value domain.Sheets) error
}

type CommandSheets struct{ store SheetStore }

func NewCommandSheets(store SheetStore) *CommandSheets { return &CommandSheets{store: store} }

// Отсутствие раздела и пустая подборка различаются. Новая версия приложения
// не должна возвращать удалённые пользователем записи.
func (c *CommandSheets) update(change func(domain.Sheets) error) (domain.Sheets, error) {
	return c.store.Update(func(data domain.Sheets) error {
		for name, entries := range initialCommands {
			if _, exists := data[name]; !exists {
				data[name] = slices.Clone(entries)
			}
		}
		if change != nil {
			return change(data)
		}
		return nil
	})
}

func (c *CommandSheets) List() (domain.Sheets, error) { return c.update(nil) }

func (c *CommandSheets) Edit(section, action string, before, after domain.SheetEntry) (domain.Sheets, error) {
	if !domain.SheetSection(section) {
		return nil, errors.New("неизвестный раздел")
	}
	if action != "delete" {
		if err := after.Validate(); err != nil {
			return nil, err
		}
	}
	return c.update(func(data domain.Sheets) error {
		entries := data[section]
		index := slices.Index(entries, before)
		if action != "add" && index < 0 {
			return errors.New("запись изменилась в другом окне, откройте шпаргалку заново")
		}
		for i, e := range entries {
			if action != "delete" && (action == "add" || i != index) && e.Command == after.Command {
				return errors.New("такая команда уже есть в этом разделе")
			}
		}
		switch action {
		case "add":
			data[section] = append(entries, after)
		case "edit":
			entries[index] = after
		case "delete":
			data[section] = slices.Delete(entries, index, index+1)
		default:
			return errors.New("неизвестное действие")
		}
		return nil
	})
}

func selectedSheets(data domain.Sheets, section string) (domain.Sheets, error) {
	if section == "" {
		return data, nil
	}
	if !domain.SheetSection(section) {
		return nil, errors.New("неизвестный раздел")
	}
	list, found := data[section]
	if !found {
		return nil, fmt.Errorf("в файле нет раздела %s", section)
	}
	return domain.Sheets{section: list}, nil
}

func (c *CommandSheets) Export(path, section string) error {
	data, err := c.List()
	if err != nil {
		return err
	}
	chosen, err := selectedSheets(data, section)
	if err != nil {
		return err
	}
	return c.store.WriteYAML(path, chosen)
}

// Для подтверждения передаём только новые записи. При записи проверяем
// совпадения ещё раз под блокировкой, файл импорта повторно не читаем.
func additions(local, incoming domain.Sheets) (domain.Sheets, error) {
	if len(incoming) == 0 {
		return nil, errors.New("не указаны разделы")
	}
	result := domain.Sheets{}
	for section, list := range incoming {
		if !domain.SheetSection(section) || list == nil {
			return nil, errors.New("неверный раздел шпаргалки")
		}
		seen := map[string]bool{}
		for _, item := range local[section] {
			seen[item.Command] = true
		}
		result[section] = []domain.SheetEntry{}
		for i, item := range list {
			if err := item.Validate(); err != nil {
				return nil, fmt.Errorf("%s, запись %d: %w", section, i+1, err)
			}
			if !seen[item.Command] {
				result[section] = append(result[section], item)
				seen[item.Command] = true
			}
		}
		if len(local[section])+len(result[section]) > domain.SheetMaxEntries {
			return nil, fmt.Errorf("%s: максимум %d команд", section, domain.SheetMaxEntries)
		}
	}
	return result, nil
}

func (c *CommandSheets) Preview(path, section string) (domain.Sheets, error) {
	incoming, err := c.store.ReadYAML(path)
	if err != nil {
		return nil, err
	}
	chosen, err := selectedSheets(incoming, section)
	if err != nil {
		return nil, err
	}
	local, err := c.List()
	if err != nil {
		return nil, err
	}
	return additions(local, chosen)
}

func (c *CommandSheets) Import(incoming domain.Sheets) (domain.Sheets, error) {
	return c.update(func(data domain.Sheets) error {
		delta, err := additions(data, incoming)
		if err != nil {
			return err
		}
		for section, list := range delta {
			data[section] = append(data[section], list...)
		}
		return nil
	})
}
