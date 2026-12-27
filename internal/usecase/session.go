package usecase

import (
	"stroka/internal/domain"
	"sync"
)

// SessionStore сохраняет порядок открытых файлов без содержимого документов.
type SessionStore interface {
	Load() (domain.SessionState, error)
	Update(func(*domain.SessionState)) error
}

type Session struct {
	mu        sync.Mutex
	documents *Documents
	store     SessionStore
}

type RestoredSession struct {
	Documents  []domain.Document `json:"documents"`
	ActivePath string            `json:"activePath"`
	Warnings   []string          `json:"warnings"`
}

func NewSession(documents *Documents, store SessionStore) *Session {
	return &Session{documents: documents, store: store}
}

// normalizeSession исключает пустые и повторяющиеся пути, сохраняя их порядок.
func normalizeSession(state domain.SessionState) domain.SessionState {
	result := domain.SessionState{Paths: []string{}}
	seen := make(map[string]bool)
	for _, path := range state.Paths {
		if path != "" && !seen[path] {
			result.Paths = append(result.Paths, path)
			seen[path] = true
		}
	}
	if seen[state.ActivePath] {
		result.ActivePath = state.ActivePath
	} else if len(result.Paths) > 0 {
		result.ActivePath = result.Paths[0]
	}
	return result
}

func (s *Session) RestoreSession() (RestoredSession, error) {
	return s.RestoreWorkspaceSession("", false)
}

// Только последнее пространство при запуске может унаследовать старую общую сессию.
func (s *Session) RestoreWorkspaceSession(root string, startup bool) (RestoredSession, error) {
	s.mu.Lock()
	state, err := s.store.Load()
	if root != "" && (!startup || len(state.Workspaces) > 0) {
		tabs := state.Workspaces[root]
		state.Paths, state.ActivePath = tabs.Paths, tabs.ActivePath
	}
	s.mu.Unlock()
	result := RestoredSession{Documents: []domain.Document{}, Warnings: []string{}}
	if err != nil {
		return result, err
	}
	state = normalizeSession(state)
	// Ошибка одного файла не мешает восстановить остальные; причины передаются интерфейсу.
	for _, path := range state.Paths {
		doc, err := s.documents.Open(path)
		if err != nil {
			result.Warnings = append(result.Warnings, path+": "+err.Error())
			continue
		}
		result.Documents = append(result.Documents, doc)
		if doc.Path == state.ActivePath {
			result.ActivePath = doc.Path
		}
	}
	if result.ActivePath == "" && len(result.Documents) > 0 {
		result.ActivePath = result.Documents[0].Path
	}
	return result, nil
}

func (s *Session) RememberSession(paths []string, activePath string) error {
	return s.RememberWorkspaceSession("", paths, activePath)
}

// Общий файл обновляется целиком. Блокировка охватывает чтение и запись,
// чтобы параллельные команды не потеряли вкладки другого пространства.
func (s *Session) RememberWorkspaceSession(root string, paths []string, activePath string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	current := normalizeSession(domain.SessionState{Paths: paths, ActivePath: activePath})
	return s.store.Update(func(state *domain.SessionState) {
		if root == "" {
			state.Paths, state.ActivePath = current.Paths, current.ActivePath
		} else {
			if state.Workspaces == nil {
				state.Workspaces = make(map[string]domain.WorkspaceTabs)
			}
			state.Workspaces[root] = domain.WorkspaceTabs{Paths: current.Paths, ActivePath: current.ActivePath}
		}
	})
}

// Прежние методы моста остаются совместимыми с клиентом, ожидающим один файл.
func (s *Session) Restore() (*domain.Document, error) {
	state, err := s.store.Load()
	if err != nil {
		return nil, err
	}
	state = normalizeSession(state)
	if state.ActivePath == "" {
		return nil, nil
	}
	doc, err := s.documents.Open(state.ActivePath)
	if err != nil {
		return nil, err
	}
	return &doc, nil
}
func (s *Session) Remember(path string) error { return s.RememberSession([]string{path}, path) }
