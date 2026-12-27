package database

import (
	"errors"
	"strconv"
	"strings"
)

// Prepared возвращается в редактор до исполнения. При выполнении драйвер
// применяет ту же проверку независимо от источника вызова.
type Prepared struct {
	Text string `json:"text"`
	Sort bool   `json:"sort"`
}

type token struct {
	word       string
	start, end int
}

var invalidSQL = errors.New("проверьте кавычки, скобки и выполните один оператор")
var invalidLimit = errors.New("для этой выборки укажите один числовой LIMIT без выражений")

// Рассматриваем только внешний оператор. Слова внутри комментариев,
// литералов и подзапросов не определяют границу выдачи. Позиции нужны,
// чтобы не переформатировать ручной SQL и не дописать LIMIT в комментарий.
func scanSQL(engine, text string) ([]token, bool, error) {
	var words []token
	depth := 0
	sorted, order, ended := false, false, false
	for i := 0; i < len(text); {
		start := i
		ch := text[i]
		switch {
		case strings.ContainsRune(" \t\r\n\f\v", rune(ch)):
			i++
			continue
		case strings.HasPrefix(text[i:], "--") || (engine == "scylla" && strings.HasPrefix(text[i:], "//")) || (engine == "clickhouse" && ch == '#'):
			for i < len(text) && text[i] != '\n' && text[i] != '\r' {
				i++
			}
			continue
		case strings.HasPrefix(text[i:], "/*"):
			i += 2
			level := 1
			for level > 0 && i < len(text) {
				switch {
				case strings.HasPrefix(text[i:], "*/"):
					level--
					i += 2
				case engine == "postgres" && strings.HasPrefix(text[i:], "/*"):
					level++
					i += 2
				default:
					i++
				}
			}
			if level != 0 {
				return nil, false, invalidSQL
			}
			continue
		}
		if ended {
			return nil, false, invalidSQL
		}
		word := ""
		switch {
		case ch == ';':
			if depth != 0 {
				return nil, false, invalidSQL
			}
			ended = true
			i++
			continue
		case ch == '\'' || ch == '"' || ch == '`':
			escapes := engine == "clickhouse" || (engine == "postgres" && ch == '\'' && i > 0 && (text[i-1] == 'e' || text[i-1] == 'E'))
			i++
			for {
				if i >= len(text) {
					return nil, false, invalidSQL
				}
				if text[i] == '\\' && escapes {
					i += 2
					continue
				}
				i++
				if text[i-1] != ch {
					continue
				}
				if i >= len(text) || text[i] != ch {
					break
				}
				i++
			}
		case ch == '$':
			end := i + 1
			for end < len(text) && isWord(text[end]) {
				end++
			}
			if end >= len(text) || text[end] != '$' {
				return nil, false, invalidSQL
			}
			tag := text[start : end+1]
			pos := strings.Index(text[end+1:], tag)
			if pos < 0 {
				return nil, false, invalidSQL
			}
			i = end + 1 + pos + len(tag)
		case ch == '(':
			depth++
			i++
		case ch == ')':
			depth--
			i++
			if depth < 0 {
				return nil, false, invalidSQL
			}
		case isWord(ch):
			for i < len(text) && isWord(text[i]) {
				i++
			}
			word = strings.ToUpper(text[start:i])
		default:
			word = text[i : i+1]
			i++
		}
		sorted = sorted || (order && word == "BY")
		order = word == "ORDER"
		if depth == 0 {
			words = append(words, token{word, start, i})
			if len(words) > 64000 {
				return nil, false, errors.New("слишком много частей в запросе")
			}
		}
	}
	if depth != 0 || len(words) == 0 {
		return nil, false, invalidSQL
	}
	return words, sorted, nil
}

func isWord(c byte) bool {
	return c == '_' || c >= '0' && c <= '9' || c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= 128
}

func Prepare(engine, text string) (Prepared, error) {
	if len(text) > 1<<20 || strings.ContainsRune(text, 0) || strings.TrimSpace(text) == "" {
		return Prepared{}, errors.New("укажите запрос до 1 МиБ без нулевых байтов")
	}
	words, sort, err := scanSQL(engine, text)
	if err != nil {
		return Prepared{}, err
	}
	result := Prepared{Text: text, Sort: sort}
	first := words[0].word
	if first == "WITH" {
		for _, w := range words[1:] {
			switch w.word {
			case "SELECT", "TABLE", "VALUES":
				first = "SELECT"
			case "INSERT", "UPDATE", "DELETE", "MERGE":
				return result, nil
			}
			if first == "SELECT" {
				break
			}
		}
	}
	switch first {
	case "SELECT", "VALUES", "TABLE", "WITH":
	case "":
		return Prepared{}, errors.New("начните выборку с SELECT или WITH")
	default:
		return result, nil
	}
	// LIMIT BY и PER PARTITION LIMIT ограничивают отдельную группу.
	// FETCH, выражения, WITH TIES и неоднозначные формы не исполняем
	// без явной верхней границы числа возвращённых строк.
	bound := strconv.Itoa(MaxRows + 1)
	before := len(words)
	for i, w := range words {
		switch w.word {
		case "FETCH":
			return Prepared{}, invalidLimit
		case "OFFSET", "FOR", "ALLOW", "BYPASS", "SETTINGS", "FORMAT":
			before = min(before, i)
		case "LIMIT":
			if engine == "scylla" && i >= 2 && words[i-1].word == "PARTITION" && words[i-2].word == "PER" {
				continue
			}
			j := i + 1
			if engine == "clickhouse" && j+1 < len(words) && words[j+1].word == "," {
				j += 2
			}
			if j >= len(words) {
				return Prepared{}, invalidLimit
			}
			value := words[j]
			if j+1 < len(words) {
				switch words[j+1].word {
				case "OFFSET", "FOR", "ALLOW", "BYPASS", "SETTINGS", "FORMAT":
				case "BY":
					if engine == "clickhouse" {
						continue
					}
					return Prepared{}, invalidLimit
				default:
					return Prepared{}, invalidLimit
				}
			}
			n, err := strconv.ParseUint(value.word, 10, 64)
			if err != nil && value.word != "ALL" && value.word != "NULL" {
				return Prepared{}, invalidLimit
			}
			if err != nil || n > MaxRows+1 {
				result.Text = text[:value.start] + bound + text[value.end:]
			}
			return result, nil
		}
	}
	if before < 2 {
		return Prepared{}, invalidLimit
	}
	pos := words[before-1].end
	result.Text = text[:pos] + " LIMIT " + bound + text[pos:]
	return result, nil
}
