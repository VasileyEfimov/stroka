package usecase

import "stroka/internal/domain"

// DiagramRenderer отделяет построение диаграммы от GUI и конкретного движка.
type DiagramRenderer interface {
	Render(string) (string, error)
}

// ConfigurableDiagramRenderer сохраняет прежний порт для старых клиентов.
type ConfigurableDiagramRenderer interface {
	RenderWithOptions(string, domain.DiagramOptions) (string, error)
}
