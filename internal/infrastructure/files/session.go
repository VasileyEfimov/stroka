package files

import (
	"encoding/json"
	"os"
	"path/filepath"
	"stroka/internal/domain"
	"sync"
)

// Session сериализует запись настройки, даже если мост получил несколько вызовов.
// Каталог задаётся снаружи, чтобы проверки не изменяли конфигурацию пользователя.
type Session struct {
	Directory string
	mu        sync.Mutex
}

func (s *Session) Load() (domain.SessionState, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	data, err := os.ReadFile(filepath.Join(s.Directory, "session.json"))
	if os.IsNotExist(err) {
		return domain.SessionState{Paths: []string{}}, nil
	}
	if err != nil {
		return domain.SessionState{}, err
	}
	var state struct {
		domain.SessionState
		Path string `json:"path"`
	}
	if err = json.Unmarshal(data, &state); err != nil {
		return domain.SessionState{}, err
	}
	// Читаем прежнюю настройку одного файла без отдельной миграции и изменения документов.
	if state.Paths == nil && state.Path != "" {
		state.Paths = []string{state.Path}
		state.ActivePath = state.Path
	}
	if state.Paths == nil {
		state.Paths = []string{}
	}
	return state.SessionState, nil
}

// Другое окно может сохранить свои вкладки одновременно с этим.
func (s *Session) Update(change func(*domain.SessionState)) error {
	unlock, err := lockSettings(s.Directory)
	if err != nil {
		return err
	}
	defer unlock()
	state, err := s.Load()
	if err != nil {
		return err
	}
	change(&state)
	return s.Store(state)
}

func (s *Session) Store(state domain.SessionState) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := os.MkdirAll(s.Directory, 0700); err != nil {
		return err
	}
	if state.Paths == nil {
		state.Paths = []string{}
	}
	data, err := json.Marshal(state)
	if err != nil {
		return err
	}
	// Используем атомарную замену, чтобы сбой не оставил обрезанный JSON.
	return (Local{}).Write(filepath.Join(s.Directory, "session.json"), data)
}
