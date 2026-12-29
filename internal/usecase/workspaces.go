package usecase

import (
	"context"
	"errors"
	"io"
	"strings"
	"sync"

	"stroka/internal/domain"
)

// WorkspaceStore отделяет жизненный цикл пространства от GUI и документов.
type WorkspaceStore interface {
	SearchContext(string, string, string, int64) (string, error)
	Search(context.Context, domain.WorkspaceEntry, string, map[string]int, func(domain.WorkspaceMatch)) (domain.WorkspaceSearchResult, error)
	Replace(string, domain.WorkspaceMatch, string, string) error
	DefaultPath() (string, error)
	Last() (string, error)
	Entries() ([]domain.WorkspaceEntry, error)
	List() ([]string, error)
	Attach(string) (domain.Workspace, error)
	PrepareWindow(string, bool) (domain.WorkspaceEntry, error)
	Forget(string) ([]string, error)
	Open(string, bool, bool) (domain.Workspace, error)
	Expand(string, string, bool) (domain.Workspace, error)
	OpenTreeEntry(root, rel string) (io.ReadCloser, error)
	FilePath(string, string) (string, error)
	DirectoryPath(string, string) (string, error)
	Refresh(string) (domain.Workspace, error)
	Change(string, string, string, string) (domain.Workspace, error)
	Batch(string, string, []string, string) (domain.WorkspaceBatchResult, error)
	Import(string, string, string, string, bool) (domain.Workspace, error)
}
type Workspaces struct {
	store      WorkspaceStore
	mu         sync.Mutex
	root       string
	plain      bool
	stopSearch context.CancelFunc
	onSelect   func(string)
}

func NewWorkspaces(store WorkspaceStore) *Workspaces { return &Workspaces{store: store} }
func (w *Workspaces) DefaultPath() (string, error)   { return w.store.DefaultPath() }
func (w *Workspaces) Last() (string, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.store.Last()
}
func (w *Workspaces) Entries() ([]domain.WorkspaceEntry, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.store.Entries()
}
func (w *Workspaces) List() ([]string, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.store.List()
}
func (w *Workspaces) Forget(path string) ([]string, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if path == w.root {
		return nil, errors.New("сначала переключитесь на другое пространство")
	}
	return w.store.Forget(path)
}
func (w *Workspaces) Attach(path string) (domain.Workspace, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	state, err := w.store.Attach(path)
	if err == nil {
		w.selectRoot(state)
	}
	return state, err
}

// Регистрация для другого окна не переключает корень и не отменяет текущий поиск.
func (w *Workspaces) PrepareWindow(path string, create bool) (domain.WorkspaceEntry, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.store.PrepareWindow(path, create)
}

func (w *Workspaces) Open(path string, create, recover bool) (domain.Workspace, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	state, err := w.store.Open(path, create, recover)
	if err == nil {
		w.selectRoot(state)
	}
	return state, err
}
func (w *Workspaces) Refresh() (domain.Workspace, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.store.Refresh(w.root)
}
func (w *Workspaces) Expand(path string, expanded bool) (domain.Workspace, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.store.Expand(w.root, path, expanded)
}
func (w *Workspaces) FilePath(rel string) (string, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.store.FilePath(w.root, rel)
}
func (w *Workspaces) EntryPath(root, rel string, directory bool) (string, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if root == "" || root != w.root {
		return "", errors.New("пространство изменилось, откройте меню заново")
	}
	if directory {
		return w.store.DirectoryPath(root, rel)
	}
	return w.store.FilePath(root, rel)
}

// FilePaths проверяет весь набор относительно одного активного пространства.
// Порядок нужен меню Git для сопоставления ответа с исходным выделением.
func (w *Workspaces) FilePaths(root string, paths []string) ([]string, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if root == "" || root != w.root {
		return nil, errors.New("пространство изменилось, откройте меню заново")
	}
	if len(paths) == 0 {
		return nil, errors.New("выберите файл пространства")
	}
	files := make([]string, len(paths))
	for i, rel := range paths {
		path, err := w.store.FilePath(root, rel)
		if err != nil {
			return nil, err
		}
		files[i] = path
	}
	return files, nil
}

func (w *Workspaces) Change(action, path, name string) (domain.Workspace, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.store.Change(w.root, action, path, name)
}

// Между началом выделения и подтверждением пользователь мог сменить папку.
// Проверка и весь пакет проходят под одной блокировкой активного корня.
func (w *Workspaces) Batch(root, action string, paths []string, parent string) (domain.WorkspaceBatchResult, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if root == "" || root != w.root {
		return domain.WorkspaceBatchResult{}, errors.New("пространство изменилось, откройте меню заново")
	}
	return w.store.Batch(root, action, paths, parent)
}

func (w *Workspaces) Import(source, parent, name string, move bool) (domain.Workspace, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.store.Import(w.root, source, parent, name, move)
}

// OnSelect устанавливается при сборке приложения до открытия первого
// пространства. Подписчик получает корень в порядке успешных Open/Attach.
func (w *Workspaces) OnSelect(f func(string)) { w.onSelect = f }

func (w *Workspaces) selectRoot(state domain.Workspace) {
	if w.stopSearch != nil {
		w.stopSearch()
	}
	w.root, w.plain = state.Root, state.Plain
	if w.onSelect != nil {
		w.onSelect(state.Root)
	}
}

// Только получение снимка требует блокировки. Длинный обход не должен
// задерживать смену пространства или обновление дерева.
func (w *Workspaces) Search(root, phrase string, tabs map[string]int, found func(domain.WorkspaceMatch)) (domain.WorkspaceSearchResult, error) {
	w.mu.Lock()
	if root == "" || root != w.root || phrase == "" || strings.ContainsRune(phrase, 0) {
		w.mu.Unlock()
		return domain.WorkspaceSearchResult{}, errors.New("выберите пространство и введите фразу")
	}
	if w.stopSearch != nil {
		w.stopSearch()
	}
	ctx, cancel := context.WithCancel(context.Background())
	w.stopSearch = cancel
	space := domain.WorkspaceEntry{Root: w.root, Plain: w.plain}
	w.mu.Unlock()
	defer cancel()
	result, err := w.store.Search(ctx, space, phrase, tabs, found)
	if ctx.Err() != nil {
		return domain.WorkspaceSearchResult{}, ctx.Err()
	}
	return result, err
}

func (w *Workspaces) SearchContext(root, rel, phrase string, offset int64) (string, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if root == "" || root != w.root || rel == "" || phrase == "" || offset < 0 {
		return "", errors.New("повторите поиск в текущем пространстве")
	}
	return w.store.SearchContext(root, rel, phrase, offset)
}

func (w *Workspaces) CancelSearch() {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.stopSearch != nil {
		w.stopSearch()
	}
}

func (w *Workspaces) Replace(root string, match domain.WorkspaceMatch, phrase, replacement string) error {
	w.mu.Lock()
	defer w.mu.Unlock()
	if root == "" || root != w.root {
		return errors.New("пространство изменилось")
	}
	if phrase == "" || phrase == replacement || strings.ContainsRune(phrase, 0) || strings.ContainsRune(replacement, 0) || match.Path == "" || match.Count <= 0 || match.Digest == "" {
		return errors.New("повторите поиск перед заменой")
	}
	return w.store.Replace(root, match, phrase, replacement)
}

// Current проверяет принадлежность команды открытому пространству.
func (w *Workspaces) Current(root string) bool {
	w.mu.Lock()
	defer w.mu.Unlock()
	return root != "" && root == w.root
}
