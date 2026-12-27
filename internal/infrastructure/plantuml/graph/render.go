package graph

import (
	"fmt"
	"strings"
	"stroka/internal/domain"
	"stroka/internal/infrastructure/plantuml/routing"
	"stroka/internal/infrastructure/plantuml/source"
	"stroka/internal/infrastructure/plantuml/svg"
)

// Render принимает уже разрешенные связи из движка, не читает исходник PlantUML.
func Render(d Diagram) (string, error) { return RenderWithOptions(d, d.Options) }
func RenderWithOptions(d Diagram, options domain.DiagramOptions) (string, error) {
	d.Options = options.Normalized()
	// Копируем узлы: скрытие деталей не изменяет план вызывающей стороны.
	d.Nodes = append([]Node(nil), d.Nodes...)
	if d.Options.HideNotes {
		for i := range d.Nodes {
			d.Nodes[i].Notes = nil
		}
	}
	if d.Options.HideDetails {
		for i := range d.Nodes {
			d.Nodes[i].Body = nil
			d.Nodes[i].Rows = nil
		}
	}

	for _, e := range d.Edges {
		if e.From < 0 || e.To < 0 || e.From >= len(d.Nodes) || e.To >= len(d.Nodes) {
			return "", source.Error(e.Line, "связь с неизвестным узлом")
		}
	}
	l, err := arrange(d)
	if err != nil {
		return "", err
	}
	var b strings.Builder
	for _, edge := range d.Edges {
		if edge.StartMarker != NoMarker || edge.EndMarker != NoMarker {
			writeCardinalityMarkers(&b)
			break
		}
	}
	text := func(x, y int, label, anchor string) { svg.WriteText(&b, float64(x), float64(y), label, anchor) }
	var placement svg.LabelPlacement
	usedWidth, usedHeight := 80, 80
	for _, lane := range l.lanes {
		lane.draw(&b, d.Options.Direction == "right")
		usedWidth, usedHeight = l.width, l.height
	}
	for _, r := range l.boxes {
		placement.Avoid(float64(r.x), float64(r.y), float64(r.w), float64(r.h))
		usedWidth = max(usedWidth, r.x+r.w+32)
		usedHeight = max(usedHeight, r.y+r.h+32)
	}
	type caption struct {
		x, y int
		text string
	}
	var captions []caption
	ports, err := connectionPorts(d, l)
	if err != nil {
		return "", err
	}
	horizontal := map[int]*routing.Lanes{}
	var vertical routing.Lanes
	rightStart := l.railStart
	step := captionStep(d)
	// Сначала связи, затем фигуры: концы линий не закрывают подписи внутри узла.
	for i, e := range d.Edges {
		a, z := l.boxes[e.From], l.boxes[e.To]
		p, q := ports[i][0], ports[i][1]
		x1, y1, x2, y2 := p.x, p.y, q.x, q.y
		marker, dash := ` marker-end="url(#open)"`, ""
		switch e.Style {
		case "composition":
			marker = ` marker-start="url(#composition)"`
		case "aggregation":
			marker = ` marker-start="url(#aggregation)"`
		case "association":
			marker = ""
		case "inheritance":
			marker = ` marker-start="url(#inheritance)"`
		case "dashed":
			dash = ` stroke-dasharray="5 4"`
		}
		if e.StartMarker != NoMarker || e.EndMarker != NoMarker {
			marker = markerAttributes(e.StartMarker, e.EndMarker)
		}
		labelX, labelY := (x1+x2)/2, (y1+y2)/2
		var points [][2]float64
		if d.Options.Direction == "right" {
			if z.rank == a.rank+1 {
				if horizontal[a.rank] == nil {
					horizontal[a.rank] = &routing.Lanes{}
				}
				_, height := svg.LabelSize(e.Label)
				lane := horizontal[a.rank].Claim(min(float64(y1), float64(y2), float64(labelY)-height/2), max(float64(y1), float64(y2), float64(labelY)+height/2))
				middle := z.x - 24 - lane*24
				labelX, labelY = middle, (y1+y2)/2
				points = [][2]float64{{float64(x1), float64(y1)}, {float64(middle), float64(y1)}, {float64(middle), float64(y2)}, {float64(x2), float64(y2)}}
				fmt.Fprintf(&b, `<path data-line="%d" d="M%d %dH%dV%dH%d" fill="none"%s%s/>`, e.Line, x1, y1, middle, y2, x2, marker, dash)
			} else {
				lane := vertical.Claim(float64(x1), float64(x2))
				rail := l.railStart + lane*step
				labelX, labelY = (x1+x2)/2, rail
				points = [][2]float64{{float64(x1), float64(y1)}, {float64(x1), float64(rail)}, {float64(x2), float64(rail)}, {float64(x2), float64(y2)}}
				fmt.Fprintf(&b, `<path data-line="%d" d="M%d %dV%dH%dV%d" fill="none"%s%s/>`, e.Line, x1, y1, rail, x2, y2, marker, dash)
			}
		} else if z.rank == a.rank+1 {
			if horizontal[a.rank] == nil {
				horizontal[a.rank] = &routing.Lanes{}
			}
			width, _ := svg.LabelSize(e.Label)
			lane := horizontal[a.rank].Claim(min(float64(x1), float64(x2), float64(labelX)-width/2), max(float64(x1), float64(x2), float64(labelX)+width/2))
			middle := z.y - step/2 - 20 - lane*step
			labelY = middle
			points = [][2]float64{{float64(x1), float64(y1)}, {float64(x1), float64(middle)}, {float64(x2), float64(middle)}, {float64(x2), float64(y2)}}
			fmt.Fprintf(&b, `<path data-line="%d" d="M%d %dV%dH%dV%d" fill="none"%s%s/>`, e.Line, x1, y1, middle, x2, y2, marker, dash)
		} else {
			lane := vertical.Claim(float64(y1), float64(y2))
			rail := rightStart + lane*l.railStep
			fmt.Fprintf(&b, `<path data-line="%d" d="M%d %dH%dV%dH%d" fill="none"%s%s/>`, e.Line, x1, y1, rail, y2, x2, marker, dash)
			labelX, labelY = rail, (y1+y2)/2
			points = [][2]float64{{float64(x1), float64(y1)}, {float64(rail), float64(y1)}, {float64(rail), float64(y2)}, {float64(x2), float64(y2)}}
		}
		for _, p := range points {
			usedWidth = max(usedWidth, int(p[0])+32)
			usedHeight = max(usedHeight, int(p[1])+32)
		}
		if e.Label != "" {
			x, y := placement.Place(points, e.Label, float64(labelX), float64(labelY))
			labelX, labelY = int(x), int(y)
			w, h := svg.LabelSize(e.Label)
			usedWidth = max(usedWidth, int(x+w/2)+32)
			usedHeight = max(usedHeight, int(y+h/2)+32)
			captions = append(captions, caption{labelX, labelY, e.Label})
		}
	}
	// Все подложки выводятся после всех линий: поздняя связь не перечеркивает текст.
	for _, c := range captions {
		svg.WriteLabel(&b, float64(c.x), float64(c.y-(len(svg.TextLines(c.text))-1)*10+5), c.text, "middle")
	}

	for i, n := range d.Nodes {
		r := l.boxes[i]
		cx, cy := r.x+r.w/2, r.y+r.h/2
		fill := n.Fill
		if fill == "" {
			fill = "#e2e8f0"
		}
		fmt.Fprintf(&b, `<g data-line="%d">`, n.Line)
		switch n.Shape {
		case Start:
			fmt.Fprintf(&b, `<circle cx="%d" cy="%d" r="16" fill="#334155"/>`, cx, cy)
		case End:
			fmt.Fprintf(&b, `<circle cx="%d" cy="%d" r="17" fill="#f8fafc"/><circle cx="%d" cy="%d" r="12" fill="#334155"/>`, cx, cy, cx, cy)
		case Detach:
			fmt.Fprintf(&b, `<path d="M%d %d l24 24 m-24 0 l24 -24" fill="none" stroke-width="3"/>`, cx-12, cy-12)
		case Fork:
			fmt.Fprintf(&b, `<rect x="%d" y="%d" width="%d" height="%d" fill="#334155"/>`, r.x, r.y, r.w, r.h)
		case Decision:
			fmt.Fprintf(&b, `<polygon points="%d,%d %d,%d %d,%d %d,%d" fill="#fef3c7"/>`, cx, r.y, r.x+r.w, cy, cx, r.y+r.h, r.x, cy)
			text(cx, cy-(len(svg.TextLines(n.Label))-1)*10+5, n.Label, "middle")
		default:
			// Примечания занимают низ узла. Порты и маршруты учитывают
			// всю высоту, а заголовок центрируется только в самой таблице.
			for j := len(n.Notes) - 1; j >= 0; j-- {
				note := n.Notes[j]
				h := note.height()
				r.h -= h
				y := r.y + r.h + 6
				fmt.Fprintf(&b, `<g data-note="true" data-line="%d"><rect x="%d" y="%d" width="%d" height="%d" rx="4" fill="#fef3c7"/>`, note.Line, r.x, y, r.w, h-6)
				text(r.x+16, y+24, note.Text, "start")
				b.WriteString("</g>")
			}
			cy = r.y + r.h/2
			fmt.Fprintf(&b, `<rect x="%d" y="%d" width="%d" height="%d" rx="6" fill="%s"/>`, r.x, r.y, r.w, r.h, fill)
			if len(n.Body)+len(n.Rows) == 0 {
				text(cx, cy-(len(svg.TextLines(n.Label))-1)*10+5, n.Label, "middle")
			} else {
				text(cx, r.y+24, n.Label, "middle")
			}
			if len(n.Body)+len(n.Rows) > 0 {
				y := r.y + len(svg.TextLines(n.Label))*20 + 16
				fmt.Fprintf(&b, `<path d="M%d %dH%d"/>`, r.x, y, r.x+r.w)
				for _, line := range n.Body {
					y += 20
					text(r.x+16, y, line, "start")
					y += (len(svg.TextLines(line)) - 1) * 20
				}
				for _, row := range n.Rows {
					y += 20
					if row.Divider {
						fmt.Fprintf(&b, `<path data-field-divider="true" d="M%d %dH%d"/>`, r.x, y-6, r.x+r.w)
						continue
					}
					if row.Bold {
						b.WriteString(`<g font-weight="700" data-mandatory="true">`)
					}
					text(r.x+16, y, row.Text, "start")
					y += (len(svg.TextLines(row.Text)) - 1) * 20
					if row.Bold {
						b.WriteString(`</g>`)
					}
				}
			}
		}
		b.WriteString(`</g>`)
	}
	usedWidth = max(usedWidth, svg.TitleWidth(d.Title)+48)
	if err := svg.CheckSize(usedWidth, usedHeight); err != nil {
		return "", err
	}
	if d.Title != "" {
		svg.WriteTitle(&b, float64(usedWidth)/2, d.Title)
	}
	b.WriteString(svg.End)
	return svg.Start(usedWidth, usedHeight, "Диаграмма") + b.String(), nil
}
