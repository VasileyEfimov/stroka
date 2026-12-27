package class

import (
	"regexp"
	"strings"
	"stroka/internal/infrastructure/plantuml/source"
	"stroka/internal/infrastructure/plantuml/svg"
	"unicode/utf8"
)

var declaration = regexp.MustCompile(`^(class|enum|interface)\s+(?:"([^"\n]+)"\s+as\s+([\pL\pN_]+)|([\pL\pN_]+))(?:\s+#([A-Za-z0-9]+))?\s*(\{)?$`)
var connection = regexp.MustCompile(`^([\pL\pN_]+)\s*(\*--|o--|-->|--|<\|--|<\|\.\.)\s*([\pL\pN_]+)(?:\s*:\s*(.*))?$`)

func parse(lines []string) (diagram, error) {
	d := diagram{}
	known := map[string]int{}
	current := -1
	started, ended := false, false
	type pending struct {
		from, to, label, kind string
		line                  int
	}
	var links []pending
	fail := func(n int, message string) (diagram, error) { return d, source.Error(n, message) }
	for i, line := range lines {
		n := i + 1
		s := strings.TrimSpace(line)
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
			if s == "@enduml" {
				return fail(n, "не закрыто тело класса")
			}
			if len(d.entities[current].members) >= 128 {
				return fail(n, "не более 128 членов класса")
			}
			d.entities[current].members = append(d.entities[current].members, s)
			continue
		}
		switch {
		case s == "@enduml":
			ended = true
		case strings.HasPrefix(s, "title "):
			if d.title != "" {
				return fail(n, "повторный title")
			}
			d.title = strings.TrimSpace(s[6:])
		case declaration.MatchString(s):
			m := declaration.FindStringSubmatch(s)
			id, label := m[3], m[2]
			if id == "" {
				id = m[4]
				label = id
			}
			if known[id] > 0 {
				return fail(n, "повторный класс "+id)
			}
			if len(d.entities) >= 64 || utf8.RuneCountInString(id) > 60 || utf8.RuneCountInString(label) > 200 {
				return fail(n, "превышены ограничения классов")
			}
			color := "#e2e8f0"
			if m[5] != "" {
				var ok bool
				color, ok = svg.Color(m[5])
				if !ok {
					return fail(n, "неподдерживаемый цвет")
				}
			}
			d.entities = append(d.entities, entity{id: id, label: label, kind: m[1], color: color, line: n})
			known[id] = len(d.entities)
			if m[6] != "" {
				current = len(d.entities) - 1
			}
		case connection.MatchString(s):
			m := connection.FindStringSubmatch(s)
			links = append(links, pending{m[1], m[3], m[4], m[2], n})
			if len(links) > 500 {
				return fail(n, "не более 500 связей")
			}
		default:
			return fail(n, "неподдерживаемая конструкция классов: "+s)
		}
	}
	if !ended {
		return fail(len(lines), "ожидается @enduml")
	}
	for _, link := range links {
		if known[link.from] == 0 || known[link.to] == 0 {
			return fail(link.line, "связь с неизвестным классом")
		}
		d.relations = append(d.relations, relation{known[link.from] - 1, known[link.to] - 1, link.label, link.kind, link.line})
	}
	return d, nil
}
