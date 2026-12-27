// Package component реализует независимый движок своего типа диаграмм.
package component

import "stroka/internal/domain"

// Render разбирает нормализованные и проверенные source.Lines строки и возвращает SVG.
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
	if options.HideNotes {
		d.notes = nil
	}
	if options.Direction == "auto" && d.options.Direction != "" {
		options.Direction = d.options.Direction
	}
	d.options = options
	return draw(d)
}
