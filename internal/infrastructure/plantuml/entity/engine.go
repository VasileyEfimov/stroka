package entity

import "stroka/internal/domain"

// Render принимает строки после общей проверки UTF-8, обрамления и размера.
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
