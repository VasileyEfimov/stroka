package desktop

import (
	"errors"
	"os"

	"github.com/wailsapp/wails/v2/pkg/runtime"
	"stroka/internal/usecase"
	"stroka/internal/usecase/diagnostics"
)

func (a *App) ConfigureMemoryBudget(budget *usecase.MemoryBudget) {
	a.memory = budget
}

func (c *Commands) ConfigureMemory(strokaMiB, indexMiB int) error {
	if c.app.memory == nil {
		return errors.New(c.app.t("Не удалось сохранить лимиты памяти."))
	}
	if err := c.app.memory.Configure(strokaMiB, indexMiB); err != nil {
		return errors.New(c.app.t(err.Error()))
	}
	return nil
}

func (c *Commands) MemoryLimits() usecase.MemorySettings {
	if c.app.memory == nil {
		return usecase.MemorySettings{}
	}
	return c.app.memory.Settings()
}

func (a *App) ConfigureDiagnostics(source diagnostics.Source, gpu diagnostics.GPUFactory) {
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
	}, gpu, func() map[int]int {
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
