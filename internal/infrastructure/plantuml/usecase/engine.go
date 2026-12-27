// Package usecase реализует независимый движок своего типа диаграмм.
package usecase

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
	d.options = options
	if options.Direction == "right" {
		d.leftRight = true
	}
	if options.Direction == "down" {
		d.leftRight = false
	}
	return draw(d)
}
