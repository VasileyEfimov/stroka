package component

import "sort"

type port struct{ x, y int }
type portRef struct{ edge, end, other int }
type portSide struct {
	node  int
	right bool
}

func actorHand(b box, p port) [2]int {
	x := b.x + b.w/2
	if p.x > x {
		return [2]int{x + 24, b.y + 44}
	}
	return [2]int{x - 24, b.y + 44}
}

// Порты одной стороны упорядочены по соседним узлам. Связи не используют
// общий горизонтальный участок у компонента, включая входящие и исходящие.
func connectionPorts(g *diagram, boxes []box, roots, slots []int) [][2]port {
	result := make([][2]port, len(g.links))
	groups := map[portSide][]portRef{}
	for i, e := range g.links {
		ar, zr := roots[e.from], roots[e.to]
		sides := [2]bool{true, true}
		if ar != zr && g.options.Direction != "down" {
			sides = [2]bool{ar < zr, ar > zr}
		}
		for end, id := range []int{e.from, e.to} {
			other := e.to
			if end == 1 {
				other = e.from
			}
			key := portSide{id, sides[end]}
			groups[key] = append(groups[key], portRef{i, end, other})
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
		b := boxes[key.node]
		center := b.y + b.h/2
		span := 0
		for _, ref := range refs {
			span += slots[ref.edge]
		}
		cursor := center - span/2
		fixed := g.nodes[key.node].container || g.nodes[key.node].kind == "actor"
		if g.nodes[key.node].container {
			span = b.header - 24
			center = b.y + b.header/2
		} else if g.nodes[key.node].kind == "actor" {
			span, center = 24, b.y+44
			b.x, b.w = b.x+b.w/2-42, 84
		}
		span = min(span, (len(refs)-1)*14)
		for slot, ref := range refs {
			y := cursor + slots[ref.edge]/2
			cursor += slots[ref.edge]
			if fixed {
				y = center
				if len(refs) > 1 {
					y += slot*span/(len(refs)-1) - span/2
				}
			}
			x := b.x
			if key.right {
				x += b.w
			}
			result[ref.edge][ref.end] = port{x, y}
		}
	}
	return result
}
