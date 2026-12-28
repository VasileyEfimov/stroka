package files

import (
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"stroka/internal/domain"
	"stroka/internal/usecase"
)

func batchOK(t *testing.T, w *usecase.Workspaces, root, action string, paths []string, parent string) domain.Workspace {
	t.Helper()
	r, err := w.Batch(root, action, paths, parent)
	if err != nil || r.Error != "" || r.Done != len(paths) || r.State.Root != root || r.State.Warning != "" {
		t.Fatalf("%s %q в %q: %+v, %v", action, paths, parent, r, err)
	}
	return r.State
}

func batchWrite(t *testing.T, dir, name string) string {
	t.Helper()
	path := filepath.Join(dir, name)
	if err := os.WriteFile(path, []byte(name), 0600); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestWorkspaceBatchFiles(t *testing.T) {
	for _, plain := range []bool{false, true} {
		w, root := entryWorkspace(t, plain)
		changeEntryOK(t, w, "directory", "", "новая")
		from := t.TempDir()
		first, second := "a % # 1.txt", "файл.2"
		if plain && runtime.GOOS != "windows" {
			first = "А #1% + ?.md"
		}
		paths := []string{batchWrite(t, from, first), batchWrite(t, from, second)}
		state := batchOK(t, w, root, "import", paths, "новая")
		if plain && (!state.Nodes[0].Expanded || len(state.Nodes[0].Children) != 2) {
			t.Fatalf("папка не раскрыта после импорта: %+v", state.Nodes)
		}
		batchOK(t, w, root, "copy", []string{"новая/" + first, "новая/" + second}, "новая")
		batchOK(t, w, root, "move", []string{"новая/" + first, "новая/" + second}, "")
		for _, name := range []string{first, second} {
			checkEntry(t, filepath.Join(from, name), []byte(name))
			checkEntry(t, filepath.Join(root, name), []byte(name))
			copyName := strings.TrimSuffix(name, filepath.Ext(name)) + " — копия" + filepath.Ext(name)
			checkEntry(t, filepath.Join(root, "новая", copyName), []byte(name))
			if _, err := os.Lstat(filepath.Join(root, "новая", name)); !os.IsNotExist(err) {
				t.Fatalf("исходный файл остался: %v", err)
			}
		}
	}
}

func TestWorkspaceBatchImportStopsAtConflict(t *testing.T) {
	w, root := entryWorkspace(t, true)
	from := t.TempDir()
	paths := []string{batchWrite(t, from, "a"), batchWrite(t, from, "b"), batchWrite(t, from, "c")}
	if err := os.WriteFile(filepath.Join(root, "b"), []byte("не заменять"), 0600); err != nil {
		t.Fatal(err)
	}
	r, err := w.Batch(root, "import", paths, "")
	if err != nil || r.Done != 1 || !strings.HasPrefix(r.Error, "CONFLICT:") || len(r.State.Nodes) != 2 || r.State.Nodes[0].Name != "a" {
		t.Fatal(r, err)
	}
	checkEntry(t, filepath.Join(root, "a"), []byte("a"))
	checkEntry(t, filepath.Join(root, "b"), []byte("не заменять"))
	for _, path := range paths {
		checkEntry(t, path, []byte(filepath.Base(path)))
	}
	if _, err := os.Lstat(filepath.Join(root, "c")); !os.IsNotExist(err) {
		t.Fatal("обработан файл после коллизии", err)
	}
	for _, source := range []string{from, "a", filepath.Join(root, "a"), paths[1]} {
		if _, err := w.Batch(root, "import", []string{source}, ""); err == nil {
			t.Fatal("ожидался отказ импорта", source)
		}
	}
}

func TestWorkspaceBatchPreflight(t *testing.T) {
	for _, plain := range []bool{false, true} {
		w, root := entryWorkspace(t, plain)
		changeEntryOK(t, w, "directory", "", "dest")
		changeEntryOK(t, w, "directory", "", "src")
		a := batchWrite(t, root, "a")
		b := batchWrite(t, root, "b")
		dest := batchWrite(t, root, "dest/b")
		batchWrite(t, root, "src/a")
		for _, action := range []string{"move", "copy"} {
			for _, group := range [][]string{{"a", "b"}, {"a", "src/a"}, {"a", "a"}, {"a", "src"}} {
				if r, err := w.Batch(root, action, group, "dest"); err == nil || r.Done != 0 {
					t.Fatalf("%s %v: ожидался отказ до первого изменения", action, group)
				}
			}
		}
		for _, group := range [][]string{nil, {"a", "."}, {"a", "src"}, {"a", "../b"}, {"a", "/a"}, {"a", "src//a"}, {"a", ".stroka/index/data"}} {
			if _, err := w.Batch(root, "trash", group, ""); err == nil {
				t.Fatalf("недопустимый список %v", group)
			}
		}
		if _, err := os.Lstat(filepath.Join(root, "dest/a")); !os.IsNotExist(err) {
			t.Fatal("частичное выполнение при конфликте", err)
		}
		checkEntry(t, a, []byte("a"))
		checkEntry(t, b, []byte("b"))
		checkEntry(t, dest, []byte("dest/b"))
	}
}

func TestWorkspaceBatchManagedTrash(t *testing.T) {
	w, root := entryWorkspace(t, false)
	batchWrite(t, root, "a")
	batchWrite(t, root, "b")
	group := []string{"a", "b"}
	for _, action := range []string{"purge", "delete", "rename"} {
		if _, err := w.Batch(root, action, group, ""); err == nil {
			t.Fatal("недопустимая операция", action)
		}
	}
	for _, dest := range []string{"Корзина", "../Работа"} {
		if _, err := w.Batch(root, "move", group, dest); err == nil {
			t.Fatal("недопустимое назначение", dest)
		}
	}
	if _, err := w.Batch(root, "trash", []string{"a", workspaceConfig}, ""); err == nil {
		t.Fatal("удаление служебного файла")
	}
	state := batchOK(t, w, root, "trash", group, "")
	if len(state.Trash) != 2 {
		t.Fatal(state.Trash)
	}
	ids := []string{"Корзина/" + state.Trash[0].ID, "Корзина/" + state.Trash[1].ID}
	if _, err := w.Batch(root, "purge", []string{"Корзина/.stroka-trash-" + state.Trash[0].ID}, ""); err == nil {
		t.Fatal("удаление метаданных корзины")
	}
	state = batchOK(t, w, root, "move", ids, "Работа")
	if len(state.Trash) != 0 {
		t.Fatal("записи после переноса", state.Trash)
	}
	for _, name := range group {
		checkEntry(t, filepath.Join(root, "Работа", name), []byte(name))
	}
	state = batchOK(t, w, root, "trash", []string{"Работа/a", "Работа/b"}, "")
	batchOK(t, w, root, "purge", []string{"Корзина/" + state.Trash[0].ID, "Корзина/" + state.Trash[1].ID}, "")
	if entries, err := os.ReadDir(filepath.Join(root, "Корзина")); err != nil || len(entries) != 0 {
		t.Fatal("оставшиеся записи", entries, err)
	}
}

func TestWorkspaceBatchPlainTrash(t *testing.T) {
	w, root := entryWorkspace(t, true)
	a := batchWrite(t, root, "a")
	b := batchWrite(t, root, "b")
	group := []string{"a", "b"}
	if runtime.GOOS == "linux" {
		other := []string{"для корзины 1", "для корзины 2"}
		for _, name := range other {
			batchWrite(t, root, name)
		}
		batchOK(t, w, root, "trash", other, "")
		if items, err := os.ReadDir(filepath.Join(os.Getenv("XDG_DATA_HOME"), "Trash", "files")); err != nil || len(items) != 2 {
			t.Fatal(items, err)
		}
	}
	t.Setenv("XDG_DATA_HOME", "relative")
	if _, err := w.Batch(root, "trash", group, ""); err == nil || !strings.HasPrefix(err.Error(), "TRASH_UNAVAILABLE:") {
		t.Fatal("ожидался отказ корзины", err)
	}
	checkEntry(t, a, []byte("a"))
	checkEntry(t, b, []byte("b"))
	if state := batchOK(t, w, root, "delete", group, ""); len(state.Nodes) != 0 {
		t.Fatal("после отдельного удаления", state.Nodes)
	}
}

func TestWorkspaceBatchSymlinkAndReplacement(t *testing.T) {
	w, root := entryWorkspace(t, true)
	outside := t.TempDir()
	original := batchWrite(t, outside, "original")
	if err := os.Symlink(original, filepath.Join(root, "link")); err != nil {
		t.Skip(err)
	}
	if err := os.Symlink(outside, filepath.Join(root, "folder")); err != nil {
		t.Fatal(err)
	}
	for _, source := range []string{"link", "folder/original"} {
		if _, err := w.Batch(root, "delete", []string{source}, ""); err == nil {
			t.Fatal("удаление по ссылке", source)
		}
	}
	if _, err := w.Batch(root, "import", []string{filepath.Join(root, "link")}, ""); err == nil {
		t.Fatal("импорт ссылки")
	}
	if _, err := w.Batch(root, "import", []string{original}, "folder"); err == nil {
		t.Fatal("импорт в ссылку")
	}
	checkEntry(t, original, []byte("original"))
	a := batchWrite(t, root, "a")
	dir, err := openWorkspaceRoot(root)
	if err != nil {
		t.Fatal(err)
	}
	defer dir.Close()
	plan, err := prepareFiles(dir, "delete", []string{"a"}, "", true)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(a, filepath.Join(root, "old")); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(a, 0700); err != nil {
		t.Fatal(err)
	}
	if err := plan[0].apply(dir, "delete", true); err == nil {
		t.Fatal("удалена подмена")
	}
	if info, err := os.Stat(a); err != nil || !info.IsDir() {
		t.Fatal("каталог не сохранён", err)
	}
}
