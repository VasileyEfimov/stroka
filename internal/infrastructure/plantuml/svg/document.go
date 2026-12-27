// Package svg содержит только безопасные примитивы вывода и лимиты холста.
package svg

import (
	"errors"
	"fmt"
	"html"
)

const End = `</g></svg>`

func CheckSize(width, height int) error {
	if width <= 0 || height <= 0 || width > 32768 || height > 32768 {
		return errors.New("размер SVG превышает 32768 px; разделите диаграмму")
	}
	if int64(width)*int64(height) > 16_000_000 {
		return errors.New("площадь SVG превышает 16 млн пикселей; разделите диаграмму")
	}
	return nil
}

// Start объявляет только локальные маркеры. Внешних ресурсов и CSS нет.
func Start(width, height int, title string) string {
	return StartWithViewBox(width, height, width, height, title)
}

// StartWithViewBox отделяет разрешение картинки от координат раскладки.
func StartWithViewBox(width, height, viewWidth, viewHeight int, title string) string {
	return fmt.Sprintf(`<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d" viewBox="0 0 %d %d" role="img"><title>%s</title><defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#334155"/></marker><marker id="cross" viewBox="0 0 12 12" refX="6" refY="6" markerWidth="12" markerHeight="12" orient="auto"><path d="M1 1L11 11M1 11L11 1" stroke="#334155" stroke-width="2"/></marker><marker id="open" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0 0L10 5L0 10" fill="none" stroke="#334155"/></marker><marker id="composition" viewBox="0 0 20 10" refX="0" refY="5" markerWidth="16" markerHeight="8" orient="auto"><path d="M0 5L10 0L20 5L10 10z" fill="#334155"/></marker><marker id="aggregation" viewBox="0 0 20 10" refX="0" refY="5" markerWidth="16" markerHeight="8" orient="auto"><path d="M0 5L10 0L20 5L10 10z" fill="#f8fafc" stroke="#334155"/></marker><marker id="inheritance" viewBox="0 0 10 10" refX="0" refY="5" markerWidth="10" markerHeight="10" orient="auto"><path d="M0 5L10 0L10 10z" fill="#f8fafc" stroke="#334155"/></marker><marker id="inheritance-end" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="10" markerHeight="10" orient="auto"><path d="M10 5L0 0L0 10z" fill="#f8fafc" stroke="#334155"/></marker></defs><rect width="100%%" height="100%%" fill="#f8fafc"/><g font-family="monospace" font-size="14" fill="#172033" stroke="#334155">`, width, height, viewWidth, viewHeight, html.EscapeString(title))
}
