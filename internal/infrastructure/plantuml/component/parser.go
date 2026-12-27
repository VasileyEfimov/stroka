package component

import (
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"

	"stroka/internal/infrastructure/plantuml/source"
	"stroka/internal/infrastructure/plantuml/svg"
)

const componentName = `("[^"\n]+"|\[[^\]\n]+\]|[\pL\pN_]+)`

var numericStyle = regexp.MustCompile(`(?i)^skinparam\s+(defaultFontSize|padding|margin|nodeSep|rankSep)\s+([0-9]+)$`)

var componentDeclaration = regexp.MustCompile(`^(?:(node|component|cloud|package|container|database|queue|collections|service|interface|actor|rectangle|frame)\s+("[^"\n]+"|[\pL\pN_]+)|\[([^\]\n]+)\])(?:\s+as\s+([\pL\pN_]+))?(?:\s+#([A-Za-z0-9]+))?\s*(\{)?$`)
var componentRelation = regexp.MustCompile(`^` + componentName + `\s*(-->|->|\.\.>|<--|<-|<\.\.|--)\s*` + componentName + `(?:\s*:\s*(.*))?$`)
var componentNote = regexp.MustCompile(`^note\s+(left|right|top|bottom)\s+of\s+` + componentName + `(?:\s*(:)\s*(.*))?$`)

func componentReference(s string) (string, bool) {
	switch s[0] {
	case '"':
		return s[1 : len(s)-1], true
	case '[':
		return strings.TrimSpace(s[1 : len(s)-1]), true
	default:
		return s, false
	}
}

func referenceKey(s string) string { return strings.ReplaceAll(s, `\n`, "\n") }

func parse(lines []string) (*diagram, error) {
	g := &diagram{style: style{fontSize: 14, padding: 16, margin: 32, nodeSep: 40, rankSep: 120}}
	fail := func(line int, message string) (*diagram, error) {
		return g, source.Error(line, message)
	}
	ids := map[string]int{}
	labels := map[string][]int{}
	var stack []int
	type pendingLink struct {
		from, to             string
		quotedFrom, quotedTo bool
		label, arrow         string
		line                 int
	}
	type pendingNote struct {
		name   string
		quoted bool
		note   note
	}
	var pendingLinks []pendingLink
	var pendingNotes []pendingNote
	started, ended := false, false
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
			if len(stack) > 0 {
				return fail(n, "не закрыт "+g.nodes[stack[len(stack)-1]].kind)
			}
			ended = true
		case s == "top to bottom direction":
			g.options.Direction = "down"
		case s == "left to right direction":
			g.options.Direction = "right"
		case numericStyle.MatchString(s):
			m := numericStyle.FindStringSubmatch(s)
			value, err := strconv.Atoi(m[2])
			if err != nil || value > 256 {
				return fail(n, "значение skinparam "+m[1]+" превышает 256")
			}
			switch strings.ToLower(m[1]) {
			case "defaultfontsize":
				if value < 1 {
					return fail(n, "размер шрифта должен быть положительным")
				}
				g.style.fontSize = value
			case "padding":
				g.style.padding = value
			case "margin":
				g.style.margin = value
			case "nodesep":
				g.style.nodeSep = value
			case "ranksep":
				g.style.rankSep = value
			}
		case s == "skinparam linetype ortho": // Раскладка уже строит ортогональные маршруты.
		case s == "skinparam componentStyle rectangle":
			g.rectangleStyle = true
		case s == "skinparam shadowing false": // SVG изначально рисуется без теней.
		case strings.HasPrefix(s, "title "):
			if g.title != "" {
				return fail(n, "повторный title")
			}
			g.title = strings.TrimSpace(s[6:])
		case s == "}":
			if len(stack) == 0 {
				return fail(n, "закрывающая скобка без блока")
			}
			stack = stack[:len(stack)-1]
		case componentNote.MatchString(s):
			if len(pendingNotes) >= 64 {
				return fail(n, "допускается не более 64 заметок")
			}
			m := componentNote.FindStringSubmatch(s)
			name, quoted := componentReference(m[2])
			body := m[4]
			if m[3] == "" {
				var err error
				body, i, err = source.NoteBlock(lines, i)
				if err != nil {
					return g, err
				}
			}
			pendingNotes = append(pendingNotes, pendingNote{name, quoted, note{side: m[1], text: body, line: n}})
		case componentDeclaration.MatchString(s):
			m := componentDeclaration.FindStringSubmatch(s)
			kind, id := m[1], m[4]
			label := strings.TrimSpace(m[3])
			quoted := true
			if kind == "" {
				if label == "" || label == "*" {
					return fail(n, "ожидается имя компонента")
				}
				kind = "component"
			} else {
				label, quoted = componentReference(m[2])
			}
			length := utf8.RuneCountInString(label)
			if length > 200 || (!quoted && length > 60) || utf8.RuneCountInString(id) > 60 {
				return fail(n, "подпись длиннее 200 или идентификатор длиннее 60 символов")
			}
			if id == "" {
				id = referenceKey(label)
			}
			if _, ok := ids[id]; ok {
				return fail(n, "повторный идентификатор "+id)
			}
			if m[6] != "" {
				switch kind {
				case "node", "component", "package", "rectangle", "frame":
				default:
					return fail(n, "этот вид узла не может содержать вложенные блоки")
				}
				if len(stack) >= 8 {
					return fail(n, "вложенность блоков превышает 8")
				}
			}
			if len(g.nodes) >= 64 {
				return fail(n, "допускается не более 64 узлов")
			}
			color := "#e2e8f0"
			if kind == "node" {
				color = "#f1f5f9"
			}
			if m[5] != "" {
				var ok bool
				color, ok = svg.Color(m[5])
				if !ok {
					return fail(n, "неподдерживаемый цвет: #"+m[5])
				}
			}
			parent := -1
			if len(stack) > 0 {
				parent = stack[len(stack)-1]
			}
			index := len(g.nodes)
			ids[id] = index
			labels[referenceKey(label)] = append(labels[referenceKey(label)], index)
			g.nodes = append(g.nodes, node{id: id, label: label, kind: kind, color: color, parent: parent, line: n, container: m[6] != "" || kind == "node" || kind == "package"})
			if parent >= 0 {
				g.nodes[parent].children = append(g.nodes[parent].children, index)
			} else {
				g.roots = append(g.roots, index)
			}
			if m[6] != "" {
				stack = append(stack, index)
			}
		case componentRelation.MatchString(s):
			m := componentRelation.FindStringSubmatch(s)
			from, qf := componentReference(m[1])
			to, qt := componentReference(m[3])
			pendingLinks = append(pendingLinks, pendingLink{from, to, qf, qt, m[4], m[2], n})
			if len(pendingLinks) > 500 {
				return fail(n, "допускается не более 500 связей")
			}
		default:
			return fail(n, "неподдерживаемая конструкция компонентной схемы: "+s)
		}
	}
	if !ended {
		return fail(len(lines), "ожидается @enduml")
	}
	// Без псевдонима ключом служит подпись с раскрытым \n. Одинаковые подписи
	// с разными псевдонимами допустимы, но ссылка по такой подписи неоднозначна.
	resolve := func(value string, quoted bool) (int, string) {
		key := referenceKey(value)
		if quoted {
			matches := labels[key]
			if len(matches) > 1 {
				return 0, "неоднозначное имя " + value + "; используйте псевдоним"
			}
			if len(matches) == 1 {
				return matches[0], ""
			}
		}
		if index, ok := ids[key]; ok {
			return index, ""
		}
		return 0, "неизвестный узел " + value
	}
	// Связь вложенного узла с внешним сервисом может быть единственным
	// упоминанием сервиса. Сначала разрешаем все явные объявления, чтобы
	// позднее объявление сохранило родителя. Подписи и заметки узлов не создают.
	for _, link := range pendingLinks {
		from, fromErr := resolve(link.from, link.quotedFrom)
		to, toErr := resolve(link.to, link.quotedTo)
		name := ""
		switch {
		case fromErr != "" && toErr == "" && !link.quotedFrom && g.nodes[to].parent >= 0:
			name = link.from
		case toErr != "" && fromErr == "" && !link.quotedTo && g.nodes[from].parent >= 0:
			name = link.to
		}
		if name == "" {
			continue
		}
		if utf8.RuneCountInString(name) > 60 {
			return fail(link.line, "идентификатор длиннее 60 символов")
		}
		if len(g.nodes) >= 64 {
			return fail(link.line, "допускается не более 64 узлов")
		}
		id := len(g.nodes)
		ids[name] = id
		g.roots = append(g.roots, id)
		g.nodes = append(g.nodes, node{id: name, label: name, kind: "rectangle", parent: -1, line: link.line, implicit: true})
	}
	for _, link := range pendingLinks {
		from, problem := resolve(link.from, link.quotedFrom)
		if problem != "" {
			return fail(link.line, problem)
		}
		to, problem := resolve(link.to, link.quotedTo)
		if problem != "" {
			return fail(link.line, problem)
		}
		if strings.HasPrefix(link.arrow, "<") {
			from, to = to, from
		}
		g.links = append(g.links, connection{from, to, link.line, link.label, link.arrow})
	}
	for _, pending := range pendingNotes {
		target, problem := resolve(pending.name, pending.quoted)
		if problem != "" {
			return fail(pending.note.line, problem)
		}
		pending.note.target = target
		g.notes = append(g.notes, pending.note)
	}
	return g, nil
}
