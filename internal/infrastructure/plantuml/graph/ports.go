package graph

import (
	"math"
	"sort"
	"stroka/internal/infrastructure/plantuml/source"
)

type port struct{ x, y int }
type portKey struct {
	node int
	side string
}
type endpoint struct{ edge, end, other int }

// Раздельные порты исключают общий ствол у ветвления и слияния. Точки
// ромбов и кругов лежат на контуре фигуры, а не на ее ограничивающем прямоугольнике.
func connectionPorts(d Diagram, l layout) ([][2]port, error) {
	if d.Options.Direction == "right" {
		return horizontalPorts(d, l)
	}
	result := make([][2]port, len(d.Edges))
	groups := map[portKey][]endpoint{}
	for i, e := range d.Edges {
		sides := [2]string{"right", "right"}
		if l.boxes[e.To].rank == l.boxes[e.From].rank+1 {
			sides = [2]string{"bottom", "top"}
		}
		for end, id := range []int{e.From, e.To} {
			other := e.To
			if end == 1 {
				other = e.From
			}
			key := portKey{id, sides[end]}
			groups[key] = append(groups[key], endpoint{i, end, other})
		}
	}
	keys := make([]portKey, 0, len(groups))
	for key := range groups {
		keys = append(keys, key)
	}
	sort.Slice(keys, func(i, j int) bool {
		if keys[i].node != keys[j].node {
			return keys[i].node < keys[j].node
		}
		return keys[i].side < keys[j].side
	})
	type occupied struct{ low, high, edge int }
	vertical := map[int][]occupied{}
	for _, key := range keys {
		refs := groups[key]
		sort.SliceStable(refs, func(i, j int) bool {
			a, b := l.boxes[refs[i].other], l.boxes[refs[j].other]
			if key.side == "right" {
				return a.y < b.y
			}
			return a.x < b.x
		})
		b := l.boxes[key.node]
		cx, cy := float64(b.x+b.w/2), float64(b.y+b.h/2)
		for slot, ref := range refs {
			offset := 0.0
			limit := float64(b.w) * .6
			if key.side == "right" {
				limit = float64(b.h) * .6
			}
			limit = math.Min(limit, float64(len(refs)-1)*16)
			if len(refs) > 1 {
				offset = (float64(slot)/float64(len(refs)-1) - .5) * limit
			}
			x, y := cx+offset, float64(b.y)
			if key.side == "bottom" {
				y = float64(b.y + b.h)
			}
			if key.side == "right" {
				x, y = float64(b.x+b.w), cy+offset
			}
			shape := d.Nodes[key.node].Shape
			if shape == Decision {
				if key.side == "right" {
					x = cx + float64(b.w)/2*(1-math.Abs(offset)/(float64(b.h)/2))
				} else {
					dy := float64(b.h) / 2 * (1 - math.Abs(offset)/(float64(b.w)/2))
					if key.side == "top" {
						dy = -dy
					}
					y = cy + dy
				}
			}
			if shape == Start || shape == End {
				radius := 16.0
				if shape == End {
					radius = 17
				}
				extent := math.Sqrt(math.Max(0, radius*radius-offset*offset))
				if key.side == "right" {
					x = cx + extent
				} else {
					if key.side == "top" {
						extent = -extent
					}
					y = cy + extent
				}
			}

			if shape == Box && key.side != "right" {
				edge := d.Edges[ref.edge]
				a, z := l.boxes[edge.From], l.boxes[edge.To]
				low, high := min(a.y, z.y), max(a.y+a.h, z.y+z.h)
				initial := int(math.Round(x))
				chosen := -1
				// Порты разных узлов могут совпасть по X и слить вертикальные участки.
				// Выбираем ближайший свободный X в пределах контура; порядок стабилен.
				for distance := 0; distance < b.w && chosen < 0; distance++ {
					for _, candidate := range []int{initial - distance, initial + distance} {
						if candidate < b.x+8 || candidate > b.x+b.w-8 {
							continue
						}
						free := true
						for _, span := range vertical[candidate] {
							if span.edge != ref.edge && low < span.high && high > span.low {
								free = false
								break
							}
						}
						if free {
							chosen = candidate
							break
						}
					}
				}
				if chosen < 0 {
					return nil, source.Error(edge.Line, "недостаточно свободных портов; разделите диаграмму")
				}
				x = float64(chosen)
				vertical[chosen] = append(vertical[chosen], occupied{low, high, ref.edge})
			}
			result[ref.edge][ref.end] = port{int(math.Round(x)), int(math.Round(y))}
		}
	}
	return result, nil
}
