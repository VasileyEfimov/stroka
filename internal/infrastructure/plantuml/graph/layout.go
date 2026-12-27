package graph

import (
	"stroka/internal/infrastructure/plantuml/source"
	"stroka/internal/infrastructure/plantuml/svg"
)

type box struct{ x, y, w, h, rank int }
type layout struct {
	width, height       int
	railStart, railStep int
	boxes               []box
	lanes               []laneBox
}

// arrange назначает слои по зависимостям. Порядок внутри слоя совпадает с исходником;
// изолированные узлы и циклы не теряются. Это стабильная раскладка без Graphviz.
func arrange(d Diagram) (layout, error) {
	d.Options = d.Options.Normalized()
	options := d.Options
	n := len(d.Nodes)
	indegree := make([]int, n)
	ranks := make([]int, n)
	out := make([][]int, n)
	for _, e := range d.Edges {
		if e.From != e.To {
			indegree[e.To]++
			out[e.From] = append(out[e.From], e.To)
		}
	}
	var queue []int
	for i := range d.Nodes {
		if indegree[i] == 0 {
			queue = append(queue, i)
		}
	}
	for cursor := 0; cursor < len(queue); cursor++ {
		from := queue[cursor]
		for _, to := range out[from] {
			ranks[to] = max(ranks[to], ranks[from]+1)
			indegree[to]--
			if indegree[to] == 0 {
				queue = append(queue, to)
			}
		}
	}
	maxRank := 0
	for _, rank := range ranks {
		maxRank = max(maxRank, rank)
	}
	rows := make([][]int, maxRank+1)
	boxes := make([]box, n)
	width := 0
	hasLanes := false
	for i, node := range d.Nodes {
		hasLanes = hasLanes || node.Lane != ""
		w, h := 360, max(80, len(svg.TextLines(node.Label))*20+32)
		for _, line := range node.Body {
			h += len(svg.TextLines(line)) * 20
		}
		for _, row := range node.Rows {
			h += max(1, len(svg.TextLines(row.Text))) * 20
		}
		if len(node.Body)+len(node.Rows) > 0 {
			h += 20
		}
		for _, note := range node.Notes {
			h += note.height()
		}
		switch node.Shape {
		case Decision:
			h = max(140, len(svg.TextLines(node.Label))*40+40)
		case Start, End, Detach:
			w, h = 36, 36
		case Fork:
			w, h = 220, 14
		}
		boxes[i] = box{w: w, h: h, rank: ranks[i]}
		rows[ranks[i]] = append(rows[ranks[i]], i)
	}
	if hasLanes {
		return arrangeLanes(d, boxes, rows)
	}
	if options.Direction == "right" {
		return arrangeHorizontal(d, boxes, rows)
	}
	rowWidths := make([]int, len(rows))
	for r, row := range rows {
		for j, i := range row {
			rowWidths[r] += boxes[i].w
			if j > 0 {
				rowWidths[r] += options.H(160)
			}
		}
		width = max(width, rowWidths[r]+100)
	}
	step := captionStep(d)
	gap := options.V(140)
	perLayer := map[int]int{}
	for _, e := range d.Edges {
		perLayer[ranks[e.From]]++
	}
	for _, count := range perLayer {
		gap = max(gap, count*step+options.V(64))
	}
	for _, e := range d.Edges {
		gap = max(gap, len(svg.TextLines(e.Label))*20+options.V(48))
	}
	y := 40
	if d.Title != "" {
		y += len(svg.TitleLines(d.Title))*20 + 32
	}
	for r, row := range rows {
		x := (width - rowWidths[r]) / 2
		rowHeight := 0
		for _, i := range row {
			boxes[i].x = x
			boxes[i].y = y
			x += boxes[i].w + options.H(160)
			rowHeight = max(rowHeight, boxes[i].h)
		}
		y += rowHeight + gap
	}
	// Правая полоса оставлена для обратных/пропускающих слой связей и их подписей.
	railStart := width + 30
	railStep := 16
	sideCount := 0
	for _, edge := range d.Edges {
		if ranks[edge.To] != ranks[edge.From]+1 {
			sideCount++
			w, _ := svg.LabelSize(edge.Label)
			railStep = max(railStep, int(w)+32)
		}
	}
	if sideCount > 0 {
		width = railStart + sideCount*railStep + 24
	}
	height := y - gap + 32
	if err := svg.CheckSize(width, height); err != nil {
		return layout{}, source.Error(1, err.Error())
	}
	return layout{width: width, height: height, boxes: boxes, railStart: railStart, railStep: railStep}, nil
}

func (n Note) height() int { return len(svg.TextLines(n.Text))*20 + 24 }

// Высота подписи входит в шаг полосы, поэтому подложки соседних связей не накладываются.
func captionStep(d Diagram) int {
	step := d.Options.Normalized().V(24)
	for _, edge := range d.Edges {
		_, height := svg.LabelSize(edge.Label)
		step = max(step, int(height)+16)
	}
	return step
}
