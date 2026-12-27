package sequence

import (
	"stroka/internal/domain"
	"stroka/internal/infrastructure/plantuml/source"
	"stroka/internal/infrastructure/plantuml/svg"
)

type layout struct {
	width, height, header, boxHeight, groupHeader int
	ys, heights                                   []int
	positions, widths                             map[string]int
	labels                                        map[string][]string
}

// Нижний край линии жизни совпадает с началом повторного заголовка.
func (l layout) lifelineEnd(footer bool) int {
	if footer {
		return l.height - l.boxHeight - 20
	}
	return l.height - 50
}

const entitySymbolHeight = 34

func participantLabel(p participant) string {
	if p.kind == "actor" {
		return "«actor» " + p.label
	}
	return p.label
}
func participantLines(p participant, width int) []string {
	return svg.TextLinesWithin(participantLabel(p), width-24)
}

func arrange(d diagram) (layout, error) {
	options := d.options.Normalized()
	l := measure(d, options)
	err := svg.CheckSize(l.width, l.height)
	if err != nil && options.HorizontalSpacing == 100 && options.VerticalSpacing == 100 {
		// Только при обычных интервалах пробуем более плотную сетку.
		// Пересчитываем и переносы: узкая стрелка может потребовать больше строк.
		options.HorizontalSpacing, options.VerticalSpacing = 50, 75
		l = measure(d, options)
		err = svg.CheckSize(l.width, l.height)
	}
	if err != nil {
		line := 1
		if len(d.events) > 0 {
			line = d.events[len(d.events)-1].line
		}
		return layout{}, source.Error(line, err.Error())
	}
	return l, nil
}

func measure(d diagram, options domain.DiagramOptions) layout {
	positions, widths := map[string]int{}, map[string]int{}
	labels := make(map[string][]string, len(d.people))
	cursor := 40
	// Ширина ограничена настройкой, короткие подписи не растягиваются до максимума.
	// Кириллица измеряется тем же консервативным моноширинным шагом, что и переносы.
	for order := range d.people {
		i := order
		if options.ReverseParticipants {
			i = len(d.people) - 1 - order
		}
		p := d.people[i]
		// Переносим один раз до сжатия рамки. Повторный перенос по
		// округлённой ширине оставлял последнюю букву на отдельной строке.
		lines := participantLines(p, options.ParticipantWidth)
		labels[p.id] = lines
		w := 88
		for _, line := range lines {
			labelWidth, _ := svg.LabelSize(line)
			w = max(w, int(labelWidth)+24)
		}
		w = min(options.ParticipantWidth, max(88, w))
		if p.kind == "database" || p.kind == "queue" {
			w = max(w, 112)
		}
		widths[p.id] = w
		positions[p.id] = cursor + w/2
		cursor += w + options.H(140)
	}
	width := max(360, cursor-options.H(140)+40)
	// Ссылка ref привязана к крайнему участнику до расчета внешних заметок.
	// Иначе заметка справа от ref расширяла бы холст уже после его фиксации.
	last := 40
	for _, x := range positions {
		last = max(last, x)
	}
	for _, e := range d.events {
		if e.kind == "block" && e.arrow == "ref" {
			positions[e.from] = last
		}
	}
	left, right := 40, width-40
	for _, e := range d.events {
		x1, x2 := positions[e.from], positions[e.to]
		if e.kind == "note" {
			switch e.arrow {
			case "left of":
				left = min(left, x1-340)
			case "right of":
				right = max(right, x1+340)
			default:
				left = min(left, min(x1, x2)-160)
				right = max(right, max(x1, x2)+160)
			}
		}
		if e.kind == "message" && e.from == e.to {
			right = max(right, x1+342)
		}
	}
	if left < 40 {
		shift := 40 - left
		for id, x := range positions {
			positions[id] = x + shift
		}
		right += shift
	}
	width = max(width, right+40, svg.TitleWidth(d.title)+48)

	ys, heights := make([]int, len(d.events)), make([]int, len(d.events))
	boxHeight := 56
	for _, p := range d.people {
		h := len(labels[p.id])*20 + 24
		if p.kind == "entity" {
			h += entitySymbolHeight
		}
		boxHeight = max(boxHeight, h)
	}
	header := 40
	if d.title != "" {
		header = max(header, len(svg.TitleLines(d.title))*20+20)
	}
	groupHeader := header
	l := layout{positions: positions, widths: widths}
	for _, box := range d.boxes {
		left, right := boxBounds(d, box, l)
		header = max(header, groupHeader+len(svg.TextLinesWithin(box.label, right-left-24))*20+16)
	}
	y := header + boxHeight + 10
	anchor := y
	for i, e := range d.events {
		if e.kind == "activate" || e.kind == "deactivate" {
			ys[i] = anchor
			continue
		}
		h := max(20+options.V(20), len(eventLines(e, positions, width))*20+options.V(20))
		if e.kind == "ref" {
			h += 24
		}
		if e.kind == "end" {
			h = max(8, options.V(16))
		}
		if e.kind == "message" && e.from == e.to {
			h += max(26, options.V(30))
		}
		if e.kind == "block" {
			y += options.V(12)
		}
		ys[i], heights[i] = y, h
		y += h
		anchor = y
		if e.kind == "message" {
			anchor = y - 12
		}
	}
	height := y + 90
	if options.FooterParticipants {
		height = y + boxHeight + 60
	}
	return layout{width: width, height: height, header: header, boxHeight: boxHeight, groupHeader: groupHeader, ys: ys, heights: heights, positions: positions, widths: widths, labels: labels}
}
func boxBounds(d diagram, box participantBox, l layout) (int, int) {
	left, right := 1<<30, 0
	for i := box.first; i < box.end; i++ {
		p := d.people[i]
		left = min(left, l.positions[p.id]-l.widths[p.id]/2-16)
		right = max(right, l.positions[p.id]+l.widths[p.id]/2+16)
	}
	return left, right
}

// Перенос подписи соответствует ширине стрелки; заметки имеют собственную
// ширину и резервируют поля холста независимо от ширины участников.
func eventLines(e event, positions map[string]int, width int) []string {
	available := 320
	label := eventLabel(e)
	switch e.kind {
	case "message":
		if e.from != e.to {
			available = max(100, abs(positions[e.from]-positions[e.to])-40)
		}
	case "note":
		if e.arrow == "over" {
			available = max(320, abs(positions[e.from]-positions[e.to])+320) - 24
		} else {
			available = 296
		}
	case "ref":
		left, right := refBounds(e, positions, width)
		available = right - left - 24
	case "delay":
		available = width - 80 - e.depth*24
	case "block", "else":
		available = width - 80 - e.depth*24
		if e.kind == "block" {
			label = e.arrow + " " + e.text
		} else {
			label = "else " + e.text
		}
	}
	return svg.TextLinesWithin(label, available)
}

// Для ref over одни и те же границы задают ширину переноса и рамки.
// Учитываем обратный порядок участников и отступ от объемлющих групп.
func refBounds(e event, positions map[string]int, width int) (int, int) {
	x1, x2 := positions[e.from], positions[e.to]
	margin := 24 + e.depth*12
	return max(margin, min(x1, x2)-90), min(width-margin, max(x1, x2)+90)
}
