package activity

import (
	"regexp"
	"strings"
	"stroka/internal/infrastructure/plantuml/source"
	"unicode/utf8"
)

var condition = regexp.MustCompile(`^if\s*\((.*)\)\s*then\s*\((.*)\)$`)
var alternative = regexp.MustCompile(`^else(?:\s*\((.*)\))?$`)

func parse(lines []string) (diagram, error) {
	d := diagram{}
	var frontier []tail
	var blocks []block
	var lane string
	started, ended := false, false
	fail := func(n int, message string) (diagram, error) { return d, source.Error(n, message) }
	// frontier содержит только незавершенные выходы: stop/detach не соединяются
	// с последующими действиями. endif объединяет выходы альтернатив, fork — параллелизм.
	add := func(kind, label string, line int) int {
		index := len(d.steps)
		d.steps = append(d.steps, step{label: label, kind: kind, line: line, lane: lane})
		for _, t := range frontier {
			d.flows = append(d.flows, flow{t.from, index, t.label, line})
		}
		frontier = []tail{{index, ""}}
		return index
	}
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
		switch {
		case s == "@enduml":
			if len(blocks) > 0 {
				return fail(n, "не закрыт блок "+blocks[len(blocks)-1].kind)
			}
			ended = true
		case strings.HasPrefix(s, "title "):
			if d.title != "" {
				return fail(n, "повторный title")
			}
			d.title = strings.TrimSpace(s[6:])
		case strings.HasPrefix(s, "|"):
			// Смена исполнителя не создаёт шаг и не соединяет завершённые ветки.
			if len(s) < 3 || !strings.HasSuffix(s, "|") {
				return fail(n, "ожидается |название дорожки|")
			}
			lane = strings.TrimSpace(s[1 : len(s)-1])
			if lane == "" || strings.Contains(lane, "|") {
				return fail(n, "некорректное название дорожки")
			}
		case s == "start":
			add("start", "", n)
		case s == "stop" || s == "end":
			add("end", "", n)
			frontier = nil
		case s == "detach":
			add("detach", "", n)
			frontier = nil
		case strings.HasPrefix(s, ":"):
			content := strings.TrimPrefix(s, ":")
			count := 1
			for !strings.HasSuffix(content, ";") {
				i++
				if i >= len(lines) {
					return fail(n, "действие не закрыто ;")
				}
				count++
				if count > 30 || utf8.RuneCountInString(lines[i]) > 500 {
					return fail(n, "слишком длинное действие")
				}
				content += "\n" + strings.TrimSpace(lines[i])
			}
			add("action", strings.TrimSuffix(content, ";"), n)
		case condition.MatchString(s):
			m := condition.FindStringSubmatch(s)
			entry := add("decision", m[1], n)
			blocks = append(blocks, block{kind: "if", entry: entry})
			frontier = []tail{{entry, m[2]}}
		case alternative.MatchString(s):
			if len(blocks) == 0 || blocks[len(blocks)-1].kind != "if" {
				return fail(n, "else без if")
			}
			b := &blocks[len(blocks)-1]
			if b.hasElse {
				return fail(n, "повторный else")
			}
			b.exits = append(b.exits, frontier...)
			b.hasElse = true
			frontier = []tail{{b.entry, alternative.FindStringSubmatch(s)[1]}}
		case s == "endif":
			if len(blocks) == 0 || blocks[len(blocks)-1].kind != "if" {
				return fail(n, "endif без if")
			}
			b := blocks[len(blocks)-1]
			blocks = blocks[:len(blocks)-1]
			frontier = append(frontier, b.exits...)
			if !b.hasElse {
				frontier = append(frontier, tail{b.entry, ""})
			}
		case s == "fork":
			entry := add("fork", "", n)
			blocks = append(blocks, block{kind: "fork", entry: entry})
		case s == "fork again":
			if len(blocks) == 0 || blocks[len(blocks)-1].kind != "fork" {
				return fail(n, "fork again без fork")
			}
			b := &blocks[len(blocks)-1]
			b.exits = append(b.exits, frontier...)
			frontier = []tail{{b.entry, ""}}
		case s == "end fork":
			if len(blocks) == 0 || blocks[len(blocks)-1].kind != "fork" {
				return fail(n, "end fork без fork")
			}
			b := blocks[len(blocks)-1]
			blocks = blocks[:len(blocks)-1]
			frontier = append(frontier, b.exits...)
			add("fork", "", n)
		default:
			return fail(n, "неподдерживаемая конструкция activity: "+s)
		}
		if len(d.steps) > 128 || len(d.flows) > 500 || len(blocks) > 8 {
			return fail(n, "превышены ограничения activity")
		}
	}
	if !ended {
		return fail(len(lines), "ожидается @enduml")
	}
	return d, nil
}
