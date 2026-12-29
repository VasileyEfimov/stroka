//go:build !desktop || !linux || !cgo

package windoweffects

import (
	"embed"
	"errors"
)

func InstallSheetButtons(embed.FS, bool, func(string), func(string, float64, uint)) bool {
	return false
}

// Вне GTK короткий сигнал проигрывает WebView.
func AgentBell() bool { return false }

// Вне GTK оформление системного меню задаёт ОС.
func PrepareStartupWindow()      {}
func StartupFrame()              {}
func InstallContextMenuFilter()  {}
func SetLightPopups(bool)        {}
func SetMenuFont(bool, embed.FS) {}

// На остальных платформах используем штатное обновление меню Wails.
func SetGitMenuEnabled(bool) bool { return false }
func SetMenuChecks([]string) bool { return false }

func setBlur(strength float64) error {
	if strength == 0 {
		return nil
	}
	return errors.New("В этой сборке размытие фона окна недоступно.")
}
