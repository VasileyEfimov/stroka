package files

import (
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"stroka/internal/domain"
	"stroka/internal/usecase"
	"sync"
	"testing"
)

func TestWorkspaceLifecycle(t *testing.T) {
	base := t.TempDir()
	root := filepath.Join(base, "space")
	store := &Workspace{Directory: filepath.Join(base, "settings")}
	w := usecase.NewWorkspaces(store)
	state, e := w.Open(root, true, false)
	if e != nil {
		t.Fatal(e)
	}
	if len(state.Nodes) != 4 {
		t.Fatalf("nodes: %+v", state.Nodes)
	}
	if _, e = w.Open(root, true, false); e == nil || !strings.HasPrefix(e.Error(), "EXISTS:") {
		t.Fatal("existing root accepted")
	}
	last, e := w.Last()
	if e != nil || last != root {
		t.Fatal(last, e)
	}
	for _, op := range [][3]string{{"directory", "Общее", "Подкаталог"}, {"md", "Общее/Подкаталог", "заметка"}, {"puml", "Общее", "схема"}} {
		if _, e = w.Change(op[0], op[1], op[2]); e != nil {
			t.Fatal(e)
		}
	}
	if e = os.WriteFile(filepath.Join(root, "Общее", "external.md"), []byte("external"), 0600); e != nil {
		t.Fatal(e)
	}
	if _, e = w.Refresh(); e != nil {
		t.Fatal(e)
	}
	data, _ := os.ReadFile(filepath.Join(root, workspaceConfig))
	if !strings.Contains(string(data), "external.md") {
		t.Fatal("external not reconciled")
	}
	state, e = w.Change("trash", "Общее/Подкаталог", "")
	if e != nil || len(state.Trash) != 1 {
		t.Fatal(state, e)
	}
	id := state.Trash[0].ID
	if _, e = os.Stat(filepath.Join(root, "Общее", "Подкаталог")); !os.IsNotExist(e) {
		t.Fatal("not removed")
	}
	if _, e = w.Change("directory", "Общее", "Подкаталог"); e != nil {
		t.Fatal(e)
	}
	if _, e = w.Change("restore", id, ""); e == nil || !strings.Contains(e.Error(), "CONFLICT:") {
		t.Fatal(e)
	}
	if _, e = w.Change("restore", id, "Восстановлено"); e != nil {
		t.Fatal(e)
	}
	if _, e = os.Stat(filepath.Join(root, "Общее", "Восстановлено", "заметка.md")); e != nil {
		t.Fatal(e)
	}
	source := filepath.Join(base, "outside.md")
	os.WriteFile(source, []byte("text"), 0600)
	if _, e = w.Import(source, "Личное", "copy.md", false); e != nil {
		t.Fatal(e)
	}
	if _, e = os.Stat(source); e != nil {
		t.Fatal("copy removed source")
	}
	if _, e = w.Import(source, "Личное", "copy.md", true); e == nil {
		t.Fatal("conflict accepted")
	}
	if _, e = w.Import(source, "Работа", "moved.md", true); e != nil {
		t.Fatal(e)
	}
	if _, e = os.Stat(source); !os.IsNotExist(e) {
		t.Fatal("source remains")
	}
}
func TestWorkspaceRecoveryAndBoundaries(t *testing.T) {
	base := t.TempDir()
	root := filepath.Join(base, "existing")
	os.Mkdir(root, 0700)
	os.WriteFile(filepath.Join(root, "note.md"), []byte("original"), 0600)
	store := &Workspace{Directory: filepath.Join(base, "settings")}
	w := usecase.NewWorkspaces(store)
	if _, e := w.Open(root, false, false); e == nil || !strings.Contains(e.Error(), "RECOVER:") {
		t.Fatal(e)
	}
	if _, e := os.Stat(filepath.Join(root, workspaceConfig)); !os.IsNotExist(e) {
		t.Fatal("unexpected write")
	}
	if _, e := w.Open(root, false, true); e != nil {
		t.Fatal(e)
	}
	os.WriteFile(filepath.Join(root, workspaceConfig), []byte("broken"), 0600)
	if _, e := w.Refresh(); e == nil {
		t.Fatal("damaged config overwritten without consent")
	}
	if _, e := w.Open(root, false, true); e != nil {
		t.Fatal(e)
	}
	backups, _ := filepath.Glob(filepath.Join(root, workspaceConfig+".bak-*"))
	if len(backups) != 1 {
		t.Fatal(backups)
	}
	b, _ := os.ReadFile(backups[0])
	if string(b) != "broken" {
		t.Fatal(string(b))
	}
	outside := filepath.Join(base, "outside")
	os.Mkdir(outside, 0700)
	if e := os.Symlink(outside, filepath.Join(root, "link")); e != nil {
		t.Fatal(e)
	}
	for _, rel := range []string{"../outside", "link", "/absolute"} {
		if _, e := w.Change("md", rel, "escape"); e == nil {
			t.Fatal("unsafe path accepted", rel)
		}
	}
	for _, rel := range []string{".", "Корзина", "x/../config.stroka.json"} {
		if _, e := w.Change("trash", rel, ""); e == nil {
			t.Fatal("protected path accepted", rel)
		}
	}
	if _, e := os.Stat(filepath.Join(outside, "escape.md")); !os.IsNotExist(e) {
		t.Fatal("escaped")
	}
}
func TestWorkspaceConcurrentCreate(t *testing.T) {
	base := t.TempDir()
	w := usecase.NewWorkspaces(&Workspace{Directory: filepath.Join(base, "settings")})
	root := filepath.Join(base, "space")
	if _, e := w.Open(root, true, false); e != nil {
		t.Fatal(e)
	}
	var group sync.WaitGroup
	var mu sync.Mutex
	success := 0
	for i := 0; i < 8; i++ {
		group.Add(1)
		go func() {
			defer group.Done()
			_, e := w.Change("md", "Общее", "same")
			if e == nil {
				mu.Lock()
				success++
				mu.Unlock()
			}
		}()
	}
	group.Wait()
	if success != 1 {
		t.Fatal(success)
	}
	if _, e := w.Open(filepath.Join(base, "missing"), false, false); e == nil {
		t.Fatal("missing opened")
	}
	last, _ := w.Last()
	if last != root {
		t.Fatal("failed load changed last")
	}
}

// Проверяем реальные операции диска: порядок переживает повторное открытие,
// защищенные каталоги неизменяемы, переносы не заменяют чужие файлы.
func TestWorkspaceInteractions(t *testing.T) {
	base := t.TempDir()
	root := filepath.Join(base, "space")
	w := usecase.NewWorkspaces(&Workspace{Directory: filepath.Join(base, "settings")})
	state, err := w.Open(root, true, false)
	if err != nil {
		t.Fatal(err)
	}
	names := func(s domain.Workspace) string {
		var names []string
		for _, n := range s.Nodes {
			names = append(names, n.Name)
		}
		return strings.Join(names, ",")
	}
	if names(state) != "Общее,Личное,Работа,Корзина" {
		t.Fatal(names(state))
	}
	state, err = w.Change("reorder", "Работа", "Личное")
	if err != nil {
		t.Fatal(err)
	}
	state, err = w.Open(root, false, false)
	if err != nil || names(state) != "Общее,Работа,Личное,Корзина" {
		t.Fatal(state, err)
	}
	for _, action := range []string{"trash", "rename", "move", "reorder", "purge"} {
		for _, name := range []string{"Общее", "Корзина"} {
			if _, err = w.Change(action, name, "Личное"); err == nil {
				t.Fatalf("%s %s разрешено", action, name)
			}
		}
	}
	if _, err = w.Change("md", "Личное", "note"); err != nil {
		t.Fatal(err)
	}
	if _, err = w.Change("move", "Личное/note.md", ""); err != nil {
		t.Fatal(err)
	}
	if _, err = w.Change("move", "note.md", "Работа"); err != nil {
		t.Fatal(err)
	}
	if _, err = w.Change("rename", "Работа/note.md", "renamed.md"); err != nil {
		t.Fatal(err)
	}
	state, err = w.Change("trash", "Работа/renamed.md", "")
	if err != nil {
		t.Fatal(err)
	}
	id := state.Trash[0].ID
	if _, err = w.Change("move", "Корзина/"+id, "Личное"); err != nil {
		t.Fatal(err)
	}
	if _, err = os.Stat(filepath.Join(root, "Личное", "renamed.md")); err != nil {
		t.Fatal(err)
	}
	if _, err = w.Change("directory", "", "develop"); err != nil {
		t.Fatal(err)
	}
	state, err = w.Change("trash", "develop", "")
	if err != nil {
		t.Fatal(err)
	}
	id = state.Trash[0].ID
	for _, n := range state.Nodes {
		if n.Name == "Корзина" && n.Children[0].Name != "develop" {
			t.Fatal(n)
		}
	}
	// Потерянные сведения не мешают ручному переносу и окончательному удалению.
	if err = os.Remove(filepath.Join(root, "Корзина", ".stroka-trash-"+id)); err != nil {
		t.Fatal(err)
	}
	if _, err = w.Change("restore", id, ""); err == nil {
		t.Fatal("восстановление без метаданных")
	}
	if _, err = w.Change("purge", "Корзина/"+id, ""); err != nil {
		t.Fatal(err)
	}
	if _, err = os.Stat(filepath.Join(root, "Корзина", id)); !os.IsNotExist(err) {
		t.Fatal(err)
	}
}

// Непригодные сведения восстановления не блокируют остальное пространство;
// вложенный объект возвращается по прежнему пути без замены занятого назначения.
func TestWorkspaceTrashMetadataAndNestedRestore(t *testing.T) {
	base := t.TempDir()
	root := filepath.Join(base, "space")
	w := usecase.NewWorkspaces(&Workspace{Directory: filepath.Join(base, "settings")})
	if _, err := w.Open(root, true, false); err != nil {
		t.Fatal(err)
	}
	if _, err := w.Change("directory", "Общее", "folder"); err != nil {
		t.Fatal(err)
	}
	if _, err := w.Change("md", "Общее/folder", "note"); err != nil {
		t.Fatal(err)
	}
	state, err := w.Change("trash", "Общее/folder", "")
	if err != nil {
		t.Fatal(err)
	}
	id := state.Trash[0].ID
	if _, err = w.Change("restore-node", "Корзина/"+id+"/note.md", ""); err != nil {
		t.Fatal(err)
	}
	if _, err = os.Stat(filepath.Join(root, "Общее", "folder", "note.md")); err != nil {
		t.Fatal(err)
	}
	if _, err = w.Change("purge", "Корзина/"+id, ""); err != nil {
		t.Fatal(err)
	}
	state, err = w.Change("trash", "Общее/folder/note.md", "")
	if err != nil {
		t.Fatal(err)
	}
	id = state.Trash[0].ID
	if err = os.WriteFile(filepath.Join(root, "Корзина", id), []byte("внешняя замена"), 0600); err != nil {
		t.Fatal(err)
	}
	state, err = w.Refresh()
	if err != nil || len(state.Trash) != 0 {
		t.Fatal(state, err)
	}
	if _, err = w.Change("restore-node", "Корзина/"+id, ""); err == nil {
		t.Fatal("устаревшие сведения приняты")
	}
	if _, err = w.Change("move", "Корзина/"+id, "Личное"); err != nil {
		t.Fatal(err)
	}
	if _, err = os.Stat(filepath.Join(root, "Личное", "note.md")); err != nil {
		t.Fatal(err)
	}
	state, err = w.Change("trash", "Личное/note.md", "")
	if err != nil {
		t.Fatal(err)
	}
	id = state.Trash[0].ID
	if _, err = w.Change("rename", "Корзина/"+id, "new.md"); err != nil {
		t.Fatal(err)
	}
	if _, err = w.Change("restore-node", "Корзина/new.md", ""); err != nil {
		t.Fatal(err)
	}
	if _, err = os.Stat(filepath.Join(root, "Личное", "new.md")); err != nil {
		t.Fatal(err)
	}
	if _, err = w.Change("move", "Личное/new.md", "Общее/.."); err == nil {
		t.Fatal("обход запрета корня")
	}
}

func TestWorkspaceRegistry(t *testing.T) {
	base := t.TempDir()
	settings := filepath.Join(base, "settings")
	newSession := func() *usecase.Workspaces {
		return usecase.NewWorkspaces(&Workspace{Directory: settings})
	}
	w := newSession()
	legacy, err := w.Open(filepath.Join(base, "space"), true, false)
	if err != nil {
		t.Fatal(err)
	}
	// Прежняя версия сохраняла только одну строку с абсолютным путём.
	old, _ := json.Marshal(legacy.Root)
	if err = os.WriteFile(filepath.Join(settings, "workspace.json"), old, 0600); err != nil {
		t.Fatal(err)
	}
	w = newSession()
	if paths, err := w.List(); err != nil || !slices.Equal(paths, []string{legacy.Root}) {
		t.Fatal(paths, err)
	}
	if entries, err := w.Entries(); err != nil || !slices.Equal(entries, []domain.WorkspaceEntry{{Root: legacy.Root}}) {
		t.Fatal(entries, err)
	}
	if last, err := w.Last(); err != nil || last != legacy.Root {
		t.Fatal(last, err)
	}
	project := filepath.Join(base, "project")
	if err = os.Mkdir(project, 0700); err != nil {
		t.Fatal(err)
	}
	for _, root := range []string{project, project + string(filepath.Separator)} {
		if state, err := w.Attach(root); err != nil || !state.Plain {
			t.Fatal(state, err)
		}
	}
	if entries, err := os.ReadDir(project); err != nil || len(entries) != 0 {
		t.Fatalf("посторонние записи при подключении: %v %v", entries, err)
	}
	w = newSession()
	if entries, err := w.Entries(); err != nil || !slices.Equal(entries, []domain.WorkspaceEntry{{Root: legacy.Root}, {Root: project, Plain: true}}) {
		t.Fatal(entries, err)
	}
	if paths, err := w.List(); err != nil || !slices.Equal(paths, []string{legacy.Root, project}) {
		t.Fatal(paths, err)
	}
	last, err := w.Last()
	if err != nil || last != project {
		t.Fatal(last, err)
	}
	if state, err := w.Open(last, false, false); err != nil || !state.Plain {
		t.Fatal(state, err)
	}
	if _, err := w.Forget(project); err == nil {
		t.Fatal("исключён активный каталог")
	}
	if state, err := w.Open(legacy.Root, false, false); err != nil || state.Plain || len(state.Nodes) != 4 {
		t.Fatal(state, err)
	}
	if err = os.Rename(project, project+"-moved"); err != nil {
		t.Fatal(err)
	}
	if _, err := w.Open(project, false, false); err == nil {
		t.Fatal("открыт отсутствующий каталог")
	}
	if state, err := w.Refresh(); err != nil || state.Root != legacy.Root || state.Plain {
		t.Fatal("потерян прежний выбор", state, err)
	}
	if paths, err := w.Forget(project); err != nil || !slices.Equal(paths, []string{legacy.Root}) {
		t.Fatal(paths, err)
	}
	// После перезапуска можно исключить недоступный последний каталог.
	if paths, err := newSession().Forget(legacy.Root); err != nil || len(paths) != 0 {
		t.Fatal(paths, err)
	}
	if last, err := newSession().Last(); err != nil || last != "" {
		t.Fatal(last, err)
	}
	if _, err := os.Stat(filepath.Join(legacy.Root, workspaceConfig)); err != nil {
		t.Fatalf("исключение из списка затронуло данные: %v", err)
	}
}

func TestWorkspacePlainTree(t *testing.T) {
	root := t.TempDir()
	w := usecase.NewWorkspaces(&Workspace{Directory: t.TempDir()})
	if err := os.MkdirAll(filepath.Join(root, "src/pkg"), 0700); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{".env", ".stroka-data", "src/pkg/code.go", workspaceConfig} {
		if err := os.WriteFile(filepath.Join(root, name), []byte("данные"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	state, err := w.Attach(root)
	if err != nil || !state.Plain || len(state.Nodes) != 4 || state.Nodes[0].Name != "src" {
		t.Fatal(state, err)
	}
	find := func(nodes []domain.WorkspaceNode, path string) domain.WorkspaceNode {
		t.Helper()
		for _, node := range nodes {
			if node.Path == path {
				return node
			}
		}
		t.Fatalf("отсутствует %s в %+v", path, nodes)
		return domain.WorkspaceNode{}
	}
	if src := find(state.Nodes, "src"); src.Expanded || len(src.Children) > 0 {
		t.Fatal("преждевременный обход", src)
	}
	for _, rel := range []string{".env", ".stroka-data", workspaceConfig} {
		if path, err := w.FilePath(rel); err != nil || path != filepath.Join(root, rel) {
			t.Fatal(path, err)
		}
	}
	state, err = w.Expand("src", true)
	if err != nil {
		t.Fatal(err)
	}
	src := find(state.Nodes, "src")
	if pkg := find(src.Children, "src/pkg"); !src.Expanded || pkg.Expanded || len(pkg.Children) > 0 {
		t.Fatal("раскрылась лишняя ветка", src)
	}
	if _, err = w.Expand("src/pkg", true); err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(filepath.Join(root, "src/pkg/new.bin"), []byte{0, 255}, 0600); err != nil {
		t.Fatal(err)
	}
	state, err = w.Refresh()
	if err != nil || len(find(find(state.Nodes, "src").Children, "src/pkg").Children) != 2 {
		t.Fatal(state, err)
	}
	state, err = w.Change("rename", "src", "app")
	if err != nil || !find(find(state.Nodes, "app").Children, "app/pkg").Expanded {
		t.Fatal("не сохранилось раскрытие", state, err)
	}
	state, err = w.Expand("app", false)
	if err != nil || len(find(state.Nodes, "app").Children) > 0 {
		t.Fatal(state, err)
	}
	if data, err := os.ReadFile(filepath.Join(root, workspaceConfig)); err != nil || string(data) != "данные" {
		t.Fatal("заменён посторонний конфиг", err)
	}
}

func TestWorkspacePlainBlocked(t *testing.T) {
	root := t.TempDir()
	w := usecase.NewWorkspaces(&Workspace{Directory: t.TempDir()})
	dir := filepath.Join(root, "sub")
	if err := os.Mkdir(dir, 0700); err != nil {
		t.Fatal(err)
	}
	if _, err := w.Attach(root); err != nil {
		t.Fatal(err)
	}
	if _, err := w.Expand("sub", true); err != nil {
		t.Fatal(err)
	}
	// Другой процесс заменил каталог ссылкой после построения снимка.
	if err := os.Rename(dir, filepath.Join(root, "renamed")); err != nil {
		t.Fatal(err)
	}
	outside := t.TempDir()
	if err := os.WriteFile(filepath.Join(outside, "file"), nil, 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(outside, dir); err != nil {
		t.Skip(err)
	}
	state, err := w.Refresh()
	if err != nil || len(state.Nodes) != 2 || !state.Nodes[1].Blocked || len(state.Nodes[1].Children) != 0 {
		t.Fatal(state, err)
	}
	for _, rel := range []string{"sub", "sub/file", "../file", outside} {
		if _, err := w.Expand(rel, true); err == nil {
			t.Fatal("раскрытие запрещённого пути", rel)
		}
		if _, err := w.FilePath(rel); err == nil {
			t.Fatal("открытие запрещённого пути", rel)
		}
	}
}

func TestWorkspaceRootImportAndFilePath(t *testing.T) {
	for _, plain := range []bool{false, true} {
		w, root := entryWorkspace(t, plain)
		source := filepath.Join(t.TempDir(), "sample")
		if err := os.WriteFile(source, []byte("текст"), 0600); err != nil {
			t.Fatal(err)
		}
		if _, err := w.Import(source, "", "sample", false); err != nil {
			t.Fatal(err)
		}
		if path, err := w.FilePath("sample"); err != nil || path != filepath.Join(root, "sample") {
			t.Fatal(path, err)
		}
		if !plain {
			state, err := w.Change("trash", "sample", "")
			if err != nil || len(state.Trash) != 1 {
				t.Fatal(state, err)
			}
			for _, rel := range []string{workspaceConfig, "Корзина/" + state.Trash[0].ID} {
				if _, err = w.FilePath(rel); err == nil {
					t.Fatal("служебный путь доступен", rel)
				}
			}
		}
	}
}

func TestWorkspacePlainUnavailableBranch(t *testing.T) {
	w, root := entryWorkspace(t, true)
	sub := filepath.Join(root, "sub")
	if err := os.Mkdir(sub, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "file"), nil, 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(sub, 0); err != nil {
		t.Fatal(err)
	}
	defer os.Chmod(sub, 0700)
	if _, err := os.ReadDir(sub); err == nil {
		t.Skip("процессу доступен каталог без прав чтения")
	}
	if state, err := w.Refresh(); err != nil || state.Warning != "" {
		t.Fatal("закрытая ветка не должна читаться", state, err)
	}
	state, err := w.Expand("sub", true)
	if err != nil || state.Warning == "" || len(state.Nodes) != 2 || state.Nodes[0].Name != "sub" || !state.Nodes[0].Blocked || state.Nodes[0].Warning == "" {
		t.Fatal("нет предупреждения о недоступной ветке", state, err)
	}
	if _, err := w.FilePath("file"); err != nil {
		t.Fatal(err)
	}
}

func TestWorkspaceConcurrentAttach(t *testing.T) {
	settings := t.TempDir()
	w := usecase.NewWorkspaces(&Workspace{Directory: settings})
	roots := []string{t.TempDir(), t.TempDir(), t.TempDir()}
	var group sync.WaitGroup
	for i := 0; i < 9; i++ {
		group.Go(func() {
			if _, err := w.Attach(roots[i%len(roots)]); err != nil {
				t.Error(err)
			}
			if _, err := w.List(); err != nil {
				t.Error(err)
			}
		})
	}
	group.Wait()
	got, err := w.List()
	slices.Sort(got)
	slices.Sort(roots)
	if err != nil || !slices.Equal(got, roots) {
		t.Fatal(got, err)
	}
	last, err := w.Last()
	if err != nil || !slices.Contains(roots, last) {
		t.Fatal(last, err)
	}
	// Ошибка чтения настроек не должна терять прежний корень и список.
	config := filepath.Join(settings, "workspace.json")
	if err = os.WriteFile(config, []byte("{"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err = w.Attach(t.TempDir()); err == nil {
		t.Fatal("перезаписан повреждённый реестр")
	}
	if state, err := w.Refresh(); err != nil || state.Root != last || !state.Plain {
		t.Fatal(state, err)
	}
}

// Две обычные папки с одинаковой структурой не разделяют состояние.
// Новый экземпляр хранилища имитирует запуск с тем же каталогом настроек.
func TestWorkspaceTreeAcrossRootsAndRestart(t *testing.T) {
	settings, first, second := t.TempDir(), t.TempDir(), t.TempDir()
	start := func() *usecase.Workspaces {
		return usecase.NewWorkspaces(&Workspace{Directory: settings})
	}
	for _, root := range []string{first, second} {
		for _, path := range []string{"src/pkg/deep", "lib/other"} {
			if err := os.MkdirAll(filepath.Join(root, path), 0700); err != nil {
				t.Fatal(err)
			}
		}
	}
	w := start()
	check := func(root string, want ...string) {
		t.Helper()
		state, err := w.Open(root, false, false)
		if err != nil {
			t.Fatal(err)
		}
		var got []string
		var visit func([]domain.WorkspaceNode)
		visit = func(nodes []domain.WorkspaceNode) {
			for _, node := range nodes {
				if node.Expanded {
					got = append(got, node.Path)
					visit(node.Children)
				} else if len(node.Children) != 0 {
					t.Fatalf("прочитан свёрнутый каталог %s", node.Path)
				}
			}
		}
		visit(state.Nodes)
		if !slices.Equal(got, want) {
			t.Fatalf("%s: раскрыто %v, ожидается %v", root, got, want)
		}
	}
	for root, dir := range map[string]string{first: "src/pkg", second: "lib"} {
		if _, err := w.Attach(root); err != nil {
			t.Fatal(err)
		}
		if _, err := w.Expand(dir, true); err != nil {
			t.Fatal(err)
		}
	}
	check(first, "src", "src/pkg")
	check(second, "lib")
	w = start()
	check(second, "lib")
	check(first, "src", "src/pkg")
	if _, err := w.Change("rename", "src", "app"); err != nil {
		t.Fatal(err)
	}
	w = start()
	check(first, "app", "app/pkg")
	if _, err := w.Change("move", "app", "lib"); err != nil {
		t.Fatal(err)
	}
	w = start()
	check(first, "lib", "lib/app", "lib/app/pkg")
	if _, err := w.Expand("lib/app", false); err != nil {
		t.Fatal(err)
	}
	w = start()
	check(first, "lib")
	if _, err := w.Expand("lib", false); err != nil {
		t.Fatal(err)
	}
	w = start()
	check(first)
	if _, err := w.Forget(second); err != nil {
		t.Fatal(err)
	}
	state, err := w.Attach(second)
	if err != nil || len(state.Nodes) != 2 || state.Nodes[0].Expanded {
		t.Fatal("повторное подключение должно начинаться со свёрнутых папок", state, err)
	}
}

func TestWorkspaceTreePrunesMissingAndBlocked(t *testing.T) {
	settings, root := t.TempDir(), t.TempDir()
	for _, name := range []string{"a", "b", "c"} {
		if err := os.Mkdir(filepath.Join(root, name), 0700); err != nil {
			t.Fatal(err)
		}
	}
	store := &Workspace{Directory: settings}
	if _, err := store.Attach(root); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"a", "b", "c"} {
		if _, err := store.Expand(root, name, true); err != nil {
			t.Fatal(err)
		}
	}
	for _, name := range []string{"a", "b"} {
		if err := os.Remove(filepath.Join(root, name)); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.Symlink(t.TempDir(), filepath.Join(root, "b")); err != nil {
		t.Skip(err)
	}
	store = &Workspace{Directory: settings}
	state, err := store.Attach(root)
	if err != nil || len(state.Nodes) != 2 || !state.Nodes[0].Expanded || !state.Nodes[1].Blocked || state.Nodes[1].Expanded {
		t.Fatal("недоступная ветка повлияла на соседей", state, err)
	}
	if err = os.Mkdir(filepath.Join(root, "a"), 0700); err != nil {
		t.Fatal(err)
	}
	state, err = (&Workspace{Directory: settings}).Attach(root)
	if err != nil || state.Nodes[0].Expanded {
		t.Fatal("новый одноимённый каталог раскрыт по старым данным", state, err)
	}
}

func TestWorkspaceTreeRegistryRetry(t *testing.T) {
	settings, root := t.TempDir(), t.TempDir()
	w := usecase.NewWorkspaces(&Workspace{Directory: settings})
	if err := os.Mkdir(filepath.Join(root, "src"), 0700); err != nil {
		t.Fatal(err)
	}
	if _, err := w.Attach(root); err != nil {
		t.Fatal(err)
	}
	registry := filepath.Join(settings, "workspace.json")
	good, err := os.ReadFile(registry)
	if err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(registry, []byte("{"), 0600); err != nil {
		t.Fatal(err)
	}
	state, err := w.Expand("src", true)
	if err != nil || state.Warning == "" || !state.Nodes[0].Expanded {
		t.Fatal(state, err)
	}
	if err = os.WriteFile(registry, good, 0600); err != nil {
		t.Fatal(err)
	}
	if state, err = w.Refresh(); err != nil || state.Warning != "" {
		t.Fatal(state, err)
	}
	before, err := os.Stat(registry)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = w.Refresh(); err != nil {
		t.Fatal(err)
	}
	if after, err := os.Stat(registry); err != nil || !os.SameFile(before, after) {
		t.Fatal("неизменное дерево перезаписало настройки", err)
	}
	reopened := usecase.NewWorkspaces(&Workspace{Directory: settings})
	if state, err = reopened.Open(root, false, false); err != nil || !state.Nodes[0].Expanded {
		t.Fatal(state, err)
	}
}
