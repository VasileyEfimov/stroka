package state

import "stroka/internal/infrastructure/plantuml/svg"

type layout struct {
	nodes, notes  []box
	width, height int
	departures    []float64
	labelX        float64
}

// Состояния располагаются в порядке исходника, а обратные переходы идут по
// внешним дорожкам. В отличие от топологической сортировки это сохраняет циклы.
// Подписи переходов получают отдельные строки; заметки резервируют место заранее.
func arrange(d diagram) layout {
	options := d.options.Normalized()
	l := layout{nodes: make([]box, len(d.nodes)), notes: make([]box, len(d.notes)), departures: make([]float64, len(d.edges))}
	degree := make([]int, len(d.nodes))
	for _, e := range d.edges {
		degree[e.from]++
		degree[e.to]++
	}
	y := 80.0
	var place func(int, int)
	place = func(parent, depth int) {
		for i, n := range d.nodes {
			if n.parent != parent {
				continue
			}
			x := float64(350 + options.H(70) + depth*24)
			top, bottom := 0.0, 0.0
			for _, a := range d.notes {
				if a.target == i {
					h := float64(len(svg.TextLines(a.text))*20 + 28)
					if a.side == "top" {
						top += h + 16
					}
					if a.side == "bottom" {
						bottom += h + 16
					}
				}
			}
			y += top
			start := y
			lines := len(svg.TextLines(n.label))
			h := float64(max(60, lines*20+32))
			if d.hideEmptyDescription && !n.compound {
				// Оставляем место под подпись и раздельные точки входа стрелок.
				h = float64(max(lines*20+20, min(60, 20+(degree[i]-1)*10)))
			}
			if n.initial || n.terminal {
				h = 32
			}
			l.nodes[i] = box{x, y, 330, h}
			y += h + float64(options.V(24))
			for _, side := range []string{"left", "right"} {
				total := 0.0
				for _, a := range d.notes {
					if a.target == i && a.side == side {
						total += float64(len(svg.TextLines(a.text))*20 + 44)
					}
				}
				if start+total+24 > y {
					y = start + total + 24
				}
			}
			if n.compound {
				place(i, depth+1)
				right := x + 354
				for j, child := range d.nodes {
					if child.parent == i {
						b := l.nodes[j]
						if b.x+b.w+16 > right {
							right = b.x + b.w + 16
						}
					}
				}
				l.nodes[i] = box{x - 16, start, right - (x - 16), y - start}
				y += float64(options.V(24))
			}
			// Входящие маршруты занимают отдельный пояс под заметками;
			// исходящие подписи начинаются после него, поэтому полосы не сливаются.
			y += bottom + float64(degree[i]*10+24)
			// Разные исходящие стрелки не делят строку подписи.
			for j, e := range d.edges {
				if e.from == i {
					l.departures[j] = y + 12
					y += float64(max(2, len(svg.TextLines(e.label)))*20 + options.V(24))
				}
			}
			y += float64(options.V(40))
		}
	}
	place(-1, 0)
	offsets := map[string]float64{}
	for j, a := range d.notes {
		b := l.nodes[a.target]
		h := float64(len(svg.TextLines(a.text))*20 + 28)
		key := d.nodes[a.target].id + "/" + a.side
		off := offsets[key]
		r := box{b.x - 350 - float64(options.H(40)), b.y + off, 350, h}
		switch a.side {
		case "right":
			r.x = b.x + b.w + float64(options.H(70)) + float64(degree[a.target]*8)
		case "top":
			r.x = b.x
			r.y = b.y - h - 16 - off
		case "bottom":
			r.x = b.x
			r.y = b.y + b.h + 16 + off
		}
		l.notes[j] = r
		offsets[key] += h + 16
		if r.y+r.h+40 > y {
			y = r.y + r.h + 40
		}
	}
	l.labelX = float64(options.H(1500))
	for i, b := range l.nodes {
		l.labelX = max(l.labelX, b.x+b.w+float64(degree[i]*8)+100)
	}
	for _, b := range l.notes {
		l.labelX = max(l.labelX, b.x+b.w+70)
	}
	l.width = int(l.labelX) + options.H(550) + len(d.edges)*12
	l.height = int(y + 40)
	return l
}
