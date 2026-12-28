package files

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"stroka/internal/domain"
	"time"
)

const workspaceConfig = "config.stroka.json"

// Workspace хранит список пространств в настройках редактора. Раскрытые ветки
// обычной папки сохраняются по корню. Доступ сериализует usecase.Workspaces.
type Workspace struct {
	Directory     string
	plainRoot     string
	expanded      map[string]bool
	savedExpanded []string
}
type workspaceConfigData struct {
	Version int                    `json:"version"`
	Nodes   []domain.WorkspaceNode `json:"nodes"`
	Order   []string               `json:"order,omitempty"`
}

func (w *Workspace) DefaultPath() (string, error) {
	home, e := os.UserHomeDir()
	return filepath.Join(home, "stroka"), e
}
func rootPath(path string) (string, error) {
	if !filepath.IsAbs(path) {
		return "", errors.New("укажите абсолютный путь пространства")
	}
	path = filepath.Clean(path)
	info, e := os.Lstat(path)
	if e != nil {
		return "", e
	}
	if !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
		return "", errors.New("пространство должно быть обычным каталогом")
	}
	real, e := filepath.EvalSymlinks(path)
	if e != nil {
		return "", e
	}
	return filepath.Clean(real), nil
}

// Каждый компонент проверяется через Lstat: ссылки не открывают доступ за границы.
func workspacePath(root, rel string) (string, error) {
	if root == "" {
		return "", errors.New("пространство не открыто")
	}
	actual, e := rootPath(root)
	if e != nil {
		return "", e
	}
	if actual != root {
		return "", errors.New("корень пространства изменился")
	}
	if filepath.IsAbs(rel) {
		return "", errors.New("ожидается относительный путь")
	}
	rel = filepath.Clean(filepath.FromSlash(rel))
	if rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return "", errors.New("путь вне пространства")
	}
	if domain.CodeIndexPath(filepath.ToSlash(rel)) {
		return "", errors.New("служебный путь защищён")
	}
	current := root
	if rel == "." {
		return current, nil
	}
	for _, part := range strings.Split(rel, string(filepath.Separator)) {
		current = filepath.Join(current, part)
		info, e := os.Lstat(current)
		if os.IsNotExist(e) {
			continue
		}
		if e != nil {
			return "", e
		}
		if info.Mode()&os.ModeSymlink != 0 {
			return "", errors.New("символические ссылки не поддерживаются")
		}
	}
	return current, nil
}
func validPlainName(name string) error {
	return checkFileName(name, true)
}

func checkFileName(name string, portable bool) error {
	if name == "" || name == "." || name == ".." || strings.ContainsAny(name, "/\\") {
		return errors.New("укажите допустимое имя без пути")
	}
	if portable && (strings.TrimSpace(name) != name || strings.HasSuffix(name, ".") || strings.ContainsAny(name, "<>:\"|?*")) {
		return errors.New("укажите допустимое имя без пути")
	}
	for _, r := range name {
		if r < 32 {
			return errors.New("недопустимое имя")
		}
	}
	if portable {
		base := strings.ToUpper(strings.SplitN(name, ".", 2)[0])
		if base == "CON" || base == "PRN" || base == "AUX" || base == "NUL" || (len(base) == 4 && (strings.HasPrefix(base, "COM") || strings.HasPrefix(base, "LPT")) && base[3] >= '1' && base[3] <= '9') {
			return errors.New("имя зарезервировано ОС")
		}
	}
	if len(name) > 255 {
		return errors.New("слишком длинное имя")
	}
	return nil
}
func workspaceInternal(name string) bool {
	return name == workspaceConfig || strings.HasPrefix(name, workspaceConfig+".bak-") || strings.HasPrefix(name, ".stroka-")
}
func validWorkspaceName(name string) error {
	if workspaceInternal(name) {
		return errors.New("служебное имя")
	}
	return validPlainName(name)
}

var errWorkspaceFileChanged = errors.New("файл настроек изменился")

// Служебный путь внутри выбранной папки может оказаться ссылкой или FIFO.
// Не читаем через него посторонние данные и не ждём подключения писателя.
func readWorkspaceData(path string) ([]byte, error) {
	info, err := os.Lstat(path)
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() {
		return nil, fmt.Errorf("ожидается обычный файл настроек: %s", path)
	}
	f, err := os.OpenFile(path, os.O_RDONLY|copyOpenFlags, 0)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	current, err := f.Stat()
	if err != nil {
		return nil, err
	}
	if !os.SameFile(info, current) {
		return nil, fmt.Errorf("%w: %s", errWorkspaceFileChanged, path)
	}
	return io.ReadAll(f)
}

type workspaceOpenOptions struct {
	create, recover, attach bool
	separate                bool
}

func (w *Workspace) Open(path string, create, recover bool) (domain.Workspace, error) {
	return w.open(path, workspaceOpenOptions{create: create, recover: recover})
}
func (w *Workspace) Attach(path string) (domain.Workspace, error) {
	return w.open(path, workspaceOpenOptions{attach: true})
}

// Подключение существующей папки вместо создания требует подтверждения в форме.
func (w *Workspace) PrepareWindow(path string, create bool) (domain.WorkspaceEntry, error) {
	state, err := w.open(path, workspaceOpenOptions{create: create, attach: !create, separate: true})
	return domain.WorkspaceEntry{Root: state.Root, Plain: state.Plain}, err
}

func (w *Workspace) open(path string, opts workspaceOpenOptions) (domain.Workspace, error) {
	var empty domain.Workspace
	if !filepath.IsAbs(path) {
		return empty, errors.New("укажите абсолютный путь пространства")
	}
	registry, e := w.readRegistry()
	if e != nil {
		return empty, e
	}
	if opts.create {
		if e := os.Mkdir(path, 0700); e != nil {
			if os.IsExist(e) {
				if info, err := os.Lstat(filepath.Clean(path)); err == nil && info.IsDir() {
					return empty, errors.New("EXISTS: каталог уже существует")
				}
			}
			return empty, e
		}
		// При частичной ошибке сохраняем созданный каталог: не удаляем чужие параллельные записи.
		for _, name := range []string{"Общее", "Личное", "Работа", "Корзина"} {
			if e := os.Mkdir(filepath.Join(path, name), 0700); e != nil {
				return empty, e
			}
		}
	}
	root, e := rootPath(path)
	if e != nil {
		return empty, e
	}
	// Вид зарегистрированного пространства сохраняется даже при появлении
	// или исчезновении одноимённого файла настроек в самом каталоге.
	plain := opts.attach
	if i := registry.index(root); !opts.create && i >= 0 {
		plain = registry.Spaces[i].Plain
	}
	var state domain.Workspace
	var expanded map[string]bool
	if plain {
		expanded = make(map[string]bool)
		for _, rel := range registry.Expanded[root] {
			expanded[rel] = true
		}
		state, e = readPlain(root, expanded)
	} else {
		state, e = w.openManaged(root, opts.create, opts.recover)
	}
	if e != nil {
		return empty, e
	}
	if e = w.remember(root, plain, !opts.separate); e != nil {
		return empty, e
	}
	// Дерево и раскрытые каталоги исходного окна остаются привязаны к его корню.
	if opts.separate {
		return state, nil
	}
	w.plainRoot, w.expanded, w.savedExpanded = "", nil, nil
	if plain {
		w.plainRoot, w.expanded, w.savedExpanded = root, expanded, registry.Expanded[root]
		w.rememberExpanded(&state)
	}
	return state, nil
}
func (w *Workspace) openManaged(root string, create, recover bool) (domain.Workspace, error) {
	var empty domain.Workspace
	data, e := readWorkspaceData(filepath.Join(root, workspaceConfig))
	if e != nil && !os.IsNotExist(e) {
		return empty, e
	}
	var cfg workspaceConfigData
	valid := e == nil && json.Unmarshal(data, &cfg) == nil && cfg.Version == 1 && cfg.Nodes != nil
	if !valid && !create {
		if !recover {
			return empty, errors.New("RECOVER: config.stroka.json отсутствует или поврежден. Восстановить по каталогу?")
		}
		if e == nil {
			backup, e := os.OpenFile(filepath.Join(root, workspaceConfig+".bak-"+fmt.Sprint(time.Now().UnixNano())), os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
			if e != nil {
				return empty, e
			}
			_, writeErr := backup.Write(data)
			closeErr := backup.Close()
			if writeErr != nil {
				return empty, writeErr
			}
			if closeErr != nil {
				return empty, closeErr
			}
		}
	}
	return w.refresh(root, true)
}
func (w *Workspace) Refresh(root string) (domain.Workspace, error) {
	if w.isPlain(root) {
		state, err := readPlain(root, w.expanded)
		if err == nil {
			w.rememberExpanded(&state)
		}
		return state, err
	}
	return w.refresh(root, false)
}
func (w *Workspace) refresh(root string, repair bool) (domain.Workspace, error) {
	state := domain.Workspace{Root: root, Nodes: []domain.WorkspaceNode{}, Trash: []domain.TrashEntry{}}
	if _, e := workspacePath(root, ""); e != nil {
		return state, e
	}
	var previous workspaceConfigData
	oldConfig, err := readWorkspaceData(filepath.Join(root, workspaceConfig))
	if err != nil && !os.IsNotExist(err) {
		return state, err
	}
	_ = json.Unmarshal(oldConfig, &previous)
	count := 0
	var scan func(string, int) ([]domain.WorkspaceNode, error)
	scan = func(rel string, depth int) ([]domain.WorkspaceNode, error) {
		if depth > 128 {
			return nil, errors.New("слишком большая глубина дерева")
		}
		entries, e := os.ReadDir(filepath.Join(root, rel))
		if e != nil {
			return nil, e
		}
		nodes := []domain.WorkspaceNode{}
		for _, entry := range entries {
			name := entry.Name()
			path := filepath.Join(rel, name)
			if workspaceInternal(name) || domain.CodeIndexPath(filepath.ToSlash(path)) {
				continue
			}
			if entry.Type()&os.ModeSymlink != 0 {
				continue
			}
			if !entry.IsDir() && !entry.Type().IsRegular() {
				continue
			}
			count++
			if count > 100000 {
				return nil, errors.New("пространство содержит более 100000 объектов")
			}
			if _, e := workspacePath(root, path); e != nil {
				return nil, e
			}
			node := domain.WorkspaceNode{Path: filepath.ToSlash(path), Name: name, Directory: entry.IsDir()}
			if node.Directory {
				node.Children, e = scan(path, depth+1)
				if e != nil {
					return nil, e
				}
			}
			nodes = append(nodes, node)
		}
		return nodes, nil
	}
	var e error
	state.Nodes, e = scan("", 0)
	if e != nil {
		return state, e
	}
	trashDir, e := workspacePath(root, "Корзина")
	if e != nil {
		return state, e
	}
	entries, e := os.ReadDir(trashDir)
	if e != nil && !os.IsNotExist(e) {
		return state, e
	}
	for _, entry := range entries {
		if !entry.Type().IsRegular() || !strings.HasPrefix(entry.Name(), ".stroka-trash-") {
			continue
		}
		b, e := readWorkspaceData(filepath.Join(trashDir, entry.Name()))
		if e != nil {
			return state, e
		}
		var item domain.TrashEntry
		if e = json.Unmarshal(b, &item); e != nil {
			continue
		}
		if validWorkspaceName(item.ID) != nil || entry.Name() != ".stroka-trash-"+item.ID || reservedWorkspacePath(item.Original) || item.Original == "Общее" {
			continue
		}
		source, err := workspacePath(root, filepath.Join("Корзина", item.ID))
		_, targetErr := workspacePath(root, item.Original)
		if err != nil || targetErr != nil {
			continue
		}
		info, err := os.Lstat(source)
		if err != nil {
			continue
		}
		// Старые записи без отпечатка принимаются; новые сверяем с объектом на диске.
		if item.Size != 0 || item.Modified != 0 {
			if info.Size() != item.Size || info.ModTime().UnixNano() != item.Modified {
				continue
			}
		}
		state.Trash = append(state.Trash, item)
	}
	order := previous.Order
	if len(order) == 0 {
		order = []string{"Личное", "Работа"}
		for _, n := range previous.Nodes {
			if n.Path != "Общее" && n.Path != "Корзина" {
				order = append(order, n.Path)
			}
		}
	}
	// После группового переноса и удаления в корне и корзине могут быть
	// тысячи файлов. Порядок и подписи ищем по ключу за один обход.
	ranks := make(map[string]int, len(order))
	for i := len(order) - 1; i >= 0; i-- {
		ranks[order[i]] = i
	}
	rank := func(name string) int {
		if name == "Общее" {
			return -1
		}
		if name == "Корзина" {
			return 1000000
		}
		if i, ok := ranks[name]; ok {
			return i
		}
		return 999999
	}
	sort.SliceStable(state.Nodes, func(i, j int) bool { return rank(state.Nodes[i].Path) < rank(state.Nodes[j].Path) })
	order = nil
	for i := range state.Nodes {
		n := &state.Nodes[i]
		order = append(order, n.Path)
		if n.Path == "Корзина" {
			names := make(map[string]string, len(state.Trash))
			for _, item := range state.Trash {
				names["Корзина/"+item.ID] = filepath.Base(item.Original)
			}
			for j := range n.Children {
				if name, ok := names[n.Children[j].Path]; ok {
					n.Children[j].Name = name
				}
			}
		}
	}
	data, _ := json.MarshalIndent(workspaceConfigData{Version: 1, Nodes: state.Nodes, Order: order}, "", "  ")
	config := filepath.Join(root, workspaceConfig)
	old, e := readWorkspaceData(config)
	if e != nil && !os.IsNotExist(e) {
		return state, e
	}
	if !repair {
		var previous workspaceConfigData
		if e != nil || json.Unmarshal(old, &previous) != nil || previous.Version != 1 || previous.Nodes == nil {
			return state, errors.New("RECOVER: config.stroka.json отсутствует или поврежден")
		}
	}
	if !bytes.Equal(old, data) {
		if e = (Local{}).Write(config, data); e != nil {
			return state, e
		}
	}
	return state, nil
}
func reservedWorkspacePath(rel string) bool {
	return rel == "" || rel == "." || rel == workspaceConfig || rel == "Корзина" || strings.HasPrefix(rel, "Корзина/") || strings.HasPrefix(rel, ".stroka-")
}
func (w *Workspace) Change(root, action, rel, name string) (domain.Workspace, error) {
	if w.isPlain(root) {
		return w.changeEntry(root, action, rel, name)
	}
	switch action {
	case "file", "copy", "directory", "md", "puml", "stroka":
		return w.changeEntry(root, action, rel, name)
	case "move", "rename":
		// Только объектам внутренней корзины нужны прежние имена и метаданные.
		if !strings.HasPrefix(rel, "Корзина/") {
			return w.changeEntry(root, action, rel, name)
		}
	}
	empty := domain.Workspace{}
	rel = filepath.ToSlash(filepath.Clean(filepath.FromSlash(rel)))
	path, e := workspacePath(root, rel)
	if e != nil {
		return empty, e
	}
	if action == "reorder" {
		if rel == "Общее" || rel == "Корзина" || strings.Contains(rel, "/") || rel == "." {
			return empty, errors.New("этот каталог нельзя переставлять")
		}
		info, err := os.Stat(path)
		if err != nil || !info.IsDir() {
			return empty, errors.New("нужен корневой каталог")
		}
		state, err := w.Refresh(root)
		if err != nil {
			return empty, err
		}
		order := []string{}
		found := false
		for _, n := range state.Nodes {
			if n.Path == rel {
				continue
			}
			if n.Path == name {
				order = append(order, rel)
				found = true
			}
			order = append(order, n.Path)
		}
		if !found || name == "Общее" {
			return empty, errors.New("недопустимое место вставки")
		}
		data, _ := json.MarshalIndent(workspaceConfigData{Version: 1, Nodes: state.Nodes, Order: order}, "", "  ")
		if err = (Local{}).Write(filepath.Join(root, workspaceConfig), data); err != nil {
			return empty, err
		}
	} else if action == "rename" || action == "move" {
		if reservedWorkspacePath(rel) && !strings.HasPrefix(rel, "Корзина/") || rel == "Общее" {
			return empty, errors.New("служебный каталог защищен")
		}
		destination := name
		if action == "rename" {
			if e = validWorkspaceName(name); e != nil {
				return empty, e
			}
			destination = filepath.ToSlash(filepath.Join(filepath.Dir(rel), name))
		} else {
			if _, err := entryPath(root, name, false); err != nil {
				return empty, err
			}
			base := moveName(root, rel)
			destination = filepath.ToSlash(filepath.Join(name, base))
		}
		if strings.HasPrefix(destination, rel+"/") || destination == rel {
			return empty, errors.New("нельзя перемещать каталог в себя")
		}
		if (reservedWorkspacePath(destination) && !(action == "rename" && strings.HasPrefix(rel, "Корзина/") && strings.HasPrefix(destination, "Корзина/"))) || destination == "Общее" {
			return empty, errors.New("недопустимое назначение")
		}
		target, err := workspacePath(root, destination)
		if err != nil {
			return empty, err
		}
		if err = moveExclusive(path, target); err != nil {
			return empty, err
		}
		if strings.HasPrefix(rel, "Корзина/") {
			meta := filepath.Join(root, "Корзина", ".stroka-trash-"+strings.Split(rel, "/")[1])
			if action == "rename" && strings.Count(rel, "/") == 1 {
				data, err := readWorkspaceData(meta)
				var item domain.TrashEntry
				if err == nil && json.Unmarshal(data, &item) == nil {
					item.ID = name
					item.Original = filepath.ToSlash(filepath.Join(filepath.Dir(item.Original), name))
					data, _ = json.Marshal(item)
					if err = (Local{}).Write(filepath.Join(root, "Корзина", ".stroka-trash-"+name), data); err != nil {
						return w.afterChange(root)
					}
				}
			}
			if action == "move" || strings.Count(rel, "/") == 1 {
				os.Remove(meta)
			}
		}
	} else if action == "purge" {
		if !strings.HasPrefix(rel, "Корзина/") {
			return empty, errors.New("окончательное удаление доступно только в корзине")
		}
		if e = os.RemoveAll(path); e != nil {
			return empty, e
		}
		if strings.Count(rel, "/") == 1 {
			os.Remove(filepath.Join(root, "Корзина", ".stroka-trash-"+filepath.Base(rel)))
		}
	} else if action == "trash" {
		if reservedWorkspacePath(filepath.ToSlash(rel)) || rel == "Общее" {
			return empty, errors.New("служебный каталог нельзя удалить")
		}
		if e = trashManaged(root, rel, path); e != nil {
			return empty, e
		}
	} else if action == "restore-node" {
		if !strings.HasPrefix(rel, "Корзина/") {
			return empty, errors.New("объект вне корзины")
		}
		parts := strings.SplitN(strings.TrimPrefix(rel, "Корзина/"), "/", 2)
		snapshot, err := w.Refresh(root)
		if err != nil {
			return empty, err
		}
		var item *domain.TrashEntry
		for i := range snapshot.Trash {
			if snapshot.Trash[i].ID == parts[0] {
				item = &snapshot.Trash[i]
				break
			}
		}
		if item == nil {
			return empty, errors.New("сведения восстановления отсутствуют или устарели")
		}
		destination := item.Original
		if len(parts) == 2 {
			destination = filepath.ToSlash(filepath.Join(destination, parts[1]))
		}
		target, err := workspacePath(root, destination)
		if err != nil {
			return empty, err
		}
		if reservedWorkspacePath(destination) || destination == "Общее" {
			return empty, errors.New("недопустимый путь восстановления")
		}
		if err = os.MkdirAll(filepath.Dir(target), 0700); err != nil {
			return empty, err
		}
		if err = moveExclusive(path, target); err != nil {
			return empty, err
		}
		if len(parts) == 1 {
			os.Remove(filepath.Join(root, "Корзина", ".stroka-trash-"+parts[0]))
		}
	} else if action == "restore" {
		if e = validWorkspaceName(rel); e != nil {
			return empty, e
		}
		meta, e := workspacePath(root, filepath.Join("Корзина", ".stroka-trash-"+rel))
		if e != nil {
			return empty, e
		}
		data, e := readWorkspaceData(meta)
		if e != nil {
			return empty, e
		}
		var item domain.TrashEntry
		if e = json.Unmarshal(data, &item); e != nil {
			return empty, e
		}
		snapshot, err := w.Refresh(root)
		if err != nil {
			return empty, err
		}
		valid := false
		for _, candidate := range snapshot.Trash {
			if candidate.ID == rel {
				valid = true
			}
		}
		if !valid {
			return empty, errors.New("сведения восстановления отсутствуют или устарели; переместите объект вручную")
		}
		destination := item.Original
		if name != "" {
			if e = validWorkspaceName(name); e != nil {
				return empty, e
			}
			destination = filepath.Join(filepath.Dir(destination), name)
		}
		if reservedWorkspacePath(filepath.ToSlash(destination)) {
			return empty, errors.New("недопустимый путь восстановления")
		}
		target, e := workspacePath(root, destination)
		if e != nil {
			return empty, e
		}
		if _, e = os.Lstat(target); !os.IsNotExist(e) {
			return empty, errors.New("CONFLICT: имя уже занято; выберите другое имя или отмените")
		}
		source, e := workspacePath(root, filepath.Join("Корзина", rel))
		if e != nil {
			return empty, e
		}
		if e = os.MkdirAll(filepath.Dir(target), 0700); e != nil {
			return empty, e
		}
		if e = moveExclusive(source, target); e != nil {
			if os.IsExist(e) {
				return empty, errors.New("CONFLICT: имя уже занято; выберите другое имя или отмените")
			}
			return empty, e
		}
		if e = os.Remove(meta); e != nil {
			return empty, e
		}
	} else {
		return empty, errors.New("неизвестная операция пространства")
	}
	return w.afterChange(root)
}

// В корзине имя на диске является идентификатором. При ручном переносе
// берём прежнее имя только из подходящей записи восстановления.
func moveName(root, rel string) string {
	base := filepath.Base(rel)
	if strings.HasPrefix(rel, "Корзина/") && strings.Count(rel, "/") == 1 {
		data, err := readWorkspaceData(filepath.Join(root, "Корзина", ".stroka-trash-"+base))
		var item domain.TrashEntry
		if err == nil && json.Unmarshal(data, &item) == nil && item.ID == base {
			candidate := filepath.Base(item.Original)
			if validWorkspaceName(candidate) == nil {
				base = candidate
			}
		}
	}
	return base
}

func trashManaged(root, rel, path string) error {
	info, e := os.Lstat(path)
	if e != nil {
		return e
	}
	if !info.IsDir() && !info.Mode().IsRegular() {
		return errors.New("нужен обычный файл или каталог без ссылки")
	}
	trash, e := workspacePath(root, "Корзина")
	if e != nil {
		return e
	}
	if e = os.MkdirAll(trash, 0700); e != nil {
		return e
	}
	id := fmt.Sprint(time.Now().UnixNano())
	target := filepath.Join(trash, id)
	item := domain.TrashEntry{ID: id, Original: filepath.ToSlash(rel), Size: info.Size(), Modified: info.ModTime().UnixNano()}
	data, _ := json.Marshal(item)
	meta := filepath.Join(trash, ".stroka-trash-"+id)
	if e = (Local{}).CreateFile(meta); e != nil {
		return e
	}
	if e = (Local{}).Write(meta, data); e != nil {
		os.Remove(meta)
		return e
	}
	if e = moveExclusive(path, target); e != nil {
		os.Remove(meta)
		return e
	}
	return nil
}

func (w *Workspace) Import(root, source, parent, name string, move bool) (domain.Workspace, error) {
	empty := domain.Workspace{}
	if _, err := entryPath(root, parent, w.isPlain(root)); err != nil {
		return empty, err
	}
	dir, e := openWorkspaceRoot(root)
	if e != nil {
		return empty, e
	}
	defer dir.Close()
	if e = w.importFile(dir, source, parent, name, move); e != nil {
		return empty, e
	}
	if w.isPlain(root) {
		w.expandParents(parent)
	}
	return w.afterChange(root)
}

// Один и тот же импорт обслуживает вкладку и перенос файлов из ОС.
// У внешнего перетаскивания нет права удалять исходник.
func (w *Workspace) importFile(dir *os.Root, source, parent, name string, move bool) error {
	root := dir.Name()
	// При копировании под исходным именем в подключённую папку сохраняем
	// допустимые в Unix символы, например вопросительный знак. Для нового
	// имени и управляемого пространства остаются правила переносимых имён.
	var nameErr error
	if w.isPlain(root) {
		nameErr = checkFileName(name, os.PathSeparator != '/' || name != filepath.Base(source) || move)
	} else {
		nameErr = validWorkspaceName(name)
	}
	if nameErr != nil {
		return nameErr
	}
	target := filepath.Join(parent, name)
	if protectedEntryTarget(target, w.isPlain(root)) {
		return errors.New("служебный каталог защищён")
	}
	if !filepath.IsAbs(source) {
		return errors.New("исходный файл должен иметь абсолютный путь")
	}
	sourceInfo, e := os.Lstat(source)
	if e != nil {
		return e
	}
	if !sourceInfo.Mode().IsRegular() {
		return errors.New("исходник должен быть обычным файлом без ссылки")
	}
	real, e := filepath.EvalSymlinks(source)
	if e != nil {
		return e
	}
	rel, e := filepath.Rel(root, real)
	if e == nil && rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return errors.New("файл уже находится в пространстве")
	}
	input, e := os.OpenFile(source, os.O_RDONLY|copyOpenFlags, 0)
	if e != nil {
		return e
	}
	defer input.Close()
	info, e := input.Stat()
	if e != nil || !info.Mode().IsRegular() || !os.SameFile(info, sourceInfo) {
		return errors.New("нужен обычный файл")
	}
	output, e := dir.OpenFile(target, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if os.IsExist(e) {
		return errors.New("CONFLICT: имя уже занято; выберите другое имя или отмените")
	}
	if e != nil {
		return e
	}
	n, e := io.Copy(output, io.LimitReader(input, info.Size()+1))
	if e == nil && n != info.Size() {
		e = errors.New("размер исходного файла изменился во время импорта")
	}
	if e == nil {
		e = output.Sync()
	}
	closeErr := output.Close()
	if e == nil {
		e = closeErr
	}
	if e != nil {
		dir.Remove(target)
		return e
	}
	if move {
		current, err := os.Lstat(source)
		if err != nil || !os.SameFile(info, current) || info.Size() != current.Size() || !info.ModTime().Equal(current.ModTime()) {
			return errors.New("копия создана, исходник изменился и не был удалён")
		}
		if e = os.Remove(source); e != nil {
			return fmt.Errorf("копия создана, исходник не удален: %w", e)
		}
	}
	return nil
}

// Ошибка обновления метаданных не отменяет уже выполненную операцию диска.
// Возвращаем снимок с предупреждением, чтобы UI обновил пути вкладок и не
// повторял перенос исходника, который уже оказался в пространстве.
func (w *Workspace) afterChange(root string) (domain.Workspace, error) {
	state, e := w.Refresh(root)
	if e != nil {
		state.Warning = "Операция выполнена, но структура не обновлена: " + e.Error()
		return state, nil
	}
	return state, nil
}
