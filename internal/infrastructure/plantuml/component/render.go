package component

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
	width, height, boxes, routes := l.width, l.height, l.boxes, l.routes
	var b strings.Builder
	// Масштабируем сетку вместе со шрифтом, чтобы высота подписей,
	// точки подключения и подложки по-прежнему совпадали с раскладкой.
	w, h := (width*g.style.fontSize+7)/14, (height*g.style.fontSize+7)/14
	if err := svg.CheckSize(w, h); err != nil {
		return "", err
	}
	b.WriteString(svg.StartWithViewBox(w, h, width, height, "Компонентная схема"))
	text := func(x, y int, label string) { svg.WriteText(&b, float64(x), float64(y), label, "middle") }
	if g.title != "" {
		svg.WriteTitle(&b, float64(width)/2, g.title)
	}
	for i, n := range g.nodes {
		box := boxes[i]
		fmt.Fprintf(&b, `<g data-line="%d" data-kind="%s">`, n.line, n.kind)
		switch {
		case n.implicit:
			fmt.Fprintf(&b, `<rect data-implicit="true" x="%d" y="%d" width="%d" height="%d" rx="4" fill="#f8fafc" stroke-dasharray="6 4"/>`, box.x, box.y, box.w, box.h)
		case n.kind == "actor":
			cx := box.x + box.w/2
			fmt.Fprintf(&b, `<circle cx="%d" cy="%d" r="12" fill="%s"/><path d="M%d %d v36 m-24 -24 h48 m-24 24 l-20 24 m20 -24 l20 24" fill="none"/>`, cx, box.y+20, n.color, cx, box.y+32)
		case n.kind == "database":
			svg.Database(&b, box.x, box.y, box.w, box.h, n.color)
		case n.kind == "cloud":
			svg.Cloud(&b, box.x, box.y, box.w, box.h, n.color)
		case n.kind == "collections":
			svg.Collections(&b, box.x, box.y, box.w, box.h, n.color)
		case n.kind == "queue":
			svg.Queue(&b, box.x, box.y, box.w, box.h, n.color)
		case n.kind == "interface":
			fmt.Fprintf(&b, `<circle cx="%d" cy="%d" r="14" fill="%s"/><path d="M%d %d v16"/>`, box.x+box.w/2, box.y+22, n.color, box.x+box.w/2, box.y+36)
		default:
			fmt.Fprintf(&b, `<rect x="%d" y="%d" width="%d" height="%d" rx="4" fill="%s"/>`, box.x, box.y, box.w, box.h, n.color)
		}
		switch {
		case n.kind == "actor":
			text(box.x+box.w/2, box.y+112, n.label)
		case n.kind == "frame" && n.container:
			w, _ := svg.LabelSize(n.label)
			tab := int(w) + 40
			fmt.Fprintf(&b, `<path d="M%d %d h%d l12 -12 V%d" fill="none"/>`, box.x, box.y+box.header-12, tab-12, box.y)
			text(box.x+tab/2, box.y+24, n.label)
		case n.container:
			fmt.Fprintf(&b, `<path d="M%d %dH%d" stroke="#cbd5e1"/>`, box.x, box.y+box.header-12, box.x+box.w)
			text(box.x+box.w/2, box.y+24, n.heading())
		case n.kind == "interface":
			text(box.x+box.w/2, box.y+72, n.label)
		default:
			if n.kind == "component" && !g.rectangleStyle {
				fmt.Fprintf(&b, `<rect x="%d" y="%d" width="16" height="10" fill="#f8fafc"/><rect x="%d" y="%d" width="16" height="10" fill="#f8fafc"/>`, box.x-6, box.y+16, box.x-6, box.y+32)
			}
			text(box.x+box.w/2, box.y+box.h/2-(len(svg.TextLines(n.heading()))-1)*10+5, n.heading())
		}
		b.WriteString(`</g>`)
	}
	// Рисуем привязки до фона заметок. Если на одной стороне несколько
	// заметок, линия к дальней не перечеркивает текст ближней.
	for i, a := range g.notes {
		r, target := l.notes[i], boxes[a.target]
		x, y := target.x+target.w/2, target.y
		nx, ny := r.x+r.w/2, r.y+r.h
		switch a.side {
		case "bottom":
			y, ny = target.y+target.h, r.y
		case "left", "right":
			x, nx = target.x, r.x+r.w
			if a.side == "right" {
				x, nx = target.x+target.w, r.x
			}
			y, ny = target.y+8, r.y+r.h-12
			if g.nodes[a.target].kind == "actor" {
				x, y = target.x+target.w/2, target.y+20
			} else if g.nodes[a.target].kind == "cloud" {
				y = target.y + 36
			}
		}
		fmt.Fprintf(&b, `<path d="M%d %dL%d %d" fill="none" stroke-dasharray="4 4"/>`, x, y, nx, ny)
	}
	for i, a := range g.notes {
		r := l.notes[i]
		fmt.Fprintf(&b, `<g data-line="%d" data-kind="note"><rect x="%d" y="%d" width="%d" height="%d" rx="3" fill="#fef3c7"/>`, a.line, r.x, r.y, r.w, r.h)
		svg.WriteText(&b, float64(r.x+14), float64(r.y+27), a.text, "start")
		b.WriteString(`</g>`)
	}

	// Стрелки поверх рамок, подписи — поверх линий с непрозрачной подложкой.
	for _, r := range routes {
		var path strings.Builder
		for j, p := range r.points {
			cmd := "L"
			if j == 0 {
				cmd = "M"
			}
			fmt.Fprintf(&path, "%s%d %d ", cmd, p[0], p[1])
		}
		dash, marker := "", ` marker-end="url(#open)"`
		if strings.Contains(r.link.arrow, "..") {
			dash = ` stroke-dasharray="5 4"`
		}
		if r.link.arrow == "--" {
			marker = ""
		}
		fmt.Fprintf(&b, `<path data-line="%d" d="%s" fill="none"%s%s/>`, r.link.line, path.String(), dash, marker)
	}
	for _, r := range routes {
		if r.link.label != "" {
			y := r.labelY - (len(svg.TextLines(r.link.label))-1)*10 + 5
			svg.WriteLabel(&b, float64(r.labelX), float64(y), r.link.label, "middle")
		}
	}
	b.WriteString(svg.End)
	return b.String(), nil
}
