// Package sequence реализует независимый движок своего типа диаграмм.
package sequence

import (
	"strconv"

	"stroka/internal/domain"
)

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
	if options.HideNotes {
		filtered := d.events[:0]
		for _, e := range d.events {
			if e.kind != "note" {
				filtered = append(filtered, e)
			}
		}
		d.events = filtered
	}
	number := 0
	for i := range d.events {
		if d.events[i].kind == "message" {
			number++
			if options.Numbering == "on" {
				d.events[i].number = strconv.Itoa(number)
			}
			if options.Numbering == "off" {
				d.events[i].number = ""
			}
		}
	}

	return draw(d)
}
