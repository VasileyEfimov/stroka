package usecase

import (
	"math"

	"stroka/internal/infrastructure/plantuml/source"
	"stroka/internal/infrastructure/plantuml/svg"
)

type nodeBox struct{ x, y, rx, ry float64 }
type groupBox struct{ x, y, w, h int }

type layout struct {
	width, height int
	boxes         map[string]nodeBox
	groups        []groupBox
	routes        []route
}

func arrange(g *diagram) (layout, error) {
	options := g.options.Normalized()
	caseX := 160 + max(280, options.H(440))
	var actors, cases []int
	for i, n := range g.nodes {
		if n.kind == "actor" {
			actors = append(actors, i)
		}
	}
	// Соседние варианты одной границы размещаются вместе, внутри группы сохраняется
	// порядок исходника. Это простая стабильная раскладка без внешнего Graphviz.
	for group := -1; group < len(g.groups); group++ {
		for i, n := range g.nodes {
			if n.kind == "usecase" && n.group == group {
				cases = append(cases, i)
			}
		}
	}
	boxes := map[string]nodeBox{}
	groups := make([]groupBox, len(g.groups))
	titleHeight := 0
	if g.title != "" {
		titleHeight = len(svg.TitleLines(g.title))*20 + 20
	}
	groupHeader := 0
	for _, group := range g.groups {
		if group.label != "" {
			groupHeader = max(groupHeader, len(svg.TextLines(group.label))*20)
		}
	}
	maxRadius := 64
	for _, index := range cases {
		maxRadius = max(maxRadius, max(160, len(svg.TextLines(g.nodes[index].label))*40+40)/2-16)
	}
	caseY := 184 + options.V(96) + titleHeight + groupHeader + maxRadius
	cursor := 100 + titleHeight
	for group := -1; group < len(g.groups); group++ {
		start := cursor
		if g.leftRight && group >= 0 && g.groups[group].label != "" {
			cursor += len(svg.TextLines(g.groups[group].label)) * 20
		}
		for _, i := range cases {
			n := g.nodes[i]
			if n.group != group {
				continue
			}
			size := max(160, len(svg.TextLines(n.label))*40+40)
			if g.leftRight {
				boxes[n.id] = nodeBox{float64(caseX), float64(cursor + size/2), 180, float64(size/2 - 16)}
			} else {
				boxes[n.id] = nodeBox{float64(cursor + 200), float64(caseY), 180, float64(size/2 - 16)}
			}
			if g.leftRight {
				cursor += size + options.V(24)
			} else {
				cursor += max(380, options.H(420))
			}
		}
		if group >= 0 {
			// Пустая граница также видима и занимает одну ячейку.
			if cursor == start {
				if g.leftRight {
					cursor += 144
				} else {
					cursor += max(380, options.H(420))
				}
			}
			if g.leftRight {
				groups[group] = groupBox{caseX - 220, start - 30, 440, cursor - start + 24}
			} else {
				groups[group] = groupBox{start - 12, caseY - maxRadius - 40, cursor - start + 24, 240 + groupHeader}
			}
		}
		if group >= 0 {
			cursor += options.V(60)
		}
	}
	width, height := caseX+260, max(cursor+60, len(actors)*options.V(180)+100+titleHeight)
	if !g.leftRight {
		width = max(cursor+60, len(actors)*max(100, options.H(280))+100)
		height = caseY + 260
		for _, n := range g.nodes {
			if n.kind == "usecase" {
				box := boxes[n.id]
				height = max(height, int(box.y+box.ry)+80)
				if n.group >= 0 {
					groups[n.group].y = min(groups[n.group].y, int(box.y-box.ry)-40)
					groups[n.group].h = max(groups[n.group].h, int(box.y+box.ry)+30-groups[n.group].y)
				}
			}
		}
	}
	nextActorY := 0
	for i, index := range actors {
		if g.leftRight {
			y := max(nextActorY, titleHeight+80+(i+1)*(height-titleHeight-140)/(len(actors)+1))
			boxes[g.nodes[index].id] = nodeBox{160, float64(y), 24, 40}
			// Подпись начинается под фигурой. Оставляем место до верхней
			// точки головы следующего актёра даже при переносе длинного имени.
			nextActorY = y + 104 + 20*len(svg.TextLines(g.nodes[index].label))
		} else {
			boxes[g.nodes[index].id] = nodeBox{float64((i + 1) * width / (len(actors) + 1)), float64(100 + titleHeight), 24, 40}
		}
	}
	// Один актер выравнивается по середине веера связанных вариантов.
	if g.leftRight && len(actors) == 1 {
		id := g.nodes[actors[0]].id
		low, high := math.Inf(1), math.Inf(-1)
		for _, e := range g.links {
			other := ""
			if e.from == id {
				other = e.to
			} else if e.to == id {
				other = e.from
			}
			if b, ok := boxes[other]; ok && b.rx != 24 {
				low = math.Min(low, b.y)
				high = math.Max(high, b.y)
			}
		}
		if !math.IsInf(low, 1) {
			b := boxes[id]
			b.y = (low+high)/2 + 6
			boxes[id] = b
		}
	}

	routes, width, height := routeConnections(g, boxes, groups, width, height)
	var placement svg.LabelPlacement
	width, height = 80, 80
	for _, box := range boxes {
		placement.Avoid(box.x-box.rx, box.y-box.ry, box.rx*2, box.ry*2)
		width = max(width, int(box.x+box.rx)+32)
		height = max(height, int(box.y+max(box.ry, 84))+32)
	}
	for _, index := range actors {
		n := g.nodes[index]
		box := boxes[n.id]
		w, h := svg.LabelSize(n.label)
		placement.Avoid(box.x-w/2, box.y+50, w, h)
		height = max(height, int(box.y+50+h)+32)
	}
	for _, box := range groups {
		width = max(width, box.x+box.w+32)
		height = max(height, box.y+box.h+32)
	}
	for i := range routes {
		r := &routes[i]
		r.labelX, r.labelY = placement.Place(r.points, r.link.label, r.labelX, r.labelY)
		for _, p := range r.points {
			width = max(width, int(p[0])+32)
			height = max(height, int(p[1])+32)
		}
		w, h := svg.LabelSize(r.link.label)
		width = max(width, int(r.labelX+w/2)+32)
		height = max(height, int(r.labelY+h/2)+32)
	}
	width = max(width, svg.TitleWidth(g.title)+48)
	if err := svg.CheckSize(width, height); err != nil {
		return layout{}, source.Error(1, err.Error())
	}
	return layout{width: width, height: height, boxes: boxes, groups: groups, routes: routes}, nil
}
func anchor(a, b nodeBox) (float64, float64) {
	dx, dy := b.x-a.x, b.y-a.y
	t := 1 / math.Sqrt(dx*dx/(a.rx*a.rx)+dy*dy/(a.ry*a.ry))
	return a.x + dx*t, a.y + dy*t
}
