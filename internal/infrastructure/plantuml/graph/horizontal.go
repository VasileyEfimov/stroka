package graph

import (
	"math"
	"sort"
	"stroka/internal/infrastructure/plantuml/source"
	"stroka/internal/infrastructure/plantuml/svg"
)

// Горизонтальное направление меняет центры узлов, но не вращает подписи,
// таблицы полей или маркеры. Дорожки обратных связей размещаются снизу.
func arrangeHorizontal(d Diagram, boxes []box, columns [][]int) (layout, error) {
	options := d.Options
	heights, widths := make([]int, len(columns)), make([]int, len(columns))
	bodyHeight, maxLabelWidth := 0, 0
	for _, e := range d.Edges {
		w, _ := svg.LabelSize(e.Label)
		maxLabelWidth = max(maxLabelWidth, int(w))
	}
	gap := max(maxLabelWidth+48, len(d.Edges)*24+64, options.H(240))
	for col, nodes := range columns {
		for j, i := range nodes {
			if d.Nodes[i].Shape == Fork {
				boxes[i].w, boxes[i].h = 14, 220
			}
			widths[col] = max(widths[col], boxes[i].w)
			heights[col] += boxes[i].h
			if j > 0 {
				heights[col] += options.V(100)
			}
		}
		bodyHeight = max(bodyHeight, heights[col])
	}
	top := 40
	if d.Title != "" {
		top += len(svg.TitleLines(d.Title))*20 + 32
	}
	x := 40
	for col, nodes := range columns {
		y := top + (bodyHeight-heights[col])/2
		for _, i := range nodes {
			boxes[i].x = x + (widths[col]-boxes[i].w)/2
			boxes[i].y = y
			y += boxes[i].h + options.V(100)
		}
		x += widths[col] + gap
	}
	width, height := max(80, x-gap+40), top+bodyHeight+40
	if err := svg.CheckSize(width, height); err != nil {
		return layout{}, err
	}
	return layout{width: width, height: height, boxes: boxes, railStart: height, railStep: captionStep(d)}, nil
}

// Отдельные порты по Y исключают общий ствол соседних горизонтальных стрелок.
// Для ромба/круга точка вычисляется на контуре, а не на ограничивающей рамке.
func horizontalPorts(d Diagram, l layout) ([][2]port, error) {
	groups := map[portKey][]endpoint{}
	result := make([][2]port, len(d.Edges))
	for i, e := range d.Edges {
		sides := [2]string{"bottom", "bottom"}
		if l.boxes[e.To].rank == l.boxes[e.From].rank+1 {
			sides = [2]string{"right", "left"}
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
	type span struct{ low, high, edge int }
	occupied := map[int][]span{}
	for _, key := range keys {
		refs := groups[key]
		sort.SliceStable(refs, func(i, j int) bool {
			a, b := l.boxes[refs[i].other], l.boxes[refs[j].other]
			if key.side == "bottom" {
				return a.x < b.x
			}
			return a.y < b.y
		})
		b := l.boxes[key.node]
		cx, cy := float64(b.x+b.w/2), float64(b.y+b.h/2)
		for slot, ref := range refs {
			extent := float64(b.h) * .6
			if key.side == "bottom" {
				extent = float64(b.w) * .6
			}
			extent = math.Min(extent, float64(len(refs)-1)*16)
			offset := 0.0
			if len(refs) > 1 {
				offset = (float64(slot)/float64(len(refs)-1) - .5) * extent
			}
			x, y := cx+offset, float64(b.y+b.h)
			if key.side != "bottom" {
				y = cy + offset
				x = float64(b.x + b.w)
				if key.side == "left" {
					x = float64(b.x)
				}
				if d.Nodes[key.node].Shape == Box {
					edge := d.Edges[ref.edge]
					a, z := l.boxes[edge.From], l.boxes[edge.To]
					low, high := min(a.x, z.x), max(a.x+a.w, z.x+z.w)
					initial, chosen := int(y), -1
					for distance := 0; distance < b.h && chosen < 0; distance++ {
						for _, candidate := range []int{initial - distance, initial + distance} {
							if candidate < b.y+8 || candidate > b.y+b.h-8 {
								continue
							}
							free := true
							for _, s := range occupied[candidate] {
								if s.edge != ref.edge && low < s.high && high > s.low {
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
						return nil, source.Error(edge.Line, "недостаточно горизонтальных портов; разделите диаграмму")
					}
					y = float64(chosen)
					offset = y - cy
					occupied[chosen] = append(occupied[chosen], span{low, high, ref.edge})
				}
			}
			shape := d.Nodes[key.node].Shape
			if shape == Decision {
				if key.side == "bottom" {
					y = cy + float64(b.h)/2*(1-math.Abs(offset)/(float64(b.w)/2))
				} else {
					delta := float64(b.w) / 2 * (1 - math.Abs(offset)/(float64(b.h)/2))
					if key.side == "left" {
						delta = -delta
					}
					x = cx + delta
				}
			}
			if shape == Start || shape == End {
				radius := 16.0
				if shape == End {
					radius = 17
				}
				delta := math.Sqrt(math.Max(0, radius*radius-offset*offset))
				if key.side == "bottom" {
					y = cy + delta
				} else {
					if key.side == "left" {
						delta = -delta
					}
					x = cx + delta
				}
			}
			result[ref.edge][ref.end] = port{int(math.Round(x)), int(math.Round(y))}
		}
	}
	return result, nil
}
