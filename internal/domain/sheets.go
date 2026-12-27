package domain

import (
	"errors"
	"strings"
	"unicode"
	"unicode/utf8"
)

const SheetMaxEntries = 1000

type SheetEntry struct {
	Command     string `json:"command" yaml:"command"`
	Description string `json:"description" yaml:"description"`
}
type Sheets map[string][]SheetEntry

func SheetSection(name string) bool {
	switch name {
	case "K8s", "Redis", "SSH", "Bash", "PostgreSQL", "ScyllaDB", "ClickHouse":
		return true
	}
	return false
}

// Проверяем фактический текст после разбора YAML. Даже экранированный
// перевод строки или управляющая последовательность не должны попасть в PTY.
func (e SheetEntry) Validate() error {
	for _, field := range []struct{ label, value string }{{"команда", e.Command}, {"описание", e.Description}} {
		if strings.TrimSpace(field.value) == "" {
			return errors.New(field.label + " не может быть пустой")
		}
		if !utf8.ValidString(field.value) || len(field.value) > 8192 {
			return errors.New(field.label + " должна быть в UTF-8 и не длиннее 8192 байт")
		}
		for _, c := range field.value {
			if unicode.IsControl(c) || c == '\u2028' || c == '\u2029' {
				return errors.New(field.label + " должна занимать одну строку без управляющих символов")
			}
		}
	}
	return nil
}
