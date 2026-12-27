package sequence

import "stroka/internal/domain"

type participant struct{ id, label, kind, color string }
type event struct {
	kind, text, from, to, arrow string
	line, depth                 int
	number, color               string
	active                      map[string]bool
}

// participantBox объединяет последовательный диапазон явно объявленных участников.
// Группа не является событием и не меняет нумерацию сообщений.
type participantBox struct {
	label, color string
	first, end   int
}

type diagram struct {
	options domain.DiagramOptions
	boxes   []participantBox
	people  []participant
	events  []event
	title   string
}

// Подпись сообщения используется и при расчете высоты, и при рисовании:
// номер не перекрывает соседний текст после автоматического переноса.
func eventLabel(e event) string {
	if e.kind == "message" && e.number != "" {
		return e.number + ". " + e.text
	}
	return e.text
}

// block хранит состояние входа в условную ветку; else не наследует
// деактивации из взаимоисключающей предыдущей ветки.
type block struct {
	kind  string
	entry map[string]bool
	exits []map[string]bool
}

func copyActive(state map[string]bool) map[string]bool {
	result := map[string]bool{}
	for id, on := range state {
		result[id] = on
	}
	return result
}

func (b block) allowsElse() bool {
	return b.kind == "alt" || b.kind == "loop" || b.kind == "group"
}
