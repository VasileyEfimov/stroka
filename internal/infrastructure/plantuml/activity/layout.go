package activity

import "stroka/internal/infrastructure/plantuml/graph"

func plan(d diagram) graph.Diagram {
	result := graph.Diagram{Title: d.title}
	kinds := map[string]graph.Shape{"action": graph.Box, "start": graph.Start, "end": graph.End, "detach": graph.Detach, "fork": graph.Fork, "decision": graph.Decision}
	for _, s := range d.steps {
		result.Nodes = append(result.Nodes, graph.Node{Label: s.label, Shape: kinds[s.kind], Line: s.line, Lane: s.lane})
	}
	for _, f := range d.flows {
		result.Edges = append(result.Edges, graph.Edge{From: f.from, To: f.to, Label: f.label, Line: f.line})
	}
	return result
}
