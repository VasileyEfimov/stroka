package entity

import (
	"regexp"
	"strconv"
	"strings"
	"stroka/internal/infrastructure/plantuml/source"
	"stroka/internal/infrastructure/plantuml/svg"
	"unicode/utf8"
)

var declaration = regexp.MustCompile(`^entity\s+(?:"([^"\n]+)"(?:\s+as\s+([\pL\pN_]+))?|([\pL\pN_]+))(?:\s+#([A-Za-z0-9]+))?\s*(\{)?$`)
var connection = regexp.MustCompile(`^([\pL\pN_]+)\s*(\|\||\|o|\}\||\}o)(--|\.\.)(\|\||o\||\|\{|o\{)\s*([\pL\pN_]+)(?:\s*:\s*(.*))?$`)
var divider = regexp.MustCompile(`^(?:--+|==+|__+|\.\.+)$`)
var bottomNote = regexp.MustCompile(`^note\s+bottom\s+of\s+(?:"([^"]+)"|([\pL\pN_]+))(?:\s*(:)\s*(.*))?$`)

func parse(lines []string) (diagram, error) {
	d := diagram{}
	known := map[string]int{}
	current := -1
	started, ended := false, false
	type pending struct {
		from, to, left, right, label string
		dashed                       bool
		line                         int
	}
	var links []pending
	notes := 0
	fail := func(line int, message string) (diagram, error) { return d, source.Error(line, message) }
	for i := 0; i < len(lines); i++ {
		n := i + 1
		s := strings.TrimSpace(lines[i])
		if s == "" || strings.HasPrefix(s, "'") {
			continue
		}
		if ended {
			return fail(n, "текст после @enduml")
		}
		if !started {
			if s != "@startuml" {
				return fail(n, "ожидается @startuml")
			}
			started = true
			continue
		}
		if utf8.RuneCountInString(s) > 500 {
			return fail(n, "строка длиннее 500 символов")
		}
		if current >= 0 {
			if s == "}" {
				current = -1
				continue
			}
			if strings.HasPrefix(s, "@") || strings.HasPrefix(s, "!") || strings.ContainsAny(s, "{}") {
				return fail(n, "не закрыто тело entity или недопустимая команда поля")
			}
			if len(d.tables[current].fields) >= 128 {
				return fail(n, "не более 128 строк полей entity")
			}
			d.tables[current].fields = append(d.tables[current].fields, field{s, divider.MatchString(s), strings.HasPrefix(s, "*")})
			continue
		}
		switch {
		case s == "@enduml":
			ended = true
		case s == "skinparam linetype ortho": // Общий графический план уже использует ортогональные линии.
		case s == "hide circle": // В заголовке таблицы ER по умолчанию нет значка типа.
		case bottomNote.MatchString(s):
			m := bottomNote.FindStringSubmatch(s)
			id := m[1] + m[2]
			idx, ok := known[id]
			if !ok {
				return fail(n, "неизвестная сущность "+id)
			}
			notes++
			if notes > 64 {
				return fail(n, "не более 64 заметок entity")
			}
			body := m[4]
			if m[3] == "" {
				var err error
				body, i, err = source.NoteBlock(lines, i)
				if err != nil {
					return d, err
				}
			}
			d.tables[idx].notes = append(d.tables[idx].notes, note{body, n})
		case strings.HasPrefix(s, "title "):
			if d.title != "" {
				return fail(n, "повторный title")
			}
			d.title = strings.TrimSpace(s[6:])
		case declaration.MatchString(s):
			m := declaration.FindStringSubmatch(s)
			label, id := m[1], m[2]
			if label == "" {
				id = m[3]
				label = id
			}
			if id == "" {
				id = label
			}
			if _, ok := known[id]; ok {
				return fail(n, "повторная сущность "+id)
			}
			if len(d.tables) >= 64 || utf8.RuneCountInString(id) > 60 || utf8.RuneCountInString(label) > 200 {
				return fail(n, "превышены ограничения entity")
			}
			color := "#e2e8f0"
			if m[4] != "" {
				var ok bool
				color, ok = svg.Color(m[4])
				if !ok {
					return fail(n, "неподдерживаемый цвет entity")
				}
			}
			known[id] = len(d.tables)
			d.tables = append(d.tables, table{id: id, label: label, color: color, line: n})
			if m[5] != "" {
				current = len(d.tables) - 1
			}
		case connection.MatchString(s):
			m := connection.FindStringSubmatch(s)
			label := m[6]
			if strings.HasPrefix(label, `"`) {
				var err error
				label, err = strconv.Unquote(label)
				if err != nil {
					return fail(n, "неверные кавычки подписи связи")
				}
			}
			links = append(links, pending{m[1], m[5], m[2], m[4], label, m[3] == "..", n})
			if len(links) > 500 {
				return fail(n, "не более 500 связей entity")
			}
		default:
			return fail(n, "неподдерживаемая конструкция entity: "+s)
		}
	}
	if current >= 0 {
		return fail(len(lines), "не закрыто тело entity")
	}
	if !ended {
		return fail(len(lines), "ожидается @enduml")
	}
	if len(d.tables) == 0 {
		return fail(1, "нет сущностей")
	}
	// Имена разрешаются после объявлений; связь перед entity допустима и не создает неявную таблицу.
	for _, link := range links {
		from, ok := known[link.from]
		if !ok {
			return fail(link.line, "неизвестная сущность "+link.from)
		}
		to, ok := known[link.to]
		if !ok {
			return fail(link.line, "неизвестная сущность "+link.to)
		}
		d.relations = append(d.relations, relation{from, to, link.left, link.right, link.label, link.dashed, link.line})
	}
	return d, nil
}
