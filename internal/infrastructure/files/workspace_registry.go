package files

import (
	"bytes"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"slices"

	"stroka/internal/domain"
)

type workspaceRegistry struct {
	Last     string                  `json:"last"`
	Spaces   []domain.WorkspaceEntry `json:"spaces"`
	Expanded map[string][]string     `json:"expanded,omitempty"`
}

func (r workspaceRegistry) index(root string) int {
	return slices.IndexFunc(r.Spaces, func(item domain.WorkspaceEntry) bool { return item.Root == root })
}

func (r workspaceRegistry) paths() []string {
	result := make([]string, len(r.Spaces))
	for i, item := range r.Spaces {
		result[i] = item.Root
	}
	return result
}

func (w *Workspace) readRegistry() (workspaceRegistry, error) {
	var r workspaceRegistry
	path := filepath.Join(w.Directory, "workspace.json")
	data, err := readWorkspaceData(path)
	// Другое окно может атомарно заменить реестр между Lstat и OpenFile.
	// Заново проверяем путь только при такой замене. Не берём settings.lock:
	// запись уже держит его, а чтение списка не требует прав на запись.
	for retry := 0; retry < 3 && errors.Is(err, errWorkspaceFileChanged); retry++ {
		data, err = readWorkspaceData(path)
	}
	if os.IsNotExist(err) {
		return r, nil
	}
	if err != nil {
		return r, err
	}
	// Ранее настройкой была одна JSON-строка. Чтение списка не обращается
	// к самим каталогам, в том числе к отключённым сетевым дискам.
	if bytes.HasPrefix(bytes.TrimSpace(data), []byte(`"`)) {
		if err = json.Unmarshal(data, &r.Last); err != nil {
			return r, err
		}
		if r.Last != "" {
			r.Spaces = []domain.WorkspaceEntry{{Root: r.Last}}
		}
		return r, nil
	}
	if err = json.Unmarshal(data, &r); err != nil {
		return r, err
	}
	if r.Spaces == nil || (len(r.Spaces) > 0 && r.index(r.Last) < 0) {
		return r, errors.New("повреждён список пространств в workspace.json")
	}
	return r, nil
}

func (w *Workspace) saveRegistry(r workspaceRegistry) error {
	if err := os.MkdirAll(w.Directory, 0700); err != nil {
		return err
	}
	data, err := json.Marshal(r)
	if err != nil {
		return err
	}
	return (Local{}).Write(filepath.Join(w.Directory, "workspace.json"), data)
}

func (w *Workspace) remember(root string, plain, activate bool) error {
	// Обход большого дерева идёт без блокировки. Перед сохранением читаем
	// актуальный список с учётом изменений, сделанных в другом окне.
	unlock, err := lockSettings(w.Directory)
	if err != nil {
		return err
	}
	defer unlock()
	r, err := w.readRegistry()
	if err != nil {
		return err
	}
	if i := r.index(root); i >= 0 {
		if (!activate || r.Last == root) && r.Spaces[i].Plain == plain {
			return nil
		}
		r.Spaces[i].Plain = plain
	} else {
		r.Spaces = append(r.Spaces, domain.WorkspaceEntry{Root: root, Plain: plain})
	}
	// В непустом реестре Last обязателен. При запуске второго окна
	// уже выбранный корень меняется только при открытии в самом новом окне.
	if activate || r.Last == "" {
		r.Last = root
	}
	return w.saveRegistry(r)
}

func (w *Workspace) Last() (string, error) {
	r, err := w.readRegistry()
	return r.Last, err
}

func (w *Workspace) Entries() ([]domain.WorkspaceEntry, error) {
	r, err := w.readRegistry()
	if err != nil {
		return nil, err
	}
	return r.Spaces, nil
}

func (w *Workspace) List() ([]string, error) {
	r, err := w.readRegistry()
	if err != nil {
		return nil, err
	}
	return r.paths(), nil
}

func (w *Workspace) Forget(path string) ([]string, error) {
	unlock, err := lockSettings(w.Directory)
	if err != nil {
		return nil, err
	}
	defer unlock()
	r, err := w.readRegistry()
	if err != nil {
		return nil, err
	}
	i := r.index(path)
	if i < 0 {
		return nil, errors.New("пространство отсутствует в списке")
	}
	r.Spaces = slices.Delete(r.Spaces, i, i+1)
	delete(r.Expanded, path)
	if r.Last == path {
		r.Last = ""
		if len(r.Spaces) > 0 {
			r.Last = r.Spaces[0].Root
		}
	}
	if err = w.saveRegistry(r); err != nil {
		return nil, err
	}
	return r.paths(), nil
}
