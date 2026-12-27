// Package plantuml предоставляет локальный рендеринг подмножества PlantUML.
package plantuml

import (
	"encoding/base64"
	"stroka/internal/domain"
	"stroka/internal/infrastructure/plantuml/activity"
	"stroka/internal/infrastructure/plantuml/class"
	"stroka/internal/infrastructure/plantuml/entity"

	"stroka/internal/infrastructure/plantuml/component"
	"stroka/internal/infrastructure/plantuml/sequence"
	"stroka/internal/infrastructure/plantuml/source"
	"stroka/internal/infrastructure/plantuml/state"
	"stroka/internal/infrastructure/plantuml/usecase"
)

// Local сохраняет существующий порт usecase.DiagramRenderer.
type Local struct{}

func (Local) Render(text string) (string, error) { return Render(text) }

// Render — единая точка входа: проверка, выбор движка, упаковка SVG в data URI.
func (Local) RenderWithOptions(text string, options domain.DiagramOptions) (string, error) {
	return RenderWithOptions(text, options)
}
func Render(text string) (string, error) { return RenderWithOptions(text, domain.DiagramOptions{}) }
func RenderWithOptions(text string, options domain.DiagramOptions) (string, error) {
	options = options.Normalized()
	lines, err := source.Lines(text)
	if err != nil {
		return "", err
	}
	var result string
	switch detect(lines) {
	case entityKind:
		result, err = entity.RenderWithOptions(lines, options)
	case stateKind:
		result, err = state.RenderWithOptions(lines, options)
	case classKind:
		result, err = class.RenderWithOptions(lines, options)
	case activityKind:
		result, err = activity.RenderWithOptions(lines, options)
	case componentKind:
		result, err = component.RenderWithOptions(lines, options)
	case usecaseKind:
		result, err = usecase.RenderWithOptions(lines, options)
	default:
		result, err = sequence.RenderWithOptions(lines, options)
	}
	if err != nil {
		return "", err
	}
	result, err = applySVGOptions(result, options)
	if err != nil {
		return "", err
	}
	return "data:image/svg+xml;base64," + base64.StdEncoding.EncodeToString([]byte(result)), nil
}
