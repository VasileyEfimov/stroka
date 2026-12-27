package usecase

import (
	"stroka/internal/infrastructure/plantuml/routing"
	"stroka/internal/infrastructure/plantuml/svg"
)

type route struct {
	points         [][2]float64
	labelX, labelY float64
	link           link
}

// routeConnections оставляет стрелки вне промежуточных эллипсов. Для LR отдельные
// полосы отведены акторским связям, внутренним отношениям и обобщению актеров.
func routeConnections(g *diagram, boxes map[string]nodeBox, groups []groupBox, width, height int) ([]route, int, int) {
	actorPairs := 0
	actorDegree := map[string]int{}
	for _, e := range g.links {
		a, b := boxes[e.from], boxes[e.to]
		if a.rx == 24 && b.rx == 24 {
			actorPairs++
		} else if a.rx == 24 {
			actorDegree[e.from]++
		} else if b.rx == 24 {
			actorDegree[e.to]++
		}
	}
	// Каждому актеру выделена колонка подписей; соседние колонки не маскируют
	// друг друга. Размер коридора зависит от числа маршрутов, без циклических полос.
	actorColumn := map[string]int{}
	corridor := 0
	for _, n := range g.nodes {
		if n.kind == "actor" {
			actorColumn[n.id] = corridor
			corridor += max(220, actorDegree[n.id]*18+180)
		}
	}
	corridor = max(400, corridor+120)

	if g.leftRight {
		for _, n := range g.nodes {
			if n.kind == "usecase" {
				b := boxes[n.id]
				b.x += float64(corridor)
				boxes[n.id] = b
			}
		}
		for i := range groups {
			groups[i].x += corridor
		}
		width += corridor
		leftMargin := false
		for _, e := range g.links {
			if boxes[e.from].rx == 24 && boxes[e.to].rx == 24 {
				leftMargin = true
			}
		}
		if leftMargin {
			margin := max(400, actorPairs*18+240)
			for id, b := range boxes {
				b.x += float64(margin)
				boxes[id] = b
			}
			for i := range groups {
				groups[i].x += margin
			}
			width += margin
		}
	}
	ports := connectionPorts(g, boxes)
	actorLanes := map[string]*routing.Lanes{}
	leftLane := 0
	var result []route
	for i, e := range g.links {
		a, z := boxes[e.from], boxes[e.to]
		r := route{link: e}
		switch {
		case g.leftRight && a.rx == 24 && z.rx == 24:
			p, q := ports[i][0], ports[i][1]
			rail := 80 + float64(leftLane)*18
			leftLane++
			r.points = [][2]float64{p.point, p.lead, {rail, p.lead[1]}, {rail, q.lead[1]}, q.lead, q.point}
			r.labelX, r.labelY = rail, (p.lead[1]+q.lead[1])/2
		case g.leftRight && a.x == z.x:
			p, q := ports[i][0], ports[i][1]
			rail := a.x + a.rx + 60 + float64(i)*18
			r.points = [][2]float64{p.point, {rail, p.point[1]}, {rail, q.point[1]}, q.point}
			r.labelX, r.labelY = rail+180, (p.point[1]+q.point[1])/2
			width = max(width, int(r.labelX)+180)
		case g.leftRight && ((a.rx == 24) != (z.rx == 24)):
			actor := a
			if a.rx != 24 {
				actor = z
			}
			actorID := e.from
			if a.rx != 24 {
				actorID = e.to
			}
			p, q := ports[i][0], ports[i][1]
			if actorLanes[actorID] == nil {
				actorLanes[actorID] = &routing.Lanes{}
			}
			lane := actorLanes[actorID].Claim(p.lead[1], q.lead[1])
			rail := actor.x + 180 + float64(actorColumn[actorID]+lane*18)
			r.points = [][2]float64{p.point, p.lead, {rail, p.lead[1]}, {rail, q.lead[1]}, q.lead, q.point}
			ucY := q.point[1]
			if a.rx != 24 {
				ucY = p.point[1]
			}
			r.labelX, r.labelY = rail, ucY

		default:
			if e.from == e.to {
				r.points = [][2]float64{{a.x + a.rx, a.y}, {a.x + a.rx + 50, a.y}, {a.x + a.rx + 50, a.y + 40}, {a.x + a.rx, a.y + 40}}
				r.labelX, r.labelY = a.x+a.rx+160, a.y+20
				width = max(width, int(r.labelX)+180)
			} else {
				x1, y1 := anchor(a, z)
				x2, y2 := anchor(z, a)
				r.points = [][2]float64{{x1, y1}, {x2, y2}}
				r.labelX, r.labelY = (x1+x2)/2, (y1+y2)/2-12
			}
		}
		if e.label != "" {
			height = max(height, int(r.labelY)+len(svg.TextLines(e.label))*10+40)
		}
		result = append(result, r)
	}
	return result, width, height
}
