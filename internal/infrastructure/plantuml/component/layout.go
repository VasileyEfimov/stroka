package component

import (
	"stroka/internal/infrastructure/plantuml/routing"
	"stroka/internal/infrastructure/plantuml/source"
	"stroka/internal/infrastructure/plantuml/svg"
)

type box struct{ x, y, w, h, header int }
type route struct {
	points         [][2]int
	labelX, labelY int
	link           connection
}

type layout struct {
	width, height int
	boxes, notes  []box
	routes        []route
}

// Заметки измеряются относительно узла. В габариты поддерева они входят,
// но контур узла и точки присоединения стрелок не меняют.
type margins struct{ left, top, right, bottom int }

func measureNotes(g *diagram, index int, b box, portHeight int, notes []box) margins {
	var m margins
	var top, left, right int
	// Боковые заметки заканчиваются выше первого порта. У группы порты
	// сосредоточены в заголовке, а под ним могут начинаться дочерние узлы.
	limit := max(0, (b.h-portHeight)/2-8)
	if g.nodes[index].container || g.nodes[index].kind == "actor" {
		limit = 0
	}
	for i, a := range g.notes {
		if a.target != index {
			continue
		}
		w, h := svg.LabelSize(a.text)
		r := box{w: max(80, int(w)+28), h: max(20, int(h)) + 24}
		r.x = (b.w - r.w) / 2
		switch a.side {
		case "top":
			top += r.h + 16
			r.y = -top
		case "bottom":
			r.y = b.h + m.bottom + 16
			m.bottom += r.h + 16
		case "left":
			r.x, r.y = -r.w-24, limit-left-r.h
			m.left = max(m.left, -r.x)
			left += r.h + 16
		case "right":
			r.x, r.y = b.w+24, limit-right-r.h
			m.right = max(m.right, r.w+24)
			right += r.h + 16
		}
		m.top = max(m.top, -r.y)
		notes[i] = r
	}
	return m
}

func arrange(g *diagram) (layout, error) {
	options := g.options.Normalized()
	inner := g.style.padding
	margin := max(1, g.style.margin)
	inset := options.H(24 + inner)
	gap := options.V(g.style.nodeSep)
	rank := g.style.rankSep
	boxes := make([]box, len(g.nodes))
	notes := make([]box, len(g.notes))
	padding := make([]margins, len(g.nodes))
	outer := make([]box, len(g.nodes))
	// Густой пучок стрелок не должен исчезать под многострочной подписью
	// соседней связи. Учитываем высоту подписи и при измерении, и в портах.
	slots := make([]int, len(g.links))
	portHeight := make([]int, len(g.nodes))
	maxLabelHeight := 0
	for i, link := range g.links {
		_, h := svg.LabelSize(link.label)
		slots[i] = max(14, int(h)+12)
		portHeight[link.from] += slots[i]
		portHeight[link.to] += slots[i]
		if h > 0 {
			maxLabelHeight = max(maxLabelHeight, int(h)+20)
		}
	}
	// Измеряем дерево снизу вверх. Дети стоят одним столбцом, поэтому области
	// соседей не пересекаются; отступы отделяют заголовки от дочерних компонентов.
	var measure func(int)
	measure = func(index int) {
		n := g.nodes[index]
		head := len(svg.TextLines(n.heading()))*20 + 32
		b := box{w: 328 + 2*inner, h: max(68+2*inner, head-16+2*inner, portHeight[index]+24), header: head}
		if n.kind == "interface" {
			b.h = max(b.h, 80+len(svg.TextLines(n.heading()))*20)
		}
		if n.kind == "actor" {
			b.h = head + 76
		}
		if n.kind == "cloud" {
			// Верхняя и нижняя дуги занимают по 36 единиц. Текст и точки
			// подключения связей должны оставаться на прямом участке.
			b.h = max(b.h, max(head-32, portHeight[index])+80)
		}
		if n.container {
			b.h = head + max(8, 2*inner)
			for i, child := range n.children {
				measure(child)
				b.w = max(b.w, outer[child].w+2*inset)
				b.h += outer[child].h
				if i > 0 {
					b.h += gap
				}
			}
			b.h = max(b.h, 120)
		}
		boxes[index] = b
		m := measureNotes(g, index, b, portHeight[index], notes)
		padding[index] = m
		outer[index] = box{w: m.left + b.w + m.right, h: m.top + b.h + m.bottom}
	}
	for _, root := range g.roots {
		measure(root)
	}
	titleHeight := 0
	if g.title != "" {
		titleHeight = len(svg.TitleLines(g.title))*20 + 24
	}
	rootY := titleHeight + max(margin+28, maxLabelHeight/2+24)
	x, bodyBottom := margin+8, rootY
	rootCursorY := rootY
	rootIndex := make([]int, len(g.nodes))
	var place func(int, int, int, int)
	place = func(index, root, x, y int) {
		rootIndex[index] = root
		outer[index].x, outer[index].y = x, y
		x += padding[index].left
		y += padding[index].top
		boxes[index].x = x
		boxes[index].y = y
		cursor := y + boxes[index].header
		for _, child := range g.nodes[index].children {
			place(child, root, x+inset, cursor)
			cursor += outer[child].h + gap
		}
	}
	for order, root := range g.roots {
		y := rootY
		if options.Direction == "down" {
			y = rootCursorY
		}
		place(root, order, x, y)
		bodyBottom = max(bodyBottom, y+outer[root].h)
		if options.Direction == "down" {
			rootCursorY += outer[root].h + options.V(rank) + maxLabelHeight
		} else {
			x += outer[root].w + options.H(max(300+rank, len(g.links)*18+240+rank))
		}
	}
	for i, a := range g.notes {
		notes[i].x += boxes[a.target].x
		notes[i].y += boxes[a.target].y
	}
	height := bodyBottom + 80

	ancestor := func(from, to int) int {
		seen := map[int]bool{}
		for at := from; at >= 0; at = g.nodes[at].parent {
			seen[at] = true
		}
		for at := to; at >= 0; at = g.nodes[at].parent {
			if seen[at] {
				return at
			}
		}
		return -1
	}
	ports := connectionPorts(g, boxes, rootIndex, slots)
	// Резервируем место для подписей перед первой вертикальной полосой.
	// После скрытия заметок прежний свободный промежуток может исчезнуть.
	type lane struct{ group, offset int }
	corridor := make([]lane, len(g.links))
	internal := map[int]*routing.Lanes{}
	rightEdge := make(map[int]int)
	for _, root := range g.roots {
		rightEdge[-1] = max(rightEdge[-1], outer[root].x+outer[root].w)
	}
	for i, link := range g.links {
		// В вертикальной раскладке все корни делят один коридор справа.
		common := -1
		if options.Direction != "down" {
			if rootIndex[link.from] != rootIndex[link.to] {
				continue
			}
			common = ancestor(link.from, link.to)
			rightEdge[common] = max(rightEdge[common], outer[common].x+outer[common].w)
		}
		if internal[common] == nil {
			internal[common] = &routing.Lanes{}
		}
		p, q := ports[i][0], ports[i][1]
		offset := internal[common].Claim(float64(p.y), float64(q.y)) * 16
		corridor[i] = lane{common, offset}
		if link.label != "" {
			// Центр подписи сдвигается на половину смещения полосы.
			w, _ := svg.LabelSize(link.label)
			rightEdge[common] = max(rightEdge[common], p.x+int(w)+offset)
		}
	}
	between := map[int]*routing.Lanes{}
	var routes []route
	// Внутренние связи идут по правой стороне общего предка, межкорневые —
	// через свободный промежуток. Пропуск корней использует полосу под всем деревом,
	// чтобы не проводить стрелку через компоненты промежуточного корня.
	for i, link := range g.links {
		p, q := ports[i][0], ports[i][1]
		ay, zy := p.y, q.y
		r := route{link: link}
		ar, zr := rootIndex[link.from], rootIndex[link.to]
		if ar == zr || options.Direction == "down" {
			rail := rightEdge[corridor[i].group] + 24 + corridor[i].offset
			r.points = [][2]int{{p.x, ay}, {rail, ay}, {rail, zy}, {q.x, zy}}
			r.labelX, r.labelY = (p.x+rail)/2, ay
		} else if abs(ar-zr) == 1 {
			left, right := ar, zr
			if left > right {
				left, right = right, left
			}
			lb, rb := outer[g.roots[left]], outer[g.roots[right]]
			if between[left] == nil {
				between[left] = &routing.Lanes{}
			}
			lane := between[left].Claim(float64(ay), float64(zy))
			rail := (lb.x+lb.w+rb.x)/2 + (lane-len(g.links)/2)*16
			sx, tx := p.x, q.x
			r.points = [][2]int{{sx, ay}, {rail, ay}, {rail, zy}, {tx, zy}}
			r.labelX = rail
			r.labelY = (ay + zy) / 2
			if ay == zy {
				r.labelY = ay - maxLabelHeight/2 - 12
			}
		} else {
			aroot, zroot := outer[g.roots[ar]], outer[g.roots[zr]]
			srail, trail := aroot.x+aroot.w+32+i*8, zroot.x-32-i*8
			if ar > zr {
				srail, trail = aroot.x-32-i*8, zroot.x+zroot.w+32+i*8
			}
			lane := height + max(40, len(svg.TextLines(link.label))*20+24)
			height = lane + 40
			r.points = [][2]int{{p.x, ay}, {srail, ay}, {srail, lane}, {trail, lane}, {trail, zy}, {q.x, zy}}
			r.labelX = (srail + trail) / 2
			r.labelY = lane - 20
		}
		// Веер связей актера сходится у руки, даже когда порты разнесены.
		if g.nodes[link.from].kind == "actor" {
			r.points = append([][2]int{actorHand(boxes[link.from], p)}, r.points...)
		}
		if g.nodes[link.to].kind == "actor" {
			r.points = append(r.points, actorHand(boxes[link.to], q))
		}
		routes = append(routes, r)
	}
	// Поля определяются фактическими фигурами, маршрутами и подписями.
	var placement svg.LabelPlacement
	width := 80
	height = 80
	for i, box := range boxes {
		h := box.h
		if g.nodes[i].container {
			h = box.header
		}
		placement.Avoid(float64(box.x), float64(box.y), float64(box.w), float64(h))
		width = max(width, box.x+box.w+margin)
		height = max(height, box.y+box.h+margin)
	}
	for _, box := range notes {
		placement.Avoid(float64(box.x), float64(box.y), float64(box.w), float64(box.h))
		width = max(width, box.x+box.w+margin)
		height = max(height, box.y+box.h+margin)
	}
	for i := range routes {
		r := &routes[i]
		points := make([][2]float64, len(r.points))
		for j, p := range r.points {
			points[j] = [2]float64{float64(p[0]), float64(p[1])}
			width = max(width, p[0]+margin)
			height = max(height, p[1]+margin)
		}
		x, y := placement.Place(points, r.link.label, float64(r.labelX), float64(r.labelY))
		r.labelX, r.labelY = int(x), int(y)
		w, h := svg.LabelSize(r.link.label)
		width = max(width, int(x+w/2)+margin)
		height = max(height, int(y+h/2)+margin)
	}
	width = max(width, svg.TitleWidth(g.title)+48)
	if err := svg.CheckSize(width, height); err != nil {
		return layout{}, source.Error(1, err.Error())
	}
	return layout{width: width, height: height, boxes: boxes, notes: notes, routes: routes}, nil
}
func abs(n int) int {
	if n < 0 {
		return -n
	}
	return n
}
