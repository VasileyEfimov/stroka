package plantuml

import (
	"bytes"
	"encoding/xml"
	"fmt"
	"io"
	"strconv"
	"stroka/internal/domain"
	"stroka/internal/infrastructure/plantuml/svg"
)

// Меняем только графические атрибуты, а не строки SVG целиком: упоминания
// цветов в исходном тексте, подписи и экранированная разметка остаются данными.
func applySVGOptions(document string, options domain.DiagramOptions) (string, error) {
	if options.Palette == "source" && !options.TransparentBackground && options.Scale == 100 {
		return document, nil
	}
	decoder := xml.NewDecoder(bytes.NewBufferString(document))
	var out bytes.Buffer
	encoder := xml.NewEncoder(&out)
	depth := 0
	for {
		token, err := decoder.RawToken()
		if err == io.EOF {
			break
		}
		if err != nil {
			return "", err
		}
		switch element := token.(type) {
		case xml.StartElement:
			depth++
			rootBackground := depth == 2 && element.Name.Local == "rect"
			width, height := "", ""
			for _, a := range element.Attr {
				if a.Name.Local == "width" {
					width = a.Value
				}
				if a.Name.Local == "height" {
					height = a.Value
				}
			}
			rootBackground = rootBackground && width == "100%" && height == "100%"
			if depth == 1 && options.Scale != 100 {
				w, _ := strconv.Atoi(width)
				h, _ := strconv.Atoi(height)
				w = max(1, w*options.Scale/100)
				h = max(1, h*options.Scale/100)
				if err := svg.CheckSize(w, h); err != nil {
					return "", err
				}
				for i := range element.Attr {
					switch element.Attr[i].Name.Local {
					case "width":
						element.Attr[i].Value = strconv.Itoa(w)
					case "height":
						element.Attr[i].Value = strconv.Itoa(h)
					}
				}
			}
			for i, a := range element.Attr {
				if a.Name.Local != "fill" && a.Name.Local != "stroke" {
					continue
				}
				value := a.Value
				if options.Palette == "mono" && value != "none" {
					if a.Name.Local == "stroke" || element.Name.Local == "text" || value == "#172033" || value == "#334155" {
						value = "#111111"
					} else {
						value = "#ffffff"
					}
				}
				if options.Palette == "dark" {
					colors := map[string]string{"#f8fafc": "#17212d", "#172033": "#e2e8f0", "#334155": "#a9bdd2", "#e2e8f0": "#32445b", "#f1f5f9": "#24364b", "#e0f2fe": "#203c53", "#fef3c7": "#58472e", "#c7d2fe": "#45557b", "#94a3b8": "#8095aa", "#cbd5e1": "#647b92"}
					if mapped, ok := colors[value]; ok {
						value = mapped
					}
				}
				if rootBackground && options.TransparentBackground && a.Name.Local == "fill" {
					value = "none"
				}
				element.Attr[i].Value = value
			}
			token = element
		case xml.EndElement:
			depth--
		}
		if err := encoder.EncodeToken(token); err != nil {
			return "", fmt.Errorf("не удалось оформить SVG: %w", err)
		}
	}
	if err := encoder.Flush(); err != nil {
		return "", err
	}
	return out.String(), nil
}
