package entity

import "stroka/internal/infrastructure/plantuml/graph"

func cardinality(symbol string) graph.Marker {
	switch symbol {
	case "||":
		return graph.ExactlyOne
	case "|o", "o|":
		return graph.OptionalOne
	case "}|", "|{":
		return graph.OneOrMore
	case "}o", "o{":
		return graph.ZeroOrMore
	}
	return graph.NoMarker
}

// plan передает только графические примитивы; повторные и обратные связи сохраняются.
func plan(d diagram) graph.Diagram {
	result := graph.Diagram{Title: d.title}
	for _, table := range d.tables {
		node := graph.Node{Label: table.label, Fill: table.color, Line: table.line}
		for _, field := range table.fields {
			node.Rows = append(node.Rows, graph.Row{Text: field.text, Divider: field.divider, Bold: field.mandatory})
		}
		for _, note := range table.notes {
			node.Notes = append(node.Notes, graph.Note{Text: note.text, Line: note.line})
		}
		result.Nodes = append(result.Nodes, node)
	}
	for _, link := range d.relations {
		from, to := link.from, link.to
		left, right := cardinality(link.left), cardinality(link.right)
		// У ER-связи нет стрелки направления. Нормализация по порядку сущностей
		// устраняет ложные циклы ранжирования от дублирующих внешних ключей.
		if from > to {
			from, to = to, from
			left, right = right, left
		}
		style := "association"
		if link.dashed {
			style = "dashed"
		}
		result.Edges = append(result.Edges, graph.Edge{From: from, To: to, Label: link.label, Style: style, Line: link.line, StartMarker: left, EndMarker: right})
	}
	return result
}
