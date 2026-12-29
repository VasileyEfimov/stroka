package desktop

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"stroka/internal/infrastructure/files"
	"stroka/internal/usecase"
)

func windowApp(dir string, args ...string) *App {
	docs := usecase.NewDocuments(files.Local{})
	app := New(docs, usecase.NewSession(docs, &files.Session{Directory: dir}), nil)
	app.ConfigureWorkspaces(usecase.NewWorkspaces(&files.Workspace{Directory: dir}))
	app.ConfigureWorkspaceWindow(args)
	return app
}

func TestWorkspaceWindowCreate(t *testing.T) {
	dir := t.TempDir()
	parent := windowApp(dir)
	c := parent.Commands()
	first := t.TempDir()
	if err := os.Mkdir(filepath.Join(first, "src"), 0700); err != nil {
		t.Fatal(err)
	}
	plain, err := c.WorkspaceAttach(first)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = c.WorkspaceExpand("src", true); err != nil {
		t.Fatal(err)
	}
	var target string
	parent.openWindow = func(root string, primary bool) error {
		if primary {
			t.Fatal("второму окну передано управление настройками главного")
		}
		target = root
		return nil
	}
	path := filepath.Join(t.TempDir(), "Новый проект")
	entry, err := c.WorkspacePrepareWindow(path, true)
	if err != nil || entry.Plain || entry.Root != path {
		t.Fatal(entry, err)
	}
	for _, name := range []string{"Общее", "Личное", "Работа", "Корзина", "config.stroka.json"} {
		if _, err = os.Stat(filepath.Join(path, name)); err != nil {
			t.Fatal(err)
		}
	}
	if err = c.WorkspaceOpenWindow(entry.Root); err != nil || target != path {
		t.Fatal(target, err)
	}
	if last, e := c.WorkspaceLast(); e != nil || last != plain.Root {
		t.Fatal(last, e)
	}
	child := windowApp(dir, workspaceFlag, target).Commands()
	initial, err := child.WorkspaceLast()
	if err != nil || initial != entry.Root {
		t.Fatal(initial, err)
	}
	if opened, e := child.WorkspaceOpen(initial, false, false); e != nil || opened.Plain || len(opened.Nodes) != 4 {
		t.Fatal(opened, e)
	}
	if state, e := c.WorkspaceRefresh(); e != nil || state.Root != plain.Root || !state.Plain || len(state.Nodes) != 1 || !state.Nodes[0].Expanded {
		t.Fatal(state, e)
	}
}

func TestWorkspaceWindowExistingFolder(t *testing.T) {
	c := windowApp(t.TempDir()).Commands()
	path := t.TempDir()
	if _, err := c.WorkspacePrepareWindow(path, true); err == nil || !strings.HasPrefix(err.Error(), "EXISTS:") {
		t.Fatal(err)
	}
	if roots, err := c.WorkspaceList(); err != nil || len(roots) != 0 {
		t.Fatal(roots, err)
	}
	entry, err := c.WorkspacePrepareWindow(path, false)
	if err != nil || !entry.Plain || entry.Root != path {
		t.Fatal(entry, err)
	}
	if names, e := os.ReadDir(path); e != nil || len(names) != 0 {
		t.Fatal(names, e)
	}
	if last, e := c.WorkspaceLast(); e != nil || last != entry.Root {
		t.Fatal(last, e)
	}
}

func TestWorkspaceWindow(t *testing.T) {
	dir := t.TempDir()
	parent := windowApp(dir)
	c := parent.Commands()
	plain, err := c.WorkspaceAttach(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	managed, err := c.WorkspaceOpen(filepath.Join(t.TempDir(), "Схемы и код; $home"), true, false)
	if err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(managed.Root, "Работа", "one.md")
	if err = os.WriteFile(path, []byte("текст"), 0600); err != nil {
		t.Fatal(err)
	}
	if err = c.RememberWorkspaceSession(managed.Root, []string{path}, path); err != nil {
		t.Fatal(err)
	}
	if _, err = c.WorkspaceOpen(plain.Root, false, false); err != nil {
		t.Fatal(err)
	}
	var target string
	parent.openWindow = func(root string, _ bool) error { target = root; return nil }
	for _, root := range []string{"", "..", t.TempDir(), managed.Root + string(os.PathSeparator) + ".."} {
		if c.WorkspaceOpenWindow(root) == nil || target != "" {
			t.Fatal("допущен посторонний путь", root)
		}
	}
	if err = c.WorkspaceOpenWindow(managed.Root); err != nil || target != managed.Root {
		t.Fatal(target, err)
	}
	if last, e := c.WorkspaceLast(); e != nil || last != plain.Root {
		t.Fatal(last, e)
	}
	child := windowApp(dir, workspaceFlag, target).Commands()
	initial, err := child.WorkspaceLast()
	if err != nil || initial != managed.Root {
		t.Fatal(initial, err)
	}
	if opened, e := child.WorkspaceOpen(initial, false, false); e != nil || opened.Plain {
		t.Fatal(opened, e)
	}
	if state, e := child.RestoreWorkspaceSession(initial, true); e != nil || len(state.Documents) != 1 || state.ActivePath != path {
		t.Fatal(state, e)
	}
	if current, e := c.WorkspaceRefresh(); e != nil || current.Root != plain.Root || !current.Plain {
		t.Fatal(current, e)
	}
	if err = c.WorkspaceOpenWindow(plain.Root); err != nil || target != plain.Root {
		t.Fatal(target, err)
	}
	if root, e := windowApp(dir, workspaceFlag, target).Commands().WorkspaceLast(); e != nil || root != plain.Root {
		t.Fatal(root, e)
	}
	parent.openWindow = func(string, bool) error { return errors.New("ошибка запуска") }
	if c.WorkspaceOpenWindow(plain.Root) == nil {
		t.Fatal("потеряна ошибка запуска")
	}
	if _, err = c.WorkspaceForget(managed.Root); err != nil {
		t.Fatal(err)
	}
	if _, err = windowApp(dir, workspaceFlag, managed.Root).Commands().WorkspaceLast(); err == nil {
		t.Fatal("путь удалён из списка")
	}
}

func TestWorkspaceWindowSeparateSessions(t *testing.T) {
	dir := t.TempDir()
	first := windowApp(dir).Commands()
	old := filepath.Join(t.TempDir(), "old.md")
	if err := os.WriteFile(old, []byte("общая вкладка"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := first.RememberSession([]string{old}, old); err != nil {
		t.Fatal(err)
	}
	empty, err := first.WorkspaceAttach(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	next := windowApp(dir, workspaceFlag, empty.Root).Commands()
	if state, e := next.RestoreWorkspaceSession(empty.Root, true); e != nil || len(state.Documents) != 0 {
		t.Fatal("в новом окне появились чужие вкладки", state, e)
	}
	// Независимые экземпляры хранилищ читают и обновляют одни и те же файлы.
	const windows = 10
	base := t.TempDir()
	var group sync.WaitGroup
	for i := range windows {
		path := filepath.Join(base, fmt.Sprint(i))
		if err := os.MkdirAll(filepath.Join(path, "src"), 0700); err != nil {
			t.Fatal(err)
		}
		group.Go(func() {
			c := windowApp(dir).Commands()
			ws, e := c.WorkspaceAttach(path)
			if e != nil {
				t.Error(e)
				return
			}
			if _, e = c.WorkspaceExpand("src", true); e != nil {
				t.Error(e)
				return
			}
			file := filepath.Join(ws.Root, "file.md")
			if e = c.RememberWorkspaceSession(ws.Root, []string{file}, file); e != nil {
				t.Error(e)
			}
		})
	}
	group.Wait()
	entries, err := first.WorkspaceEntries()
	if err != nil || len(entries) != windows+1 {
		t.Fatal(len(entries), err)
	}
	state, err := (&files.Session{Directory: dir}).Load()
	if err != nil || len(state.Workspaces) != windows || state.ActivePath != old {
		t.Fatal(state, err)
	}
	for _, entry := range entries {
		if entry.Root == empty.Root {
			continue
		}
		if state.Workspaces[entry.Root].ActivePath != filepath.Join(entry.Root, "file.md") {
			t.Fatal(entry)
		}
		ws, e := first.WorkspaceOpen(entry.Root, false, false)
		if e != nil || len(ws.Nodes) != 1 || !ws.Nodes[0].Expanded {
			t.Fatal(ws, e)
		}
	}
}

func TestRestartWindow(t *testing.T) {
	a := windowApp(t.TempDir())
	c := a.Commands()
	state, err := c.WorkspaceAttach(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	root := state.Root
	var starts, quits int
	quit := func() { quits++ }
	a.openWindow = func(path string, primary bool) error {
		starts++
		if path != root || !primary {
			t.Fatal(path, primary)
		}
		if starts == 1 {
			return os.ErrPermission
		}
		return nil
	}
	if c.restart(t.TempDir(), quit) == nil || starts != 0 {
		t.Fatal("сменился корень")
	}
	if !errors.Is(c.restart(root, quit), os.ErrPermission) || quits != 0 || a.quitting.Load() {
		t.Fatal("не удалось отменить перезапуск")
	}
	for range 2 {
		if err := c.restart(root, quit); err != nil {
			t.Fatal(err)
		}
	}
	if starts != 2 || quits != 1 {
		t.Fatal(starts, quits)
	}
	empty := windowApp(t.TempDir())
	empty.openWindow = func(path string, primary bool) error {
		if path != "" || !primary {
			t.Fatal(path, primary)
		}
		return nil
	}
	if err := empty.Commands().restart("", quit); err != nil || quits != 2 {
		t.Fatal(err, quits)
	}
}
