package sequence

import (
	"fmt"
	"strings"

	"stroka/internal/infrastructure/plantuml/svg"
)

func draw(d diagram) (string, error) {
	l, err := arrange(d)
	if err != nil {
		return "", err
	}
	width, height, header, boxHeight := l.width, l.height, l.header, l.boxHeight
	ys, heights := l.ys, l.heights
	var b strings.Builder
	b.WriteString(svg.Start(width, height, "Диаграмма последовательностей"))
	text := func(x, y int, label, anchor string) { svg.WriteText(&b, float64(x), float64(y), label, anchor) }
	if d.title != "" {
		svg.WriteTitle(&b, float64(width)/2, d.title)
	}
	positions := l.positions
	// Подложка группы идет раньше рамок и линий жизни; ее цвет не закрывает
	// сообщения. Заголовок занимает отдельную полосу над участниками.
	for _, box := range d.boxes {
		bottom := height - 40
		if d.options.FooterParticipants {
			bottom = height - 10
		}
		left, right := boxBounds(d, box, l)
		fmt.Fprintf(&b, `<g data-sequence-box="true"><rect x="%d" y="%d" width="%d" height="%d" fill="%s" stroke="#94a3b8"/>`, left, l.groupHeader, right-left, bottom-l.groupHeader, box.color)
		fmt.Fprintf(&b, `<g data-box-title="true" font-weight="700">`)
		svg.WriteLines(&b, float64((left+right)/2), float64(l.groupHeader+22), svg.TextLinesWithin(box.label, right-left-24), "middle")
		b.WriteString(`</g></g>`)
	}
	// Сначала фон блоков: сообщения, линии жизни и активации остаются поверх рамок.
	stack := []int{}
	for i, e := range d.events {
		if e.kind == "block" {
			stack = append(stack, i)
		}
		if e.kind == "end" {
			start := stack[len(stack)-1]
			stack = stack[:len(stack)-1]
			x := 24 + e.depth*12
			fmt.Fprintf(&b, `<rect x="%d" y="%d" width="%d" height="%d" rx="3" fill="none" stroke="#94a3b8"/>`, x, ys[start], width-2*x, ys[i]+heights[i]-ys[start])
		}
	}

	drawParticipant := func(p participant, y int, footer bool) {
		x, w := positions[p.id], l.widths[p.id]
		fmt.Fprintf(&b, `<g data-participant="%s" data-kind="%s" data-footer="%t">`, p.id, p.kind, footer)
		lines := l.labels[p.id]
		labelY := y + boxHeight/2 - (len(lines)-1)*10 + 5
		switch p.kind {
		case "entity":
			// Символ сущности — круг на горизонтальной черте над именем.
			labelY += entitySymbolHeight / 2
			symbolY := labelY - 15 - entitySymbolHeight
			fmt.Fprintf(&b, `<circle cx="%d" cy="%d" r="12" fill="%s"/><path d="M%d %dh32"/>`, x, symbolY+12, p.color, x-16, symbolY+24)
		case "database":
			svg.Database(&b, x-w/2, y, w, boxHeight, p.color)
		case "collections":
			svg.Collections(&b, x-w/2, y, w, boxHeight, p.color)
		case "queue":
			svg.Queue(&b, x-w/2, y, w, boxHeight, p.color)
		default:
			fmt.Fprintf(&b, `<rect x="%d" y="%d" width="%d" height="%d" rx="6" fill="%s"/>`, x-w/2, y, w, boxHeight, p.color)
		}
		b.WriteString(`<g data-participant-label="true">`)
		svg.WriteLines(&b, float64(x), float64(labelY), lines, "middle")
		b.WriteString(`</g></g>`)
	}
	end := l.lifelineEnd(d.options.FooterParticipants)
	for _, p := range d.people {
		if !d.options.HideLifelines {
			fmt.Fprintf(&b, `<path data-lifeline="true" d="M%d %dV%d" fill="none" stroke-dasharray="5 5" stroke="#94a3b8"/>`, positions[p.id], header+boxHeight, end)
		}
		drawParticipant(p, header, false)
		if d.options.FooterParticipants {
			drawParticipant(p, end, true)
		}
	}

	// Активации рассчитаны с учетом независимых альтернативных веток.
	if !d.options.HideActivations {
		for _, span := range activationSpans(d, l) {
			fmt.Fprintf(&b, `<rect data-activation="true" x="%d" y="%d" width="12" height="%d" fill="#c7d2fe"/>`, positions[span.id]-6, span.start, span.end-span.start)
		}

	}
	for i, e := range d.events {
		top := ys[i]
		eventText := func(x, y int, anchor string) {
			svg.WriteLines(&b, float64(x), float64(y), eventLines(e, positions, width), anchor)
		}
		bottom := top + heights[i] - 12
		x1, x2 := positions[e.from], positions[e.to]
		fmt.Fprintf(&b, `<g data-line="%d">`, e.line)
		switch e.kind {
		case "message":
			attrs := ""
			if strings.Contains(e.arrow, "--") {
				attrs = ` stroke-dasharray="6 4"`
			}
			marker := "arrow"
			if strings.HasSuffix(e.arrow, "x") {
				marker = "cross"
			}
			if strings.HasPrefix(e.arrow, "<") && strings.HasSuffix(e.arrow, ">") {
				attrs += ` marker-start="url(#arrow)"`
			}
			if strings.Contains(e.arrow, ">>") || strings.Contains(e.arrow, "<<") {
				marker = "open"
			}
			if x1 == x2 {
				eventText(x1+22, top+18, "start")
				fmt.Fprintf(&b, `<path d="M%d %d h90 v24 h-90" fill="none" marker-end="url(#%s)"%s/>`, x1, bottom-24, marker, attrs)
			} else {
				eventText((x1+x2)/2, top+18, "middle")
				fmt.Fprintf(&b, `<path d="M%d %dH%d" fill="none" marker-end="url(#%s)"%s/>`, x1, bottom, x2, marker, attrs)
			}
		case "note":
			x := min(x1, x2) - 160
			w := max(320, abs(x2-x1)+320)
			if e.arrow == "left of" {
				x = x1 - 340
				w = 320
			}
			if e.arrow == "right of" {
				x = x1 + 20
				w = 320
			}
			fmt.Fprintf(&b, `<rect x="%d" y="%d" width="%d" height="%d" rx="4" fill="#fef3c7"/>`, x, top+4, w, heights[i]-8)
			eventText(x+w/2, top+24, "middle")
		case "divider":
			// Две линии отделяют этап; подложка закрывает их только под подписью.
			// Ширина прямоугольника зависит от текста, а не от всей диаграммы.
			labelWidth, labelHeight := svg.LabelSize(e.text)
			w, h := max(40, int(labelWidth)+24), max(28, int(labelHeight)+12)
			cy := top + heights[i]/2
			fmt.Fprintf(&b, `<g data-sequence-divider="true"><path data-divider-rule="true" d="M24 %dH%d" fill="none"/><path data-divider-rule="true" d="M24 %dH%d" fill="none"/><rect data-divider-caption="true" x="%d" y="%d" width="%d" height="%d" fill="#e2e8f0"/>`, cy-3, width-24, cy+3, width-24, (width-w)/2, cy-h/2, w, h)
			text(width/2, cy-(len(svg.TextLines(e.text))-1)*10+5, e.text, "middle")
			b.WriteString(`</g>`)
		case "delay":
			x := 32 + e.depth*12
			fmt.Fprintf(&b, `<rect data-delay="true" x="%d" y="%d" width="%d" height="%d" fill="#f8fafc" stroke="none"/>`, x, top+2, width-2*x, heights[i]-4)
			eventText(width/2, top+18, "middle")
		case "ref":
			left, right := refBounds(e, positions, width)
			fmt.Fprintf(&b, `<g data-ref-over="true"><rect x="%d" y="%d" width="%d" height="%d" fill="#f8fafc"/><path d="M%d %dh48v14l-8 8h-40z" fill="#e2e8f0"/>`, left, top+2, right-left, heights[i]-4, left, top+2)
			text(left+8, top+18, "ref", "start")
			eventText((left+right)/2, top+42, "middle")
			b.WriteString(`</g>`)
		case "block":
			if e.color != "" {
				x := 24 + e.depth*12
				fmt.Fprintf(&b, `<rect data-block-title="true" x="%d" y="%d" width="%d" height="%d" fill="%s" stroke="#94a3b8"/>`, x, top, width-2*x, heights[i], e.color)
			}
			eventText(40+e.depth*12, top+20, "start")
		case "else":
			fmt.Fprintf(&b, `<path d="M%d %dH%d" stroke-dasharray="4 4"/>`, 24+e.depth*12, top, width-24-e.depth*12)
			eventText(40+e.depth*12, top+22, "start")
		}
		b.WriteString(`</g>`)
	}
	b.WriteString(svg.End)
	return b.String(), nil
}
func abs(n int) int {
	if n < 0 {
		return -n
	}
	return n
}
