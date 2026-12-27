package svg

import (
	"fmt"
	"html"
	"io"
	"strings"
)

// Текст переносится по символам, а не байтам: кириллица остается целой.
// Консервативная ширина ячейки и моноширинный шрифт оставляют запас для подписей.
func TextLines(s string) []string { return wrapLines(s, 36) }

// TextLinesWithin учитывает доступную ширину в пикселях, сохраняя запас
// для моноширинных символов и правила явных переносов.
func TextLinesWithin(s string, width int) []string { return wrapLines(s, max(1, width/9)) }

// TitleLines использует ширину заголовка, независимую от ширины узлов.
func TitleLines(s string) []string { return wrapLines(s, 90) }

func wrapLines(s string, limit int) []string {
	var result []string
	for _, line := range strings.Split(strings.ReplaceAll(s, `\n`, "\n"), "\n") {
		runes := []rune(line)
		for len(runes) > 0 {
			cells, end, lastSpace := 0, 0, -1
			for end < len(runes) {
				size := 1
				if labelWidth(string(runes[end])) > 9 {
					size = 2
				}
				if cells+size > limit {
					break
				}
				cells += size
				if runes[end] == ' ' || runes[end] == '\t' {
					lastSpace = end
				}
				end++
			}
			// Сначала переносим целые слова; слишком длинное слово делим по символам.
			// Явные переводы строки сохраняются, номер входит в ту же ширину подписи.
			cut := end
			if end < len(runes) && lastSpace > 0 {
				cut = lastSpace
			}
			result = append(result, string(runes[:cut]))
			runes = runes[cut:]
			if cut < end {
				for len(runes) > 0 && (runes[0] == ' ' || runes[0] == '\t') {
					runes = runes[1:]
				}
			}
		}
		if line == "" {
			result = append(result, "")
		}
	}
	return result
}

// WriteText экранирует каждую строку, не допуская разметку в подписях.
func WriteText(w io.Writer, x, y float64, label, anchor string) {
	WriteLines(w, x, y, TextLines(label), anchor)
}

// WriteLines выводит уже рассчитанные строки без повторного узкого переноса.
func WriteLines(w io.Writer, x, y float64, lines []string, anchor string) {
	for i, line := range lines {
		fmt.Fprintf(w, `<text x="%.1f" y="%.1f" text-anchor="%s" stroke="none">%s</text>`, x, y+float64(i*20), anchor, html.EscapeString(line))
	}
}

// WriteTitle выводит широкий полужирный заголовок с сохранением явных переносов.
func WriteTitle(w io.Writer, x float64, label string) {
	io.WriteString(w, `<g data-diagram-title="true" font-weight="700">`)
	for i, line := range TitleLines(label) {
		fmt.Fprintf(w, `<text x="%.1f" y="%d" text-anchor="middle" stroke="none">%s</text>`, x, 22+i*20, html.EscapeString(line))
	}
	io.WriteString(w, `</g>`)
}

// TitleWidth возвращает фактическую ширину самого длинного ряда заголовка.
func TitleWidth(label string) int {
	width := 0
	for _, line := range TitleLines(label) {
		width = max(width, int(labelWidth(line))+2)
	}
	return width
}
