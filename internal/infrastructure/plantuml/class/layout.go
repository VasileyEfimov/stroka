package class

import "stroka/internal/infrastructure/plantuml/graph"

// plan переводит семантику классов в общие графические примитивы.
func plan(d diagram) graph.Diagram {
	result := graph.Diagram{Title: d.title}
	for _, entity := range d.entities {
		label := entity.label
		if entity.kind != "class" {
			label = "«" + entity.kind + "» " + label
		}
		result.Nodes = append(result.Nodes, graph.Node{Label: label, Fill: entity.color, Body: entity.members, Line: entity.line})
	}
	for _, relation := range d.relations {
		style := "arrow"
		switch relation.kind {
		case "*--":
			style = "composition"
		case "o--":
			style = "aggregation"
		case "--":
			style = "association"
		case "<|--", "<|..":
			style = "inheritance"
		}
		result.Edges = append(result.Edges, graph.Edge{From: relation.from, To: relation.to, Label: relation.label, Style: style, Line: relation.line})
	}
	return result
}
