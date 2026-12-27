package graph

import (
	"fmt"
	"strings"
	"stroka/internal/infrastructure/plantuml/svg"
)

type laneBox struct {
	box
	name   string
	header int
}

// Вдоль потока идут слои графа, поперёк — дорожки в порядке появления.
// В одной ячейке может оказаться несколько ветвей одного исполнителя.
// Сначала измеряем всю ячейку, затем центрируем её как единое целое.
func arrangeLanes(d Diagram, boxes []box, layers [][]int) (layout, error) {
	right := d.Options.Direction == "right"
	top := 28
	if d.Title != "" {
		top += len(svg.TitleLines(d.Title))*20 + 32
	}
	padding, gap := d.Options.H(22), d.Options.V(68)
	if right {
		padding, gap = d.Options.V(22), d.Options.H(100)
	}
	ids := map[string]int{}
	var names []string
	var sizes []int
	header := 0
	for _, n := range d.Nodes {
		if _, ok := ids[n.Lane]; ok {
			continue
		}
		ids[n.Lane] = len(names)
		names = append(names, n.Lane)
		labelH := len(svg.TextLines(n.Lane))*20 + 24
		if right {
			sizes = append(sizes, labelH)
			header = 360
		} else {
			w, _ := svg.LabelSize(n.Lane)
			sizes = append(sizes, max(96, int(w)+24))
			header = max(header, labelH)
		}
	}
	cross := func(b box) int {
		if right {
			return b.h
		}
		return b.w
	}
	// Интервалы зависят от связей конкретного слоя, иначе один узел
	// с несколькими выходами растянул бы и все линейные участки.
	widths := make([][]int, len(layers))
	depths := make([]int, len(layers))
	gaps := make([]int, len(layers))
	step := captionStep(d)
	for _, e := range d.Edges {
		from := boxes[e.From].rank
		if right {
			w, _ := svg.LabelSize(e.Label)
			gap = max(gap, int(w)+48)
			gaps[from] += 24
		} else {
			gaps[from] += step
		}
	}
	for r, items := range layers {
		widths[r] = make([]int, len(names))
		for _, i := range items {
			b := &boxes[i]
			if d.Nodes[i].Shape == Box {
				w, _ := svg.LabelSize(d.Nodes[i].Label)
				b.w = max(120, int(w)+32)
			}
			if right && d.Nodes[i].Shape == Fork {
				b.w, b.h = 14, 220
			}
			k := ids[d.Nodes[i].Lane]
			if widths[r][k] > 0 {
				widths[r][k] += padding * 2
			}
			widths[r][k] += cross(*b)
			sizes[k] = max(sizes[k], widths[r][k])
			depth := b.h
			if right {
				depth = b.w
			}
			depths[r] = max(depths[r], depth)
		}
	}
	start, side := top, 24
	if right {
		start, side = 24, top
	}
	pos := start + header + 24
	for r, items := range layers {
		offset := make([]int, len(names))
		at := side
		for k, size := range sizes {
			offset[k] = at + padding + (size-widths[r][k])/2
			at += size + 2*padding
		}
		for _, i := range items {
			k := ids[d.Nodes[i].Lane]
			b := &boxes[i]
			b.x, b.y = offset[k], pos
			if right {
				b.x, b.y = pos+(depths[r]-b.w)/2, offset[k]
			}
			offset[k] += cross(*b) + 2*padding
		}
		pos += depths[r]
		if r+1 < len(layers) {
			pos += max(gap, gaps[r]+40)
		}
	}
	l := layout{boxes: boxes, railStep: step}
	for k, size := range sizes {
		span := size + 2*padding
		rect := box{x: side, y: start, w: span, h: pos - start + 24}
		if right {
			rect.x, rect.y = rect.y, rect.x
			rect.w, rect.h = rect.h, rect.w
		}
		l.lanes = append(l.lanes, laneBox{rect, names[k], header})
		side += span
	}
	l.width, l.height = side+24, pos+48
	l.railStart = side + 48
	if right {
		l.width, l.height = l.height, l.width
	}
	return l, svg.CheckSize(l.width, l.height)
}

func (l laneBox) draw(b *strings.Builder, right bool) {
	x, y, w, h := l.x, l.y, l.w, l.h
	fmt.Fprintf(b, `<g data-lane="true"><rect x="%d" y="%d" width="%d" height="%d" fill="none" stroke="#94a3b8"/>`, x, y, w, h)
	if right {
		w = l.header
	} else {
		h = l.header
	}
	fmt.Fprintf(b, `<rect x="%d" y="%d" width="%d" height="%d" fill="#e0f2fe" stroke="#94a3b8"/>`, x, y, w, h)
	svg.WriteText(b, float64(x+w/2), float64(y+h/2-(len(svg.TextLines(l.name))-1)*10+5), l.name, "middle")
	b.WriteString("</g>")
}
