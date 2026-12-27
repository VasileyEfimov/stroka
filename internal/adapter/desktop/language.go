package desktop

import (
	"errors"
	"strings"

	"github.com/wailsapp/wails/v2/pkg/menu"
	"stroka/internal/i18n"
)

// Название каждого языка всегда читается на нём самом.
var languages = [...]struct{ code, name string }{
	{"ru", "Русский"}, {"en", "English"}, {"fr", "Français"}, {"de", "Deutsch"},
	{"it", "Italiano"}, {"es", "Español"}, {"pt", "Português"}, {"zh", "中文"},
	{"ja", "日本語"}, {"ko", "한국어"},
}

func supportedLanguage(code string) bool {
	for _, l := range languages {
		if l.code == code {
			return true
		}
	}
	return false
}

// Вызывается до создания меню и WebView. Учитываем форматы ru_RU.UTF-8,
// pt-BR, zh-Hant и первый язык из списка LANGUAGE.
func (a *App) ConfigureLanguage(preference, system string, save func(string) error) {
	a.saveLanguage = save
	if !supportedLanguage(preference) {
		preference = "auto"
	}
	a.preference = preference
	a.language = preference
	if preference == "auto" {
		if end := strings.IndexAny(system, "_-.@:"); end >= 0 {
			system = system[:end]
		}
		a.language = strings.ToLower(system)
		if !supportedLanguage(a.language) {
			a.language = "en"
		}
	}
}

func (a *App) t(text string) string { return i18n.T(a.language, text) }

func (c *Commands) Language() string { return c.app.language }

func (c *Commands) LanguagePreference() string {
	c.app.menuMu.Lock()
	defer c.app.menuMu.Unlock()
	return c.app.preference
}

// Сохранённый выбор меняет только отметку в меню. Язык открытого окна
// остаётся прежним до следующего запуска, без перезагрузки редактора.
func (c *Commands) SetLanguage(code string) error {
	a := c.app
	if code != "auto" && !supportedLanguage(code) {
		return errors.New(a.t("Неизвестный язык"))
	}
	a.menuMu.Lock()
	defer a.menuMu.Unlock()
	if a.saveLanguage == nil || a.saveLanguage(code) != nil {
		a.refreshMenuChecks()
		return errors.New(a.t("Не удалось сохранить язык интерфейса"))
	}
	a.preference = code
	a.refreshMenuChecks()
	return nil
}

func (a *App) languageMenu(settings *menu.Menu, emit func(string)) {
	sub := settings.AddSubmenu(a.t("Язык"))
	add := func(code, label string) {
		sub.AddCheckbox(label, a.preference == code, nil, func(_ *menu.CallbackData) { emit("language:" + code) })
	}
	add("auto", a.t("Автоматически"))
	for _, l := range languages {
		add(l.code, l.name)
	}
}
