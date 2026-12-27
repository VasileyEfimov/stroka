// Package activity реализует независимый движок своего типа диаграмм.
package activity

import "stroka/internal/domain"

// Render принимает нормализованные строки, прошедшие source.Lines, и возвращает SVG.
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
	return drawWithOptions(d, options)
}
