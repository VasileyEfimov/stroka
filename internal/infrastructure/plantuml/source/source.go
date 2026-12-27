// Package source проверяет общие ограничения исходника до разбора грамматики.
package source

import (
	"fmt"
	"strings"
	"unicode/utf8"
)

func Error(line int, message string) error {
	return fmt.Errorf("PlantUML: строка %d: %s", line, message)
}

// Lines нормализует CRLF и отклоняет чрезмерный вход и недопустимые символы XML.
func Lines(source string) ([]string, error) {
	if len(source) > 1<<20 {
		return nil, Error(1, "диаграмма превышает 1 MiB")
	}
	if !utf8.ValidString(source) {
		return nil, Error(1, "ожидается UTF-8")
	}
	for _, r := range source {
		if (r < 32 && r != '\n' && r != '\r' && r != '\t') || r == 0xfffe || r == 0xffff {
			return nil, Error(1, "недопустимый управляющий символ")
		}
	}
	lines := strings.Split(strings.ReplaceAll(source, "\r\n", "\n"), "\n")
	if len(lines) > 2000 {
		return nil, Error(1, "допускается не более 2000 строк")
	}

	first, last := -1, -1
	for i, line := range lines {
		s := strings.TrimSpace(line)
		if s != "" && !strings.HasPrefix(s, "'") {
			if first < 0 {
				first = i
			}
			last = i
		}
	}
	if first < 0 || strings.TrimSpace(lines[first]) != "@startuml" {
		return nil, Error(1, "ожидается @startuml")
	}
	if strings.TrimSpace(lines[last]) != "@enduml" {
		return nil, Error(last+1, "ожидается @enduml; исходник не завершен")
	}
	// Повторный @enduml в конце не открывает новую диаграмму. Убираем
	// только дубли из хвоста, сохраняя исходные номера строк для ошибок.
	for i := last - 1; i > first; i-- {
		s := strings.TrimSpace(lines[i])
		if s == "" || strings.HasPrefix(s, "'") {
			continue
		}
		if s != "@enduml" {
			break
		}
		lines[last] = ""
		last = i
	}
	return lines, nil
}

// Внутри заметки пустые строки и команды диаграммы остаются частью текста.
// Возвращаем индекс end note, чтобы продолжить разбор со следующей строки.
func NoteBlock(lines []string, start int) (string, int, error) {
	var parts []string
	for i := start + 1; i < len(lines); i++ {
		part := strings.TrimSpace(lines[i])
		if part == "end note" {
			return strings.Join(parts, "\n"), i, nil
		}
		if part == "@enduml" {
			break
		}
		if len(parts) >= 30 {
			return "", i, Error(i+1, "заметка превышает 30 строк")
		}
		if utf8.RuneCountInString(part) > 500 {
			return "", i, Error(i+1, "строка длиннее 500 символов")
		}
		parts = append(parts, part)
	}
	return "", start, Error(start+1, "ожидается end note")
}
