package sequence

type activationSpan struct {
	id         string
	start, end int
}

// activationSpans отделяет события activate/deactivate от SVG и разделяет
// состояния на границах else/end: ветки не продолжают чужую активацию.
func activationSpans(d diagram, l layout) []activationSpan {
	active := map[string]int{}
	var spans []activationSpan
	close := func(id string, end int) {
		if start, ok := active[id]; ok {
			if end > start {
				spans = append(spans, activationSpan{id, start, end})
			}
			delete(active, id)
		}
	}
	for i, e := range d.events {
		anchor := l.ys[i]
		if e.active != nil {
			for _, p := range d.people {
				close(p.id, l.ys[i])
			}
			for _, p := range d.people {
				if e.active[p.id] {
					active[p.id] = l.ys[i]
				}
			}
		}
		switch e.kind {
		case "activate":
			active[e.from] = anchor
		case "deactivate":
			close(e.from, anchor)
		}
	}
	// После последней стрелки участник может остаться активным до конца
	// диаграммы. Не добавляем вымышленное событие и не меняем номера строк.
	for _, p := range d.people {
		close(p.id, l.lifelineEnd(d.options.FooterParticipants))
	}
	return spans
}
