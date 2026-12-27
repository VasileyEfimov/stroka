package entity

import (
	"stroka/internal/domain"
	"stroka/internal/infrastructure/plantuml/graph"
)

func draw(d diagram) (string, error) { return graph.Render(plan(d)) }

func drawWithOptions(d diagram, options domain.DiagramOptions) (string, error) {
	return graph.RenderWithOptions(plan(d), options)
}
