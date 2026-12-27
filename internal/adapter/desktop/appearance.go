package desktop

import (
	"errors"
	"fmt"

	"github.com/wailsapp/wails/v2/pkg/menu"
	"stroka/internal/domain"
)

func (a *App) addWindowEffectsMenu(view *menu.Menu, emit func(string)) {
	for _, scale := range []struct {
		label, key, suffix string
		max                int
	}{
		{"Прозрачность окна", "opacity", "%", domain.MaxWindowTransparency},
		{"Размытие фона", "blur", "", domain.MaxWindowBlur},
	} {
		levels := view.AddSubmenu(a.t(scale.label))
		for value := 0; value <= scale.max; value++ {
			command := fmt.Sprintf("%s:window:%d", scale.key, value)
			levels.AddText(fmt.Sprintf("%d%s", value, scale.suffix), nil, func(_ *menu.CallbackData) { emit(command) })
		}
	}
	view.AddText(a.t("Сбросить эффекты"), nil, func(_ *menu.CallbackData) { emit("opacity:reset") })
}

func (a *App) ConfigureWindowTransparency(set func(int) error) { a.windowTransparency = set }
func (c *Commands) SetWindowTransparency(percent int) error {
	if _, err := domain.WindowOpacity(percent); err != nil {
		return err
	}
	if c.app.windowTransparency == nil {
		return errors.New(c.app.t("эффект окна не подключён"))
	}
	return c.app.windowTransparency(percent)
}

func (a *App) ConfigureLightPopups(set func(bool)) { a.lightPopups = set }
func (c *Commands) SetLightPopups(light bool) {
	if c.app.lightPopups != nil {
		c.app.lightPopups(light)
	}
}

func (a *App) ConfigureWindowBlur(set func(int) error) { a.windowBlur = set }
func (c *Commands) SetWindowBlur(level int) error {
	if err := domain.ValidateWindowBlur(level); err != nil {
		return err
	}
	if c.app.windowBlur == nil {
		return errors.New(c.app.t("размытие фона не подключено"))
	}
	return c.app.windowBlur(level)
}
