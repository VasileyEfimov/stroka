package desktop

import (
	"os"

	"github.com/wailsapp/wails/v2/pkg/runtime"
	"stroka/internal/usecase/diagnostics"
)

func (a *App) ConfigureDiagnostics(source diagnostics.Source) {
	a.diagnostics = diagnostics.New(os.Getpid(), func(pid int) (map[int]diagnostics.Process, bool) {
		all, partial := source(pid)
		if a.agents != nil {
			for id, name := range a.agents.PIDs() {
				if process, ok := all[id]; ok {
					process.Agent = name
					all[id] = process
				} else {
					partial = true
				}
			}
		}
		return all, partial
	}, func() map[int]int {
		if a.terminals == nil {
			return nil
		}
		return a.terminals.PIDs()
	}, func(version int, p *diagnostics.Point) {
		if a.ctx != nil {
			runtime.EventsEmit(a.ctx, "diagnostic-point", version, p)
		}
	})
}

// Diagnostics возвращает историю только при раскрытии панели. События
// содержат номер подписки, чтобы старый ответ не вернул очищенные данные.
func (c *Commands) Diagnostics(enabled, visible bool, version int) []*diagnostics.Point {
	if c.app.diagnostics == nil {
		return nil
	}
	return c.app.diagnostics.Configure(enabled, visible, version)
}
