package desktop

import (
	"errors"

	"github.com/wailsapp/wails/v2/pkg/runtime"
	"stroka/internal/domain"
	"stroka/internal/usecase/codeindex"
)

// ConfigureCodeIndex вызывается после подключения Workspaces. Корень задаёт
// только успешное открытие, фронтенд может подтвердить настройку для него.
func (a *App) ConfigureCodeIndex(engine codeindex.Engine) {
	a.codeIndex = codeindex.New(engine, func(status codeindex.Status) {
		if a.ctx != nil {
			runtime.EventsEmit(a.ctx, "code-index-status", status)
		}
	})
	a.workspaces.OnSelect(a.codeIndex.Select)
}

func (c *Commands) CodeAnalysis(root string, enabled bool) {
	if c.app.codeIndex != nil {
		c.app.codeIndex.Enable(root, enabled)
	}
}

func (c *Commands) CodeIndexStatus(root string, refresh bool) codeindex.Status {
	if c.app.codeIndex == nil {
		return codeindex.Status{Error: "анализ кода недоступен"}
	}
	return c.app.codeIndex.Status(root, refresh)
}

func (c *Commands) CodeNavigate(root string, request codeindex.Request) (codeindex.Result, error) {
	if c.app.codeIndex == nil {
		return codeindex.Result{}, errors.New("анализ кода недоступен")
	}
	return c.app.codeIndex.Navigate(root, request)
}

// Сохранение может завершиться до подключения наблюдателя или на диске,
// который не доставляет события. Менеджер объединит оба уведомления.
func (a *App) codeSaved(path string) {
	if a.codeIndex != nil {
		a.codeIndex.Changed(domain.ProjectEvent{Files: []string{path}})
	}
}
