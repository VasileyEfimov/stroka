package usecase

import (
	"fmt"
	"strings"

	"stroka/internal/infrastructure/plantuml/svg"
)

func draw(g *diagram) (string, error) {
	l, err := arrange(g)
	if err != nil {
		return "", err
	}
	width, height, boxes, groups := l.width, l.height, l.boxes, l.groups
	var b strings.Builder
	b.WriteString(svg.Start(width, height, "Диаграмма вариантов использования"))
	text := func(x, y float64, label string) { svg.WriteText(&b, x, y, label, "middle") }
	if g.title != "" {
		svg.WriteTitle(&b, float64(width)/2, g.title)
	}
	for i, box := range groups {
		fmt.Fprintf(&b, `<rect data-line="%d" x="%d" y="%d" width="%d" height="%d" fill="none"/>`, g.groups[i].line, box.x, box.y, box.w, box.h)
		if g.groups[i].label != "" {
			text(float64(box.x+box.w/2), float64(box.y+22), g.groups[i].label)
		}
	}
	for _, r := range l.routes {
		e := r.link
		dash, marker := "", ` marker-end="url(#open)"`
		if strings.Contains(e.arrow, "..") {
			dash = ` stroke-dasharray="5 4"`
		}
		if strings.Contains(e.arrow, "|>") || strings.Contains(e.arrow, "<|") {
			marker = ` marker-end="url(#inheritance-end)"`
		}
		if e.arrow == "--" {
			marker = ""
		}
		var path strings.Builder
		for j, p := range r.points {
			cmd := "L"
			if j == 0 {
				cmd = "M"
			}
			fmt.Fprintf(&path, "%s%.1f %.1f ", cmd, p[0], p[1])
		}
		fmt.Fprintf(&b, `<path data-line="%d" d="%s" fill="none"%s%s/>`, e.line, path.String(), dash, marker)
	}
	for _, r := range l.routes {
		if r.link.label != "" {
			y := r.labelY - float64((len(svg.TextLines(r.link.label))-1)*10) + 5
			svg.WriteLabel(&b, r.labelX, y, r.link.label, "middle")
		}
	}

	for _, n := range g.nodes {
		box := boxes[n.id]
		fmt.Fprintf(&b, `<g data-line="%d">`, n.line)
		if n.kind == "usecase" {
			fmt.Fprintf(&b, `<ellipse cx="%.1f" cy="%.1f" rx="%.1f" ry="%.1f" fill="%s"/>`, box.x, box.y, box.rx, box.ry, n.color)
			text(box.x, box.y-float64((len(svg.TextLines(n.label))-1)*10)+5, n.label)
		} else {
			fmt.Fprintf(&b, `<circle cx="%.1f" cy="%.1f" r="12" fill="%s"/><path d="M%.1f %.1f v36 m-24 -24 h48 m-24 24 l-20 24 m20 -24 l20 24" fill="none"/>`, box.x, box.y-30, n.color, box.x, box.y-18)
			text(box.x, box.y+64, n.label)
		}
		b.WriteString(`</g>`)
	}
	b.WriteString(svg.End)
	return b.String(), nil
}
