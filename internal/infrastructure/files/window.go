package files

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"

	"stroka/internal/domain"
)

// Размер и режим окна нужны до создания WebView и восстановления сеанса.
type WindowProfile struct{ Directory string }

func (p WindowProfile) Load() domain.WindowState {
	path := filepath.Join(p.Directory, "window.json")
	defaults := domain.DefaultWindowState()
	if info, err := os.Lstat(path); err != nil || !info.Mode().IsRegular() || info.Size() > 1024 {
		return defaults
	}
	unlock, err := lockSettings(p.Directory)
	if err != nil {
		return defaults
	}
	defer unlock()
	data, err := readWorkspaceData(path)
	state := domain.WindowState{Width: defaults.Width, Height: defaults.Height}
	if err != nil || json.Unmarshal(data, &state) != nil || !state.Valid() {
		return defaults
	}
	return state
}

func (p WindowProfile) Store(state domain.WindowState) error {
	if !state.Valid() {
		return errors.New("недопустимый режим или размер окна")
	}
	data, err := json.Marshal(state)
	if err != nil {
		return err
	}
	unlock, err := lockSettings(p.Directory)
	if err != nil {
		return err
	}
	defer unlock()
	return (Local{}).Write(filepath.Join(p.Directory, "window.json"), append(data, '\n'))
}
