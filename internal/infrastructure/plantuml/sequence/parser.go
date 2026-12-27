package sequence

import (
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"

	"stroka/internal/infrastructure/plantuml/source"
	"stroka/internal/infrastructure/plantuml/svg"
)

// Один и тот же идентификатор используется в объявлении, обоих концах
// сообщения, заметке и ref. Точка разделяет непустые части имени.
const identifier = `[\pL\pN_]+(?:\.[\pL\pN_]+)*`

var declaration = regexp.MustCompile(`^(participant|actor|database|queue|collections|entity)\s+(?:("[^"\n]+"|` + identifier + `)\s+as\s+(` + identifier + `)|(` + identifier + `)(?:\s+as\s+"([^"\n]+)")?)(?:\s+#([A-Za-z0-9]+))?$`)
var boxPattern = regexp.MustCompile(`^box(?:\s+"([^"\n]*)")?(?:\s+#([A-Za-z0-9]+))?$`)

// При вставке из документа между участниками, стрелкой и двоеточием
// встречаются неразрывные пробелы. Внутри текста сообщения их сохраняем.
var message = regexp.MustCompile(`^(` + identifier + `)[\s\p{Zs}]*(-->>|->>|-->|->|--?x|<--?>|<<--|<<-|<--|<-)[\s\p{Zs}]*(` + identifier + `)(?:[\s\p{Zs}]*:[\s\p{Zs}]*(.*))?$`)
var strictStyle = regexp.MustCompile(`(?i)^skinparam\s+style\s+strictuml$`)
var blockEnd = regexp.MustCompile(`^end(?:[\s\p{Zs}]+(alt|opt|loop|group|par|ref)(?:[\s\p{Zs}]+.*)?)?$`)
var refOver = regexp.MustCompile(`^ref\s+over\s+(.+?)\s*:\s*(.+)$`)
var blockStart = regexp.MustCompile(`^(alt|opt|loop|group|par)(?:#([A-Za-z0-9]+))?(?:\s+(.*))?$`)
var reference = regexp.MustCompile(`^ref\s+"([^"\n]+)"\s+as\s+(` + identifier + `)$`)
var notePattern = regexp.MustCompile(`^note\s+(left of|right of|over)\s+(` + identifier + `)(?:\s*,\s*(` + identifier + `))?(?:\s*:\s*(.*))?$`)

// Последняя часть номера растёт как целое число, например 1.9 → 1.10.
// Девять цифр оставляют запас на все 500 событий даже при 32-битном int.
var numberStart = regexp.MustCompile(`^autonumber\s+((?:[0-9]{1,9}\.){0,2})([0-9]{1,9})$`)

func parse(lines []string) (diagram, error) {
	d := diagram{}
	fail := func(line int, message string) (diagram, error) { return d, source.Error(line, message) }
	known := map[string]int{}
	declared := map[string]bool{}
	active := map[string]bool{}
	add := func(id string) {
		if _, ok := known[id]; !ok {
			known[id] = len(d.people)
			d.people = append(d.people, participant{id: id, label: id, kind: "participant", color: "#e2e8f0"})
		}
	}
	started, ended := false, false
	numbering, nextNumber := false, 1
	var prefix string
	var blocks []block
	openBox := -1
	refs := map[string]bool{}
	for i := 0; i < len(lines); i++ {
		line := i + 1
		s := strings.TrimSpace(lines[i])
		if s == "" || strings.HasPrefix(s, "'") {
			continue
		}
		if ended {
			return fail(line, "текст после @enduml")
		}
		if !started {
			if s != "@startuml" {
				return fail(line, "ожидается @startuml")
			}
			started = true
			continue
		}
		if s == "@enduml" {
			if openBox >= 0 {
				return fail(line, "ожидается end box")
			}
			if len(blocks) > 0 {
				return fail(line, "не закрыт блок "+blocks[len(blocks)-1].kind)
			}
			ended = true
			continue
		}
		if utf8.RuneCountInString(s) > 500 {
			return fail(line, "строка длиннее 500 символов")
		}
		// Внутри box допустимы только объявления: участники сохраняют порядок,
		// а рамка охватывает их линии жизни, независимо от расположения событий.
		if openBox >= 0 && s != "end box" && !declaration.MatchString(s) {
			return fail(line, "внутри box ожидается объявление участника или end box; вложенные box не поддерживаются")
		}
		// В конце внешней группы пустой else иногда оставляют вместо end.
		// Обрабатываем его как обычное закрытие с тем же номером строки.
		if s == "else" && len(blocks) == 1 && blocks[0].kind == "group" && beforeDiagramEnd(lines[i+1:]) {
			s = "end"
		}
		e := event{line: line, depth: len(blocks)}
		switch {
		case boxPattern.MatchString(s):
			if len(d.events) > 0 {
				return fail(line, "box объявляется до событий")
			}
			m := boxPattern.FindStringSubmatch(s)
			color := "#f1f5f9"
			if m[2] != "" {
				var ok bool
				color, ok = svg.Color(m[2])
				if !ok {
					return fail(line, "неподдерживаемый цвет box: #"+m[2])
				}
			}
			openBox = len(d.boxes)
			d.boxes = append(d.boxes, participantBox{label: m[1], color: color, first: len(d.people)})
			continue
		case s == "end box":
			if openBox < 0 {
				return fail(line, "end box без открытого box")
			}
			if len(d.people) == d.boxes[openBox].first {
				return fail(line, "box должен содержать участников")
			}
			d.boxes[openBox].end = len(d.people)
			openBox = -1
			continue
		case declaration.MatchString(s):
			m := declaration.FindStringSubmatch(s)
			id, label := m[3], strings.Trim(m[2], `"`)
			if id == "" {
				id = m[4]
				label = m[5]
				if label == "" {
					label = id
				}
			}
			if declared[id] || refs[id] {
				return fail(line, "участник уже объявлен: "+id)
			}
			if utf8.RuneCountInString(label) > 60 || utf8.RuneCountInString(id) > 60 {
				return fail(line, "имя участника длиннее 60 символов")
			}
			add(id)
			declared[id] = true
			color := "#e2e8f0"
			if m[6] != "" {
				var ok bool
				color, ok = svg.Color(m[6])
				if !ok {
					return fail(line, "неподдерживаемый цвет участника: #"+m[6])
				}
			}
			d.people[known[id]] = participant{id: id, label: label, kind: m[1], color: color}
			continue
		case strictStyle.MatchString(s):
			// Обычные стрелки SVG уже имеют треугольный наконечник strictuml.
			continue
		case s == "autonumber":
			numbering, prefix, nextNumber = true, "", 1
			continue
		case numberStart.MatchString(s):
			m := numberStart.FindStringSubmatch(s)
			numbering, prefix = true, m[1]
			nextNumber, _ = strconv.Atoi(m[2])
			continue
		case s == "autonumber stop":
			numbering = false
			continue
		case s == "autonumber resume":
			numbering = true
			continue
		case s == "..." || len(s) >= 6 && strings.HasPrefix(s, "...") && strings.HasSuffix(s, "..."):
			e.kind = "delay"
			e.text = "..."
			if len(s) >= 6 {
				e.text = strings.TrimSpace(s[3 : len(s)-3])
			}
		case strings.HasPrefix(s, "==") && strings.HasSuffix(s, "==") && len(s) >= 4:
			e.kind = "divider"
			e.text = strings.TrimSpace(s[2 : len(s)-2])
		case strings.HasPrefix(s, "title "):
			if d.title != "" {
				return fail(line, "повторный title")
			}
			d.title = strings.TrimSpace(s[6:])
			continue
		case message.MatchString(s):
			m := message.FindStringSubmatch(s)
			e.kind = "message"
			if numbering {
				e.number = prefix + strconv.Itoa(nextNumber)
				nextNumber++
			}
			e.from = m[1]
			e.to = m[3]
			e.arrow = m[2]
			e.text = m[4]
			if utf8.RuneCountInString(e.from) > 60 || utf8.RuneCountInString(e.to) > 60 {
				return fail(line, "идентификатор участника длиннее 60 символов")
			}
			if strings.HasPrefix(e.arrow, "<") && !strings.HasSuffix(e.arrow, ">") {
				e.from, e.to = e.to, e.from
			}
			add(e.from)
			add(e.to)
		case notePattern.MatchString(s):
			m := notePattern.FindStringSubmatch(s)
			e.kind = "note"
			e.arrow = m[1]
			e.from = m[2]
			e.to = m[3]
			if e.to == "" {
				e.to = e.from
			}
			e.text = m[4]
			if m[3] != "" && m[1] != "over" {
				return fail(line, "два участника допустимы только для note over")
			}
			for _, id := range []string{e.from, e.to} {
				if _, ok := known[id]; !ok && !refs[id] {
					return fail(line, "неизвестный участник "+id)
				}
			}
			if !strings.Contains(s, ":") {
				var content []string
				closed := false
				for i++; i < len(lines); i++ {
					if strings.TrimSpace(lines[i]) == "end note" {
						closed = true
						break
					}
					content = append(content, lines[i])
					if len(content) > 30 || utf8.RuneCountInString(lines[i]) > 500 {
						return fail(line, "заметка превышает 30 строк или 500 символов в строке")
					}
				}
				if !closed {
					return fail(line, "ожидается end note")
				}
				e.text = strings.Join(content, "\n")
			}
		case refOver.MatchString(s):
			m := refOver.FindStringSubmatch(s)
			// Промежуточные участники тоже проходят проверку. Крайние определяем
			// по порядку линий жизни, а не по порядку перечисления в ref.
			first, last := len(d.people), -1
			for _, name := range strings.Split(m[1], ",") {
				id := strings.TrimSpace(name)
				pos, ok := known[id]
				if !ok {
					return fail(line, "неизвестный участник ref over: "+id)
				}
				first, last = min(first, pos), max(last, pos)
			}
			e.kind, e.text = "ref", m[2]
			e.from, e.to = d.people[first].id, d.people[last].id
		case reference.MatchString(s):
			if len(blocks) >= 8 {
				return fail(line, "вложенность блоков превышает 8")
			}
			m := reference.FindStringSubmatch(s)
			if utf8.RuneCountInString(m[2]) > 60 || utf8.RuneCountInString(m[1]) > 200 {
				return fail(line, "слишком длинный идентификатор или подпись ref")
			}
			if refs[m[2]] {
				return fail(line, "повторный ref "+m[2])
			}
			if _, ok := known[m[2]]; ok {
				return fail(line, "ref совпадает с участником "+m[2])
			}
			refs[m[2]] = true
			e.kind = "block"
			e.arrow = "ref"
			e.text = m[1]
			e.from = m[2]
			blocks = append(blocks, block{kind: "ref"})
		case blockEnd.MatchString(s):
			if len(blocks) == 0 {
				return fail(line, "end без открытого блока")
			}
			current := blocks[len(blocks)-1]
			// Пояснение после имени блока не обязано повторять заголовок.
			closing := blockEnd.FindStringSubmatch(s)[1]
			if (closing != "" && closing != current.kind) || (closing == "" && current.kind == "ref") {
				return fail(line, "неверное закрытие "+current.kind)
			}
			if current.kind == "alt" || len(current.exits) != 0 {
				current.exits = append(current.exits, copyActive(active))
				if len(current.exits) == 1 {
					current.exits = append(current.exits, current.entry)
				}
				active = map[string]bool{}
				for _, state := range current.exits {
					for id, on := range state {
						active[id] = active[id] || on
					}
				}
				e.active = copyActive(active)
			}
			blocks = blocks[:len(blocks)-1]
			e.kind = "end"
			e.depth = len(blocks)
		case s == "else" || strings.HasPrefix(s, "else "):
			if len(blocks) == 0 || !blocks[len(blocks)-1].allowsElse() {
				return fail(line, "else допустим внутри alt, loop или group")
			}
			current := &blocks[len(blocks)-1]
			current.exits = append(current.exits, copyActive(active))
			active = copyActive(current.entry)
			e.kind = "else"
			e.text = strings.TrimSpace(strings.TrimPrefix(s, "else"))
			e.depth = len(blocks) - 1
			e.active = copyActive(active)

		case blockStart.MatchString(s):
			if len(blocks) >= 8 {
				return fail(line, "вложенность блоков превышает 8")
			}
			m := blockStart.FindStringSubmatch(s)
			e.kind, e.arrow, e.text = "block", m[1], m[3]
			if m[2] != "" {
				var ok bool
				e.color, ok = svg.Color(m[2])
				if !ok {
					return fail(line, "неподдерживаемый цвет блока: #"+m[2])
				}
			}
			blocks = append(blocks, block{kind: e.arrow, entry: copyActive(active)})
		default:
			fields := strings.Fields(s)
			head := fields[0]
			switch head {
			case "activate", "deactivate":
				if len(fields) != 2 {
					return fail(line, "ожидается "+head+" Участник")
				}
				id := fields[1]
				if _, ok := known[id]; !ok {
					return fail(line, "неизвестный участник "+id)
				}
				on := head == "activate"
				if active[id] == on {
					return fail(line, "несогласованная активация "+id)
				}
				active[id] = on
				e.kind = head
				e.from = id
			default:
				return fail(line, "неподдерживаемая конструкция: "+s)
			}
		}
		d.events = append(d.events, e)
		if len(d.people) > 32 || len(d.events) > 500 {
			return fail(line, "допускается не более 32 участников и 500 событий")
		}
	}
	if !ended {
		return fail(len(lines), "ожидается @enduml")
	}
	if len(d.people) > 32 {
		return fail(len(lines), "допускается не более 32 участников")
	}
	return d, nil
}

func beforeDiagramEnd(lines []string) bool {
	for _, raw := range lines {
		s := strings.TrimSpace(raw)
		if s != "" && !strings.HasPrefix(s, "'") {
			return s == "@enduml"
		}
	}
	return false
}
