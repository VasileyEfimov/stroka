package plantuml

import (
	"regexp"
	"strings"
)

type diagramKind uint8

const (
	sequenceKind diagramKind = iota
	usecaseKind
	componentKind
	classKind
	activityKind
	stateKind
	entityKind
)

// Двоеточие в имени узла не открывает текст однострочной заметки.
var quotedNoteBlock = regexp.MustCompile(`^note\s+(?:left|right|top|bottom)\s+of\s+"[^"]+"$`)

// Слева от стрелки даже ключевое слово (например, frame) обозначает узел.
var linkStart = regexp.MustCompile(`^[\pL\pN_]+\s+[-<.|}]`)

// Участник entity и таблица ER объявляются одинаково. Проверяем стрелку
// только сразу после имени, чтобы не принять за сообщение текст подписи.
var messageStart = regexp.MustCompile(`^[\pL\pN_.]+[\s\p{Zs}]*(?:--?>|--?x|<<?-)`)

// Неквотированное имя перед as допустимо у участника sequence.
var participantAlias = regexp.MustCompile(`^entity\s+[\pL\pN_.]+\s+as\s+`)

// detect анализирует команды всего документа, пропуская заметки и комментарии.
// У usecase и компонентных схем общие границы package и rectangle. Явное
// объявление usecase важнее package, а компонентные узлы важнее rectangle.
func detect(lines []string) diagramKind {
	inNote := false
	var hasState, hasEntity, hasClass, hasActivity bool
	var hasSequence, hasTable, hasCollections bool
	var hasUsecase, hasComponent, hasRectangle, hasDirection, hasInterface bool
	for _, line := range lines {
		s := strings.TrimSpace(line)
		if s == "" || strings.HasPrefix(s, "'") {
			continue
		}
		if inNote {
			if s == "end note" {
				inNote = false
			}
			continue
		}
		if messageStart.MatchString(s) {
			hasSequence = true
			continue
		}
		if linkStart.MatchString(s) {
			continue
		}
		hasSequence = hasSequence || s == "autonumber"
		if i := strings.IndexAny(s, " \t"); i > 0 {
			switch s[:i] {
			case "note":
				inNote = !strings.Contains(s, ":") || quotedNoteBlock.MatchString(s)
				continue
			case "entity":
				hasEntity = true
				hasSequence = hasSequence || participantAlias.MatchString(s)
				hasTable = hasTable || strings.HasSuffix(s, "{")
			case "participant", "actor", "database", "queue", "activate", "deactivate", "autonumber":
				hasSequence = true
			case "collections":
				hasCollections = true
				hasSequence = true
			case "hide":
				hasState = hasState || strings.Join(strings.Fields(s), " ") == "hide empty description"
			case "state":
				hasState = true
			case "class", "enum":
				hasClass = true
			case "usecase":
				hasUsecase = true
			case "rectangle":
				hasRectangle = true
			case "node", "component", "cloud", "package", "container", "service", "frame":
				hasComponent = true
			case "interface":
				hasInterface = true
			}
		}
		if strings.HasPrefix(s, "[*]") {
			hasState = true
		} else if strings.HasPrefix(s, "[") {
			hasComponent = true
		}
		hasActivity = hasActivity || strings.HasPrefix(s, "|") || s == "start" || strings.HasPrefix(s, "if (") || strings.HasPrefix(s, ":") || s == "fork"
		hasRectangle = hasRectangle || s == "rectangle{"
		hasDirection = hasDirection || s == "left to right direction" || s == "top to bottom direction"
	}
	switch {
	case hasEntity && hasSequence && !hasTable:
		return sequenceKind
	case hasEntity:
		return entityKind
	case hasState:
		return stateKind
	case hasClass:
		return classKind
	case hasActivity:
		return activityKind
	case hasUsecase:
		return usecaseKind
	// Как и database, collections без структурных блоков обозначает участника.
	case hasComponent || hasCollections && (hasDirection || hasRectangle || hasInterface):
		return componentKind
	case hasRectangle:
		return usecaseKind
	case hasInterface:
		return classKind
	case hasDirection:
		return usecaseKind
	default:
		return sequenceKind
	}
}
