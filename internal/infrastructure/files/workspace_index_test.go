package files

import (
	"os"
	"path/filepath"
	"testing"

	"stroka/internal/domain"
)

func TestWorkspaceIndexExcluded(t *testing.T) {
	for _, plain := range []bool{false, true} {
		w := &Workspace{Directory: t.TempDir()}
		root := t.TempDir()
		if !plain {
			root = filepath.Join(root, "Проект")
			state, err := w.Open(root, true, false)
			if err != nil {
				t.Fatal(err)
			}
			root = state.Root
		}
		for _, path := range []string{".stroka/index/cache.go", ".stroka/.db/connection.yml", ".stroka/.kafka/connection.yml", ".stroka/.k8s/connection.yml", ".stroka/indexed/other.js", "src/index/code.java"} {
			file := filepath.Join(root, path)
			if err := os.MkdirAll(filepath.Dir(file), 0700); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(file, []byte("needle"), 0600); err != nil {
				t.Fatal(err)
			}
		}
		if plain {
			state, err := w.Attach(root)
			if err != nil {
				t.Fatal(err)
			}
			root = state.Root
			if _, err := w.Expand(root, ".stroka", true); err != nil {
				t.Fatal(err)
			}
		}
		state, err := w.Refresh(root)
		if err != nil {
			t.Fatal(err)
		}
		visible := make(map[string]bool)
		for _, node := range state.Nodes {
			if node.Path == ".stroka" {
				for _, child := range node.Children {
					visible[child.Name] = true
				}
			}
		}
		if visible["index"] || !visible[".db"] || !visible[".kafka"] || !visible[".k8s"] || !visible["indexed"] {
			t.Fatal("неверное содержимое .stroka", plain, visible)
		}
		if _, err := w.FilePath(root, ".stroka/index/cache.go"); err == nil {
			t.Fatal("открыт файл кеша")
		}
		if _, err := w.SearchContext(root, ".stroka/index/cache.go", "needle", 0); err == nil {
			t.Fatal("доступно содержимое кеша")
		}
		result, err := w.Search(t.Context(), domain.WorkspaceEntry{Root: root, Plain: plain}, "needle", nil, nil)
		if err != nil || len(result.Files) != 2 || result.Files[0].Path != ".stroka/indexed/other.js" || result.Files[1].Path != "src/index/code.java" {
			t.Fatal("неверный список файлов", plain, err, result)
		}
	}
}

func TestWorkspaceCopySkipsCodeIndex(t *testing.T) {
	for _, plain := range []bool{false, true} {
		w, root := entryWorkspace(t, plain)
		data := []byte("данные")
		for _, name := range []string{".stroka/index/cache", ".stroka/.db/profile.yml", ".stroka/indexed/db", "nested/.stroka/index/cache", "nested/index/Main.java"} {
			path := filepath.Join(root, name)
			if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(path, data, 0600); err != nil {
				t.Fatal(err)
			}
		}
		changeEntryOK(t, w, "copy", ".stroka", "")
		changeEntryOK(t, w, "copy", "nested", "")
		for _, path := range []string{".stroka — копия/index", "nested — копия/.stroka/index"} {
			if _, err := os.Lstat(filepath.Join(root, path)); !os.IsNotExist(err) {
				t.Fatalf("скопирован кеш %s, ошибка %v", path, err)
			}
		}
		for _, path := range []string{".stroka/index/cache", ".stroka — копия/.db/profile.yml", ".stroka — копия/indexed/db", "nested — копия/index/Main.java"} {
			checkEntry(t, filepath.Join(root, path), data)
		}
	}
}

func TestWorkspaceRejectsCodeIndexTarget(t *testing.T) {
	for _, plain := range []bool{false, true} {
		w, root := entryWorkspace(t, plain)
		changeEntryOK(t, w, "directory", "", ".stroka")
		changeEntryOK(t, w, "file", ".stroka", "profile")
		changeEntryOK(t, w, "file", "", "index")
		for _, op := range [][3]string{
			{"directory", ".stroka", "index"}, {"file", ".stroka", "index"},
			{"rename", ".stroka/profile", "index"}, {"copy", "index", ".stroka"}, {"move", "index", ".stroka"},
		} {
			if _, err := w.Change(op[0], op[1], op[2]); err == nil {
				t.Fatalf("разрешено скрытое назначение %v", op)
			}
		}
		source := filepath.Join(t.TempDir(), "outside")
		if err := os.WriteFile(source, []byte("сохранить"), 0600); err != nil {
			t.Fatal(err)
		}
		for _, move := range []bool{false, true} {
			if _, err := w.Import(source, ".stroka", "index", move); err == nil {
				t.Fatal("разрешён импорт поверх кеша")
			}
		}
		checkEntry(t, source, []byte("сохранить"))
		checkEntry(t, filepath.Join(root, ".stroka", "profile"), nil)
		checkEntry(t, filepath.Join(root, "index"), nil)
		if !plain {
			state, err := w.Change("trash", ".stroka/profile", "")
			if err != nil || len(state.Trash) != 1 {
				t.Fatal(err, state.Trash)
			}
			id := state.Trash[0].ID
			if _, err := w.Change("restore", id, "index"); err == nil {
				t.Fatal("разрешено восстановление под именем кеша")
			}
			changeEntryOK(t, w, "restore", id, "")
		}
		if _, err := os.Lstat(filepath.Join(root, ".stroka", "index")); !os.IsNotExist(err) {
			t.Fatal("зарезервированный путь занят", err)
		}
		changeEntryOK(t, w, "md", ".stroka", "index")
		checkEntry(t, filepath.Join(root, ".stroka", "index.md"), nil)
	}
}
