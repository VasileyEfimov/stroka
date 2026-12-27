package state

import "sort"

type port struct {
	x, y, rail float64
	lane       int
}
type endpoint struct{ edge, end, other int }

// Входы и выходы одной стороны распределяются совместно: обратный переход
// не сливается с исходящей стрелкой до выхода на внешнюю полосу.
func connectionPorts(d diagram, l layout) [][2]port {
	groups := make([][]endpoint, len(d.nodes))
	result := make([][2]port, len(d.edges))
	for i, e := range d.edges {
		groups[e.from] = append(groups[e.from], endpoint{i, 0, e.to})
		groups[e.to] = append(groups[e.to], endpoint{i, 1, e.from})
	}
	for id, refs := range groups {
		sort.SliceStable(refs, func(i, j int) bool { return l.nodes[refs[i].other].y < l.nodes[refs[j].other].y })
		b := l.nodes[id]
		width := b.w
		if d.nodes[id].initial || d.nodes[id].terminal {
			width = 32
			if d.nodes[id].initial {
				width = 27
			}
		}
		span := min(b.h-20, float64(len(refs)-1)*12)
		for slot, ref := range refs {
			offset := 0.0
			if len(refs) > 1 {
				offset = (float64(slot)/float64(len(refs)-1) - .5) * span
			}
			x, y := b.x+width, b.y+b.h/2+offset
			result[ref.edge][ref.end] = port{x, y, x + 30 + float64(slot*8), slot}
		}
	}
	return result
}
