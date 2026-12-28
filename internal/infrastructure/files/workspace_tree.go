package files

import (
	"errors"
	"io"
	"io/fs"
	"maps"
	"os"
	"path"
	"path/filepath"
	"slices"
	"sort"
	"strings"
	"unicode/utf8"

	"stroka/internal/domain"
)

func (w *Workspace) isPlain(root string) bool { return root != "" && root == w.plainRoot }

// Пустой путь соответствует корню. Для вложенных каталогов действуют
// те же ограничения на ссылки и служебные пути, что при создании файлов.
func (w *Workspace) DirectoryPath(root, rel string) (string, error) {
	if rel == "" {
		return workspacePath(root, "")
	}
	local, err := entryPath(root, rel, w.isPlain(root))
	if err != nil {
		return "", err
	}
	dir := filepath.Join(root, local)
	info, err := os.Lstat(dir)
	if err != nil {
		return "", err
	}
	if !info.IsDir() {
		return "", errors.New("выберите обычный каталог")
	}
	return dir, nil
}

// Открываем относительно проверенного корня. Чтение из дескриптора
// продолжается уже без блокировки текущего пространства.
func (w *Workspace) OpenTreeEntry(root, rel string) (io.ReadCloser, error) {
	local, err := entryPath(root, rel, w.isPlain(root))
	if err != nil {
		return nil, err
	}
	dir, err := openWorkspaceRoot(root)
	if err != nil {
		return nil, err
	}
	defer dir.Close()
	return openRegularFile(dir, local, os.O_RDONLY)
}

// Даже знакомый по снимку путь проверяем заново перед открытием документа.
func (w *Workspace) FilePath(root, rel string) (string, error) {
	if rel == "" {
		return "", errors.New("выберите файл пространства")
	}
	local, err := entryPath(root, rel, w.isPlain(root))
	if err != nil {
		return "", err
	}
	full := filepath.Join(root, local)
	info, err := os.Lstat(full)
	if err != nil {
		return "", err
	}
	if !info.Mode().IsRegular() {
		return "", errors.New("для открытия нужен обычный файл")
	}
	return full, nil
}

// Состояние дерева меняем после успешной операции, чтобы показать результат
// даже при создании или переносе в ещё не раскрытый каталог.
func (w *Workspace) expandParents(rel string) {
	for rel != "" && rel != "." {
		w.expanded[rel] = true
		rel = path.Dir(rel)
	}
}

func (w *Workspace) relocateExpanded(from, to string) {
	for rel := range w.expanded {
		if rel == from || strings.HasPrefix(rel, from+"/") {
			delete(w.expanded, rel)
			if to != "" {
				w.expanded[to+strings.TrimPrefix(rel, from)] = true
			}
		}
	}
}

func (w *Workspace) Expand(root, rel string, expanded bool) (domain.Workspace, error) {
	if !w.isPlain(root) {
		return domain.Workspace{}, errors.New("раскрывать ветки можно только в подключённой папке")
	}
	if rel == "" || rel == "." {
		return domain.Workspace{}, errors.New("выберите вложенную папку")
	}
	if _, err := entryPath(root, rel, true); err != nil {
		return domain.Workspace{}, err
	}
	if expanded {
		info, err := os.Lstat(filepath.Join(root, filepath.FromSlash(rel)))
		if err != nil {
			return domain.Workspace{}, err
		}
		if !info.IsDir() {
			return domain.Workspace{}, errors.New("выберите обычный каталог")
		}
		w.expandParents(rel)
	} else {
		w.relocateExpanded(rel, "")
	}
	return w.Refresh(root)
}

// При обычном обновлении дерева не обращаемся к реестру. Запись после
// успешного обхода также учитывает перенос, переименование и удаление веток.
func (w *Workspace) rememberExpanded(state *domain.Workspace) {
	paths := slices.Sorted(maps.Keys(w.expanded))
	if slices.Equal(paths, w.savedExpanded) {
		return
	}
	if err := w.storeExpanded(state.Root, paths); err != nil {
		// Интерфейс должен увидеть результат уже выполненной файловой операции.
		state.Warning = strings.TrimSpace(state.Warning + "\nНе удалось запомнить раскрытые папки: " + err.Error())
		return
	}
	w.savedExpanded = paths
}

func (w *Workspace) storeExpanded(root string, paths []string) error {
	unlock, err := lockSettings(w.Directory)
	if err != nil {
		return err
	}
	defer unlock()
	registry, err := w.readRegistry()
	if err != nil {
		return err
	}
	i := registry.index(root)
	if i < 0 || !registry.Spaces[i].Plain {
		return nil
	}
	if len(paths) == 0 {
		delete(registry.Expanded, root)
	} else {
		if registry.Expanded == nil {
			registry.Expanded = make(map[string][]string)
		}
		registry.Expanded[root] = paths
	}
	return w.saveRegistry(registry)
}

// Читаем только видимую часть дерева. Содержимое обычной папки не зависит
// от формата файлов, наличия config.stroka.json или служебных имён Stroka.
func readPlain(root string, expanded map[string]bool) (domain.Workspace, error) {
	state := domain.Workspace{Root: root, Plain: true, Trash: []domain.TrashEntry{}}
	dir, err := openWorkspaceRoot(root)
	if err != nil {
		return state, err
	}
	defer dir.Close()

	// Сохранённые пути служат только для сравнения с реальными записями
	// ReadDir. Пропавшие каталоги и ссылки отсеиваются за тот же обход.
	missing := maps.Clone(expanded)
	var scan func(string) ([]domain.WorkspaceNode, error)
	scan = func(rel string) ([]domain.WorkspaceNode, error) {
		entries, err := fs.ReadDir(dir.FS(), rel)
		if err != nil {
			return nil, err
		}
		nodes := make([]domain.WorkspaceNode, 0, len(entries))
		for _, entry := range entries {
			name := entry.Name()
			node := domain.WorkspaceNode{Path: path.Join(rel, name), Name: name, Directory: entry.IsDir()}
			if domain.CodeIndexPath(node.Path) {
				continue
			}
			switch {
			case !utf8.ValidString(name) || strings.Contains(name, `\`):
				node.Blocked, node.Warning = true, "имя недоступно в редакторе"
			case !entry.IsDir() && !entry.Type().IsRegular():
				node.Blocked, node.Warning = true, "ссылки и специальные файлы недоступны"
			case node.Directory && expanded[node.Path]:
				delete(missing, node.Path)
				node.Children, err = scan(node.Path)
				if err != nil {
					// Ошибка одной ветки не лишает доступа к остальным каталогам.
					node.Blocked, node.Warning = true, err.Error()
					if state.Warning == "" {
						state.Warning = "Не удалось прочитать папку " + node.Path + ": " + node.Warning
					}
				} else {
					node.Expanded = true
				}
			}
			nodes = append(nodes, node)
		}
		// ReadDir уже упорядочил имена. Сохраняем этот порядок внутри двух групп.
		sort.SliceStable(nodes, func(i, j int) bool { return nodes[i].Directory && !nodes[j].Directory })
		return nodes, nil
	}
	state.Nodes, err = scan(".")
	if err == nil {
		for rel := range missing {
			delete(expanded, rel)
		}
	}
	return state, err
}
