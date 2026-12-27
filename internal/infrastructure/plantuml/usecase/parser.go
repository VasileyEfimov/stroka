package usecase

import (
	"regexp"
	"strings"
	"unicode/utf8"

	"stroka/internal/infrastructure/plantuml/source"
	"stroka/internal/infrastructure/plantuml/svg"
)

var usecaseDeclaration = regexp.MustCompile(`^(actor|usecase)\s+(?:"([^"\n]+)"\s+as\s+([\pL\pN_]+)|([\pL\pN_]+)(?:\s+as\s+"([^"\n]+)")?)(?:\s+#([A-Za-z0-9]+))?$`)
var boundaryDeclaration = regexp.MustCompile(`^(?:rectangle|package)(?:\s+"([^"\n]+)")?\s*\{$`)
var usecaseRelation = regexp.MustCompile(`^([\pL\pN_]+)\s*(-->|->|\.\.>|<--|<-|<\.\.|\.\.\|>|--\|>|<\|--|<\|\.\.|--)\s*([\pL\pN_]+)(?:\s*:\s*(.*))?$`)

func parse(lines []string) (*diagram, error) {
	g := &diagram{}
	fail := func(line int, message string) (*diagram, error) {
		return g, source.Error(line, message)
	}
	known := map[string]bool{}
	group := -1
	started, ended := false, false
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
		switch {
		case s == "@enduml":
			if group != -1 {
				return fail(n, "не закрыт rectangle")
			}
			ended = true
		case s == "left to right direction":
			g.leftRight = true
		case s == "top to bottom direction":
			g.leftRight = false
		case strings.HasPrefix(s, "title "):
			if g.title != "" {
				return fail(n, "повторный title")
			}
			g.title = strings.TrimSpace(s[6:])
		case boundaryDeclaration.MatchString(s):
			if group != -1 {
				return fail(n, "вложенные rectangle пока не поддержаны")
			}
			if len(g.groups) >= 32 {
				return fail(n, "допускается не более 32 rectangle")
			}
			m := boundaryDeclaration.FindStringSubmatch(s)
			group = len(g.groups)
			if utf8.RuneCountInString(m[1]) > 200 {
				return fail(n, "подпись rectangle длиннее 200 символов")
			}
			g.groups = append(g.groups, boundary{m[1], n})
		case s == "}":
			if group == -1 {
				return fail(n, "закрывающая скобка без rectangle")
			}
			group = -1
		case usecaseDeclaration.MatchString(s):
			m := usecaseDeclaration.FindStringSubmatch(s)
			id, label := m[3], m[2]
			if id == "" {
				id = m[4]
				label = m[5]
				if label == "" {
					label = id
				}
			}
			if known[id] {
				return fail(n, "повторный идентификатор "+id)
			}
			labelLimit := 200
			if m[1] == "actor" {
				labelLimit = 60
			}
			if utf8.RuneCountInString(id) > 60 || utf8.RuneCountInString(label) > labelLimit {
				return fail(n, "слишком длинный идентификатор или подпись (идентификатор/actor: 60, usecase: 200)")
			}
			if m[1] == "actor" && group != -1 {
				return fail(n, "actor внутри rectangle пока не поддержан")
			}
			color := "#e2e8f0"
			if m[6] != "" {
				var ok bool
				color, ok = svg.Color(m[6])
				if !ok {
					return fail(n, "неподдерживаемый цвет: #"+m[6])
				}
			}
			known[id] = true
			g.nodes = append(g.nodes, node{id, label, m[1], color, group, n})
			if len(g.nodes) > 32 {
				return fail(n, "допускается не более 32 узлов")
			}
		case usecaseRelation.MatchString(s):
			m := usecaseRelation.FindStringSubmatch(s)
			from, to, arrow := m[1], m[3], m[2]
			if strings.HasPrefix(arrow, "<") {
				from, to = to, from
			}
			g.links = append(g.links, link{from, to, m[4], arrow, n})
			if len(g.links) > 500 {
				return fail(n, "допускается не более 500 связей")
			}
		default:
			return fail(n, "неподдерживаемая конструкция диаграммы вариантов использования: "+s)
		}
	}
	if !ended {
		return fail(len(lines), "ожидается @enduml")
	}
	// Ссылки разрешаются после объявлений: допустимы связи перед определением узлов.
	for _, link := range g.links {
		for _, id := range []string{link.from, link.to} {
			if !known[id] {
				return fail(link.line, "неизвестный участник "+id)
			}
		}
	}
	return g, nil
}
