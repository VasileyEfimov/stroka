package files

import (
	"bytes"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"stroka/internal/usecase"
)

func entryWorkspace(t *testing.T, plain bool) (*usecase.Workspaces, string) {
	t.Helper()
	base := t.TempDir()
	t.Setenv("XDG_DATA_HOME", filepath.Join(base, "data"))
	root := filepath.Join(base, "root")
	w := usecase.NewWorkspaces(&Workspace{Directory: filepath.Join(base, "settings")})
	if plain {
		if err := os.Mkdir(root, 0700); err != nil {
			t.Fatal(err)
		}
		if _, err := w.Attach(root); err != nil {
			t.Fatal(err)
		}
	} else if _, err := w.Open(root, true, false); err != nil {
		t.Fatal(err)
	}
	return w, root
}

func changeEntryOK(t *testing.T, w *usecase.Workspaces, action, rel, name string) {
	t.Helper()
	state, err := w.Change(action, rel, name)
	if err != nil || state.Warning != "" {
		t.Fatalf("%s %q %q: %v %s", action, rel, name, err, state.Warning)
	}
}

func checkEntry(t *testing.T, path string, want []byte) {
	t.Helper()
	data, err := os.ReadFile(path)
	if err != nil || !bytes.Equal(data, want) {
		t.Fatalf("%s: получено %q, ожидалось %q, ошибка %v", path, data, want, err)
	}
}

func TestWorkspaceEntryCopy(t *testing.T) {
	for _, plain := range []bool{false, true} {
		w, root := entryWorkspace(t, plain)
		changeEntryOK(t, w, "directory", "", "папка")
		changeEntryOK(t, w, "directory", "папка", "вложенная")
		changeEntryOK(t, w, "file", "папка/вложенная", "main.go")
		data := []byte{0, 1, 2, 255}
		if err := os.WriteFile(filepath.Join(root, "папка/вложенная/main.go"), data, 0700); err != nil {
			t.Fatal(err)
		}
		changeEntryOK(t, w, "copy", "папка/вложенная/main.go", "")
		changeEntryOK(t, w, "copy", "main.go", "")
		changeEntryOK(t, w, "copy", "main.go", "")
		changeEntryOK(t, w, "copy", "папка", "")
		changeEntryOK(t, w, "file", "", ".env")
		changeEntryOK(t, w, "copy", ".env", "")
		for _, path := range []string{"main.go", "main — копия.go", "main — копия (2).go", "папка — копия/вложенная/main.go"} {
			checkEntry(t, filepath.Join(root, path), data)
		}
		checkEntry(t, filepath.Join(root, ".env — копия"), nil)
		for _, action := range []string{"move", "copy"} {
			if _, err := w.Change(action, "папка/вложенная/main.go", ""); err == nil {
				t.Fatalf("%s заменил занятый файл", action)
			}
			if _, err := w.Change(action, "папка", "папка/вложенная"); err == nil {
				t.Fatalf("%s в своё поддерево", action)
			}
		}
		checkEntry(t, filepath.Join(root, "папка/вложенная/main.go"), data)
		checkEntry(t, filepath.Join(root, "main.go"), data)
	}
}

func TestWorkspaceEntryPlain(t *testing.T) {
	w, root := entryWorkspace(t, true)
	changeEntryOK(t, w, "directory", "", "Общее")
	changeEntryOK(t, w, "directory", "", "Корзина")
	changeEntryOK(t, w, "file", "", workspaceConfig)
	changeEntryOK(t, w, "file", "Корзина", ".stroka-test")
	changeEntryOK(t, w, "move", "Корзина", "Общее")
	changeEntryOK(t, w, "rename", "Общее/Корзина", "проект")
	changeEntryOK(t, w, "move", "Общее/проект", "")
	changeEntryOK(t, w, "rename", "проект/.stroka-test", "Dockerfile")
	changeEntryOK(t, w, "move", "проект/Dockerfile", "")
	changeEntryOK(t, w, "copy", "Dockerfile", "проект")
	changeEntryOK(t, w, "md", "проект", "readme")
	checkEntry(t, filepath.Join(root, "проект/readme.md"), nil)
	checkEntry(t, filepath.Join(root, "проект/Dockerfile"), nil)
	changeEntryOK(t, w, "delete", "проект", "")
	if _, err := os.Lstat(filepath.Join(root, "проект")); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("каталог не удалён: %v", err)
	}
	checkEntry(t, filepath.Join(root, "Dockerfile"), nil)
	checkEntry(t, filepath.Join(root, workspaceConfig), nil)
}

func TestWorkspaceEntryRejected(t *testing.T) {
	w, root := entryWorkspace(t, true)
	changeEntryOK(t, w, "directory", "", "src")
	changeEntryOK(t, w, "directory", "", "dst")
	changeEntryOK(t, w, "file", "src", "a")
	for _, op := range [][3]string{
		{"delete", "", ""}, {"delete", ".", ""}, {"delete", "src/..", ""}, {"trash", "..", ""},
		{"file", "src", "../bad"}, {"file", "src", "a"}, {"directory", "src", "a"},
		{"copy", "src", "../dst"}, {"copy", "src/a", "src/../dst"}, {"copy", "src/a", root},
		{"move", "src", "src"}, {"move", "src/a", "src/a"}, {"move", "src/a", ".."}, {"rename", "src", ".."},
		{"file", "src/a", "b"}, {"copy", "src/a", "missing"}, {"rename", "src", "dst"},
	} {
		if _, err := w.Change(op[0], op[1], op[2]); err == nil {
			t.Fatalf("недопустимая операция %+v", op)
		}
	}
	checkEntry(t, filepath.Join(root, "src/a"), nil)
	if err := os.Symlink(filepath.Dir(root), filepath.Join(root, "src/z")); err != nil {
		t.Skip(err)
	}
	for _, op := range [][3]string{
		{"copy", "src", "dst"}, {"file", "src/z", "escape"}, {"delete", "src/z", ""},
		{"copy", "src/z", "dst"}, {"move", "src/z", "dst"}, {"rename", "src/z", "link"}, {"move", "src/a", "src/z"},
	} {
		if _, err := w.Change(op[0], op[1], op[2]); err == nil {
			t.Fatalf("операция со ссылкой %+v", op)
		}
	}
	if entries, err := os.ReadDir(filepath.Join(root, "dst")); err != nil || len(entries) != 0 {
		t.Fatalf("частичная копия: %v %v", entries, err)
	}
	if _, err := os.Lstat(filepath.Join(filepath.Dir(root), "escape")); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("выход за границу")
	}
	checkEntry(t, filepath.Join(root, "src/a"), nil)
}

func TestWorkspaceEntryManaged(t *testing.T) {
	w, root := entryWorkspace(t, false)
	for _, op := range [][3]string{
		{"file", "", workspaceConfig}, {"file", "Корзина", "a"}, {"file", "", ".stroka-temp"},
		{"copy", workspaceConfig, "Работа"}, {"copy", "Корзина", "Работа"}, {"copy", "Общее", ""},
	} {
		if _, err := w.Change(op[0], op[1], op[2]); err == nil {
			t.Fatalf("служебный путь %+v", op)
		}
	}
	if data, err := os.ReadFile(filepath.Join(root, workspaceConfig)); err != nil || !strings.Contains(string(data), "Общее") {
		t.Fatal("повреждена конфигурация")
	}
}

// Обходим мьютекс usecase: имитируем несколько экземпляров приложения,
// публикующих одну и ту же копию на диске одновременно.
func TestWorkspaceEntryConcurrentCopy(t *testing.T) {
	root, err := os.OpenRoot(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer root.Close()
	if err := root.Mkdir("dst", 0700); err != nil {
		t.Fatal(err)
	}
	data := bytes.Repeat([]byte{0, 255, 1}, 4096)
	if err := root.WriteFile("a.bin", data, 0600); err != nil {
		t.Fatal(err)
	}
	info, err := root.Lstat("a.bin")
	if err != nil {
		t.Fatal(err)
	}
	results := make(chan error, 8)
	for range cap(results) {
		go func() {
			_, err := copyEntry(root, "a.bin", filepath.Join("dst", "a.bin"), info)
			results <- err
		}()
	}
	success := 0
	for range cap(results) {
		err := <-results
		if err == nil {
			success++
		} else if !errors.Is(err, os.ErrExist) {
			t.Error(err)
		}
	}
	if success != 1 {
		t.Fatalf("успешных копий %d вместо одной", success)
	}
	if entries, err := os.ReadDir(filepath.Join(root.Name(), "dst")); err != nil || len(entries) != 1 {
		t.Fatalf("незавершённые копии %v, %v", entries, err)
	}
	checkEntry(t, filepath.Join(root.Name(), "dst/a.bin"), data)
}

func TestWorkspaceCreateWithoutExtension(t *testing.T) {
	for _, plain := range []bool{false, true} {
		w, root := entryWorkspace(t, plain)
		changeEntryOK(t, w, "directory", "", "src")
		for _, dir := range []string{"", "src"} {
			for _, name := range []string{"Dockerfile", "Makefile", "LICENSE", "без расширения", ".env"} {
				changeEntryOK(t, w, "file", dir, name)
				rel := filepath.ToSlash(filepath.Join(dir, name))
				filename, err := w.FilePath(rel)
				if err != nil || filename != filepath.Join(root, rel) {
					t.Fatal(rel, filename, err)
				}
				doc, err := usecase.NewDocuments(Local{}).Open(filename)
				if err != nil || doc.Format != "text" {
					t.Fatal(doc, err)
				}
				if _, err = w.Change("file", dir, name); err == nil {
					t.Fatal("имя уже занято", rel)
				}
			}
		}
	}
}
