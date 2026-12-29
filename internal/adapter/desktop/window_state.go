package desktop

import (
	"log"

	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/runtime"

	"stroka/internal/domain"
)

func (a *App) ConfigureWindowState(initial domain.WindowState, store func(domain.WindowState) error) options.WindowStartState {
	a.saveWindow = func() {
		state := initial
		switch {
		case runtime.WindowIsFullscreen(a.ctx):
			state.Mode = domain.WindowFullscreen
		case runtime.WindowIsMaximised(a.ctx):
			state.Mode = domain.WindowMaximised
		case runtime.WindowIsMinimised(a.ctx):
			// Если система не сообщает прежний режим свёрнутого окна,
			// оставляем последнюю запись. Скрытым приложение не запускаем.
			return
		default:
			state.Mode = domain.WindowNormal
			state.Width, state.Height = runtime.WindowGetSize(a.ctx)
		}
		if err := store(state); err != nil {
			log.Printf("Не удалось сохранить состояние окна Stroka: %v", err)
		}
	}
	switch initial.Mode {
	case domain.WindowFullscreen:
		return options.Fullscreen
	case domain.WindowNormal:
		return options.Normal
	default:
		return options.Maximised
	}
}

// Интерфейс уже подтвердил выход. Окно ещё существует, а процесс
// на замену при перезапуске ещё не успел прочитать старые настройки.
func (a *App) beginQuit() bool {
	if !a.quitting.CompareAndSwap(false, true) {
		return false
	}
	if !a.secondaryWindow && a.saveWindow != nil {
		a.saveWindow()
	}
	return true
}
