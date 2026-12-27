package state

import (
	"regexp"
	"strings"
	"stroka/internal/infrastructure/plantuml/source"
)

var declaration = regexp.MustCompile(`^state\s+(?:"([^"]+)"\s+as\s+)?([\pL_][\pL\pN_.-]*)(\s*\{)?$`)
var transition = regexp.MustCompile(`^(\[\*\]|[\pL_][\pL\pN_.-]*)\s*(-+>|\.\.>)\s*(\[\*\]|[\pL_][\pL\pN_.-]*)(?:\s*:\s*(.*))?$`)
var annotation = regexp.MustCompile(`^note\s+(left|right|top|bottom)\s+of\s+([\pL_][\pL\pN_.-]*)(?:\s*:\s*(.*))?$`)

func parse(lines []string) (diagram, error) {
	d := diagram{}
	ids := map[string]int{}
	stack := []int{-1}
	// Ссылки создают неявные состояния; объявление позднее уточняет подпись.
	ensure := func(id string, parent int) int {
		if i, ok := ids[id]; ok {
			return i
		}
		i := len(d.nodes)
		ids[id] = i
		d.nodes = append(d.nodes, node{id: id, label: id, parent: parent})
		return i
	}
	for i := 0; i < len(lines); i++ {
		s := strings.TrimSpace(lines[i])
		fail := func(message string) (diagram, error) { return diagram{}, source.Error(i+1, message) }
		if len(s) > 2000 {
			return fail("слишком длинная строка состояния")
		}
		if s == "" || strings.HasPrefix(s, "'") || strings.HasPrefix(s, "@startuml") || s == "@enduml" {
			continue
		}
		if strings.HasPrefix(s, "hide") && strings.Join(strings.Fields(s), " ") == "hide empty description" {
			d.hideEmptyDescription = true
			continue
		}
		if strings.HasPrefix(s, "title ") {
			d.title = strings.TrimSpace(strings.TrimPrefix(s, "title "))
			continue
		}
		parent := stack[len(stack)-1]
		if s == "}" {
			if len(stack) == 1 {
				return fail("лишняя закрывающая скобка")
			}
			stack = stack[:len(stack)-1]
			continue
		}
		if m := declaration.FindStringSubmatch(s); m != nil {
			n := ensure(m[2], parent)
			if d.nodes[n].parent != parent {
				return fail("состояние объявлено в другой группе")
			}
			if m[1] != "" {
				d.nodes[n].label = m[1]
			}
			if m[3] != "" {
				if d.nodes[n].compound {
					return fail("повторная группа состояний")
				}
				d.nodes[n].compound = true
				stack = append(stack, n)
				if len(stack) > 9 {
					return fail("вложенность состояний превышает 8")
				}
			}
			continue
		}
		if m := transition.FindStringSubmatch(s); m != nil {
			ends := [2]int{}
			for k, id := range []string{m[1], m[3]} {
				if id == "[*]" {
					ends[k] = len(d.nodes)
					d.nodes = append(d.nodes, node{parent: parent, initial: k == 0, terminal: k == 1})
				} else {
					ends[k] = ensure(id, parent)
				}
			}
			d.edges = append(d.edges, edge{ends[0], ends[1], m[4]})
			continue
		}
		if m := annotation.FindStringSubmatch(s); m != nil {
			target, ok := ids[m[2]]
			if !ok {
				return fail("неизвестное состояние заметки: " + m[2])
			}
			body := m[3]
			if !strings.Contains(s, ":") {
				parts := []string{}
				closed := false
				for i++; i < len(lines); i++ {
					if strings.TrimSpace(lines[i]) == "end note" {
						closed = true
						break
					}
					parts = append(parts, strings.TrimSpace(lines[i]))
					if len(parts) > 30 {
						return fail("заметка превышает 30 строк")
					}
				}
				if !closed {
					return fail("не завершена заметка")
				}
				body = strings.Join(parts, "\n")
			}
			d.notes = append(d.notes, note{target, m[1], body})
			continue
		}
		return fail("неподдерживаемая конструкция состояния: " + s)
	}
	if len(stack) != 1 {
		return d, source.Error(len(lines), "не закрыта группа состояний")
	}
	if len(d.nodes) == 0 {
		return d, source.Error(1, "нет состояний")
	}
	if len(d.nodes) > 64 || len(d.edges) > 128 || len(d.notes) > 64 {
		return d, source.Error(1, "лимит: 64 состояния, 128 переходов, 64 заметки")
	}
	return d, nil
}
