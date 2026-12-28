package desktop

import (
	"errors"
	"fmt"
	"testing"

	"github.com/wailsapp/wails/v2/pkg/menu"
)

func TestWindowEffectsBridge(t *testing.T) {
	for _, effect := range []struct {
		name      string
		configure func(*App, func(int) error)
		set       func(*Commands, int) error
	}{
		{"Прозрачность", (*App).ConfigureWindowTransparency, (*Commands).SetWindowTransparency},
		{"Размытие", (*App).ConfigureWindowBlur, (*Commands).SetWindowBlur},
	} {
		t.Run(effect.name, func(t *testing.T) {
			app := New(nil, nil, nil)
			commands := app.Commands()
			if err := effect.set(commands, 1); err == nil {
				t.Fatal("нет ошибки при отключённом адаптере")
			}
			var calls []int
			effect.configure(app, func(value int) error {
				calls = append(calls, value)
				return nil
			})
			for _, value := range []int{-1, 16, 80, 1000} {
				if err := effect.set(commands, value); err == nil || len(calls) != 0 {
					t.Fatalf("принято недопустимое значение %d", value)
				}
			}
			for value := 0; value <= 15; value++ {
				if err := effect.set(commands, value); err != nil || len(calls) != value+1 || calls[value] != value {
					t.Fatalf("%d: вызовы %v, ошибка %v", value, calls, err)
				}
			}
			unavailable := errors.New("эффект недоступен")
			effect.configure(app, func(int) error { return unavailable })
			if err := effect.set(commands, 1); !errors.Is(err, unavailable) {
				t.Fatalf("потеряна ошибка ОС: %v", err)
			}
		})
	}
}

func TestWindowEffectsMenu(t *testing.T) {
	find := func(m *menu.Menu, label string) *menu.MenuItem {
		for _, item := range m.Items {
			if item.Label == label {
				return item
			}
		}
		return nil
	}
	view := find(New(nil, nil, nil).Menu(), "Вид")
	if view == nil || view.SubMenu == nil {
		t.Fatal("нет меню «Вид»")
	}
	zoom := find(view.SubMenu, "Масштаб IDE")
	if zoom == nil || zoom.SubMenu == nil || len(zoom.SubMenu.Items) != 6 {
		t.Fatal("ожидались шесть значений масштаба IDE")
	}
	for i, item := range zoom.SubMenu.Items {
		if item.Label != fmt.Sprintf("%d%%", 100-5*i) || !item.IsCheckbox() || item.Click == nil || item.Disabled {
			t.Fatalf("неверный пункт масштаба IDE: %q", item.Label)
		}
	}
	if find(view.SubMenu, "Прозрачность рабочей области") != nil {
		t.Fatal("осталась отдельная настройка рабочей области")
	}
	if panel := find(view.SubMenu, "Эффекты окна…"); panel == nil || panel.Click == nil {
		t.Fatal("нет панели эффектов окна")
	}

	// Проверяем команды без запуска Wails и изменения рабочего окна.
	effects := menu.NewMenu()
	var got string
	New(nil, nil, nil).addWindowEffectsMenu(effects, func(command string) { got = command })
	for _, scale := range []struct{ label, key, suffix string }{
		{"Прозрачность окна", "opacity", "%"},
		{"Размытие фона", "blur", ""},
	} {
		levels := find(effects, scale.label)
		if find(view.SubMenu, scale.label) == nil || levels == nil || levels.SubMenu == nil || len(levels.SubMenu.Items) != 16 {
			t.Fatalf("ожидались 16 уровней в меню «%s»", scale.label)
		}
		for value, item := range levels.SubMenu.Items {
			if item.Label != fmt.Sprintf("%d%s", value, scale.suffix) || item.Click == nil {
				t.Fatalf("«%s»: неверный пункт для %d: %q", scale.label, value, item.Label)
			}
			item.Click(nil)
			if want := fmt.Sprintf("%s:window:%d", scale.key, value); got != want {
				t.Errorf("ожидалась команда %q, получена %q", want, got)
			}
		}
	}
	reset := find(effects, "Сбросить эффекты")
	if reset == nil || reset.Click == nil {
		t.Fatal("нет сброса эффектов")
	}
	reset.Click(nil)
	if got != "opacity:reset" {
		t.Errorf("неверная команда сброса: %q", got)
	}
}

func TestLightPopupTheme(t *testing.T) {
	app := New(nil, nil, nil)
	c := app.Commands()
	c.SetLightPopups(true)
	var changes []bool
	app.ConfigureLightPopups(func(light bool) { changes = append(changes, light) })
	c.SetLightPopups(true)
	c.SetLightPopups(false)
	if len(changes) != 2 || !changes[0] || changes[1] {
		t.Fatal(changes)
	}
}

func TestInterfaceFontChecks(t *testing.T) {
	a := New(nil, nil, nil)
	var changes []bool
	a.ConfigureMenuFont(func(mono bool) { changes = append(changes, mono) })
	a.ConfigureMenuChecks(func([]string) bool { return true })
	a.ConfigureGitMenu(func(bool) bool { return true })
	c := a.Commands()
	check := func(mono bool) {
		t.Helper()
		sub := a.Menu().Items[4].SubMenu.Items[2]
		if sub.Label != "Шрифт интерфейса" || sub.SubMenu == nil || len(sub.SubMenu.Items) != 2 {
			t.Fatal("Потеряно меню шрифта интерфейса")
		}
		for i, label := range []string{"Системный", "OpenMono Regular"} {
			item := sub.SubMenu.Items[i]
			if item.Label != label || item.Click == nil || !item.IsCheckbox() || item.Checked != ((i == 1) == mono) {
				t.Fatal(label, item.Checked)
			}
		}
	}
	check(true)
	c.SetMenuChecks([]string{"uiFont:openmono", "theme:light"})
	check(true)
	if len(changes) != 1 || !changes[0] {
		t.Fatal("При первом открытии нужен OpenMono", changes)
	}
	c.SetGitMenuEnabled(true)
	c.SetMenuChecks([]string{"uiFont:openmono", "theme:ocean", "toggleSheets"})
	check(true)
	c.SetMenuChecks([]string{"uiFont:system"})
	check(false)
	if len(changes) != 2 || !changes[0] || changes[1] {
		t.Fatal("Лишняя смена шрифта при обновлении соседних пунктов", changes)
	}
	c.SetMenuChecks([]string{"uiFont:unknown"})
	check(true)
	if len(changes) != 3 || !changes[2] {
		t.Fatal("Не восстановлен шрифт по умолчанию", changes)
	}
}

func TestSavedSystemFontAtStartup(t *testing.T) {
	a := New(nil, nil, nil)
	a.ConfigureMenuFont(func(bool) { t.Fatal("Системный шрифт уже применён") })
	a.Commands().SetMenuChecks([]string{"uiFont:system"})
	if !a.Menu().Items[4].SubMenu.Items[2].SubMenu.Items[0].Checked {
		t.Fatal("Потерян выбор системного шрифта")
	}
}
