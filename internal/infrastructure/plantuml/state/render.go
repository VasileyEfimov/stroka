package state

import (
	"fmt"
	"strings"
	"stroka/internal/infrastructure/plantuml/svg"
)

func draw(d diagram, l layout) string {
	var w strings.Builder
	w.WriteString(svg.Start(l.width, l.height, "Диаграмма состояний"))
	svg.WriteTitle(&w, float64(l.width)/2, d.title)
	// Сначала рамки групп: они не перекрывают дочерние состояния и переходы.
	for i, n := range d.nodes {
		if n.compound {
			b := l.nodes[i]
			fmt.Fprintf(&w, `<rect data-state-group="true" x="%g" y="%g" width="%g" height="%g" rx="12" fill="none"/>`, b.x, b.y, b.w, b.h)
			svg.WriteText(&w, b.x+12, b.y+22, n.label, "start")
		}
	}
	ports := connectionPorts(d, l)
	for j, e := range d.edges {
		b := l.nodes[e.to]
		p, q := ports[j][0], ports[j][1]
		rail := l.labelX + float64(d.options.Normalized().H(400)) + float64(j*12)
		departure := l.departures[j]
		// Входящий участок обходит заметки снизу и возвращается к границе
		// состояния по зазору между блоком и правой заметкой.
		approach := b.y + b.h + 12
		for k, a := range d.notes {
			if a.target == e.to {
				nb := l.notes[k]
				if nb.y+nb.h+12 > approach {
					approach = nb.y + nb.h + 12
				}
			}
		}
		// Каждый вход имеет отдельную высоту в зарезервированном поясе.
		approach += float64(q.lane * 8)
		fmt.Fprintf(&w, `<path data-state-transition="true" d="M%g %g H%g V%g H%g V%g H%g V%g H%g" fill="none" marker-end="url(#arrow)"/>`, p.x, p.y, p.rail, departure, rail, approach, q.rail, q.y, q.x)
	}
	for j, e := range d.edges {
		h := len(svg.TextLines(e.label))*20 + 8
		svg.WriteLabel(&w, l.labelX+10, l.departures[j]-float64(h)+22, e.label, "start")
	}

	for i, n := range d.nodes {
		if n.compound {
			continue
		}
		b := l.nodes[i]
		if n.initial || n.terminal {
			if n.terminal {
				fmt.Fprintf(&w, `<circle cx="%g" cy="%g" r="16" fill="#f8fafc"/>`, b.x+16, b.y+16)
			}
			fmt.Fprintf(&w, `<circle cx="%g" cy="%g" r="11" fill="#334155"/>`, b.x+16, b.y+16)
			continue
		}
		fmt.Fprintf(&w, `<rect data-state="true" x="%g" y="%g" width="%g" height="%g" rx="12" fill="#e0f2fe"/>`, b.x, b.y, b.w, b.h)
		svg.WriteText(&w, b.x+14, b.y+25, n.label, "start")
	}
	for i, a := range d.notes {
		b := l.notes[i]
		fmt.Fprintf(&w, `<rect data-state-note="true" x="%g" y="%g" width="%g" height="%g" rx="3" fill="#fef3c7"/>`, b.x, b.y, b.w, b.h)
		svg.WriteText(&w, b.x+10, b.y+22, a.text, "start")
	}
	w.WriteString(svg.End)
	return w.String()
}
