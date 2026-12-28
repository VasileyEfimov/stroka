package desktop

import (
	"errors"
	"fmt"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"

	"github.com/wailsapp/wails/v2/pkg/menu"
	"github.com/wailsapp/wails/v2/pkg/runtime"
	"stroka/internal/i18n"
	"stroka/internal/infrastructure/files"
	"stroka/internal/usecase/agents"
)

func TestLanguageDetection(t *testing.T) {
	for locale, want := range map[string]string{
		"ru_RU.UTF-8": "ru", "fr_CA@euro": "fr", "it_IT": "it", "ES-mx": "es", "de:en": "de",
		"zh-Hant-TW": "zh", "ko-KR": "ko", "ja-JP": "ja", "pt-BR": "pt", "en_US": "en",
		"nl-NL": "en", "C.UTF-8": "en", "": "en", "russian": "en",
	} {
		a := New(nil, nil, nil)
		a.ConfigureLanguage("повреждено", locale, nil)
		if c := a.Commands(); c.Language() != want || c.LanguagePreference() != "auto" {
			t.Fatal(locale, c.Language(), c.LanguagePreference())
		}
	}
}

func TestLanguagePreference(t *testing.T) {
	store := files.Language{Directory: filepath.Join(t.TempDir(), "stroka")}
	open := func() *App {
		a := New(nil, nil, nil)
		a.ConfigureLanguage(store.Load(), "ru-RU", store.Store)
		return a
	}
	a := open()
	var checked []string
	a.ConfigureMenuChecks(func(labels []string) bool {
		checked = labels
		return true
	})
	c := a.Commands()
	c.SetMenuChecks([]string{"autosave60", "theme:ocean", "language:auto"})
	if err := c.SetLanguage("ja"); err != nil {
		t.Fatal(err)
	}
	if c.Language() != "ru" || c.LanguagePreference() != "ja" || open().Commands().Language() != "ja" {
		t.Fatal("настройка должна действовать только при следующем запуске")
	}
	if !slices.Equal(checked, []string{"Океан", "日本語", "OpenMono Regular", "Автосохранение каждую минуту"}) {
		t.Fatal(checked)
	}
	for _, invalid := range []string{"", "EN", "en-US", "ru\nfr", "../auto"} {
		if err := c.SetLanguage(invalid); err == nil || store.Load() != "ja" {
			t.Fatal(invalid, err)
		}
	}
	// Новое окно вправе менять общую настройку. Порядок закрытия
	// и обновления прочих отметок меню не должен её перезаписать.
	next := open().Commands()
	if err := next.SetLanguage("auto"); err != nil {
		t.Fatal(err)
	}
	c.SetMenuChecks([]string{"toggleSheets"})
	if next.Language() != "ja" || store.Load() != "auto" || open().Commands().Language() != "ru" {
		t.Fatal("потерян выбор второго окна")
	}
}

func TestLanguageMenusAndDialogs(t *testing.T) {
	for _, lang := range languages {
		t.Run(lang.code, func(t *testing.T) {
			a := New(nil, nil, nil)
			a.ConfigureLanguage(lang.code, "de-DE", nil)
			root := a.Menu()
			settings := root.Items[4]
			if settings.Label != i18n.T(lang.code, "Настройки") || settings.SubMenu.Items[0].Label != i18n.T(lang.code, "Все настройки…") ||
				settings.SubMenu.Items[1].Label != i18n.T(lang.code, "Язык") ||
				settings.SubMenu.Items[3].Label != i18n.T(lang.code, "Имя агента…") ||
				settings.SubMenu.Items[4].Label != i18n.T(lang.code, "Показать вводный ролик") ||
				root.Items[2].SubMenu.Items[0].Label != i18n.T(lang.code, "Масштаб IDE") {
				t.Fatal("потеряны настройки или команды вида")
			}
			preview := settings.SubMenu.Items[5]
			if preview.Label != i18n.T(lang.code, "Отключить превью") || !preview.IsCheckbox() || preview.Checked || preview.Click == nil {
				t.Fatal("нет флажка стартовой заставки", preview.Label)
			}
			a.Commands().SetMenuChecks([]string{"disableStartupPreview"})
			if !a.Menu().Items[4].SubMenu.Items[5].Checked {
				t.Fatal("галочка отключения заставки не восстановлена")
			}
			var command string
			testMenu := menu.NewMenu()
			a.languageMenu(testMenu, func(key string) { command = key })
			items := testMenu.Items[0].SubMenu.Items
			if len(items) != 11 {
				t.Fatal(len(items))
			}
			for i, item := range items {
				code, label := "auto", i18n.T(lang.code, "Автоматически")
				if i != 0 {
					code, label = languages[i-1].code, languages[i-1].name
				}
				if item.Label != label || item.Checked != (code == lang.code) || !item.IsCheckbox() {
					t.Fatal(code, item.Label, item.Checked)
				}
				item.Click(nil)
				if command != "language:"+code {
					t.Fatal(command)
				}
			}
			source := filepath.Join(t.TempDir(), "Сохранить.txt")
			a.agentFiles = files.Local{}
			a.agentSave = func(options runtime.SaveDialogOptions) (string, error) {
				if options.Title != i18n.T(lang.code, "Сохранить копию")+" · "+source || options.DefaultFilename != "Сохранить.txt" {
					t.Error(options)
				}
				return "", nil
			}
			if ok, err := a.Commands().AgentSaveFile(source, "", "file", ""); err != nil || ok {
				t.Fatal(ok, err)
			}
		})
	}
}

func TestLanguageWriteFailure(t *testing.T) {
	a := New(nil, nil, nil)
	a.ConfigureLanguage("ru", "en-US", func(string) error { return errors.New("private") })
	c := a.Commands()
	if err := c.SetLanguage("es"); err == nil || strings.Contains(err.Error(), "private") || c.LanguagePreference() != "ru" {
		t.Fatal(err, c.LanguagePreference())
	}
	var wg sync.WaitGroup
	for _, l := range languages {
		wg.Go(func() {
			_ = c.SetLanguage(l.code)
			c.SetMenuChecks([]string{"ideZoom:90"})
			if c.LanguagePreference() != "ru" || c.Language() != "ru" {
				t.Error("ошибка записи изменила настройку")
			}
		})
	}
	wg.Wait()
}

func TestAgentLoginMarker(t *testing.T) {
	wrapped := fmt.Errorf("client: %w", agents.ErrLogin)
	if got := agentError(wrapped); !errors.Is(got, agents.ErrLogin) || got.Error() != "AGENT_LOGIN_REQUIRED:"+wrapped.Error() {
		t.Fatal(got)
	}
	other := errors.New(agents.ErrLogin.Error())
	if agentError(other) != other || agentError(nil) != nil {
		t.Fatal("текст ответа принят за команду входа")
	}
}
