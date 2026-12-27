package usecase

import (
	"math"
	"sort"
)

type connectionPort struct{ point, lead [2]float64 }
type endpoint struct {
	edge, end int
	other     string
}

// Соседние связи получают отдельные порты в порядке положения второго узла.
// У актера короткий веер начинается на руке: расходятся сами линии, а не общий
// горизонтальный ствол. У эллипса точка вычисляется на его реальной границе.
func connectionPorts(g *diagram, boxes map[string]nodeBox) [][2]connectionPort {
	result := make([][2]connectionPort, len(g.links))
	type portKey struct{ id, side string }
	groups := map[portKey][]endpoint{}
	for i, e := range g.links {
		a, b := boxes[e.from], boxes[e.to]
		sides := [2]string{"right", "left"}
		if a.rx == 24 && b.rx == 24 {
			sides = [2]string{"left", "left"}
		} else if a.x == b.x {
			sides = [2]string{"right", "right"}
		} else if a.rx != 24 {
			sides = [2]string{"left", "right"}
		}
		for end, id := range []string{e.from, e.to} {
			other := e.to
			if end == 1 {
				other = e.from
			}
			key := portKey{id, sides[end]}
			groups[key] = append(groups[key], endpoint{i, end, other})
		}
	}
	for key, refs := range groups {
		sort.SliceStable(refs, func(i, j int) bool {
			a, b := boxes[refs[i].other], boxes[refs[j].other]
			if a.y != b.y {
				return a.y < b.y
			}
			return a.x < b.x
		})
		side := 1.0
		if key.side == "left" {
			side = -1
		}
		for slot, ref := range refs {
			e := g.links[ref.edge]
			id := e.from
			if ref.end == 1 {
				id = e.to
			}
			b := boxes[id]
			offset := 0.0
			if len(refs) > 1 {
				offset = (float64(slot)/float64(len(refs)-1) - .5) * 2
			}
			p := connectionPort{}
			if b.rx == 24 {
				p.point = [2]float64{b.x + side*24, b.y - 6}
				p.lead = [2]float64{b.x + side*104, b.y - 6 + offset*math.Min(60, float64(len(refs)-1)*9)}
			} else {
				dy := offset * math.Min(b.ry*.65, float64(len(refs)-1)*9)
				p.point = [2]float64{b.x + side*b.rx*math.Sqrt(1-dy*dy/(b.ry*b.ry)), b.y + dy}
				p.lead = p.point
			}
			result[ref.edge][ref.end] = p
		}
	}
	return result
}
