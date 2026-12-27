package state

import (
	"stroka/internal/domain"
	"stroka/internal/infrastructure/plantuml/svg"
)

// Render проверяет грамматику до расчета ограниченного безопасного SVG.
func Render(lines []string) (string, error) { return RenderWithOptions(lines, domain.DiagramOptions{}) }
func RenderWithOptions(lines []string, options domain.DiagramOptions) (string, error) {
	options = options.Normalized()
	d, err := parse(lines)
	if err != nil {
		return "", err
	}
	if options.HideTitle {
		d.title = ""
	}
	d.options = options
	if options.HideNotes {
		d.notes = nil
	}
	l := arrange(d)
	if err = svg.CheckSize(l.width, l.height); err != nil {
		return "", err
	}
	return draw(d, l), nil
}
