package files

import (
	"errors"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"golang.org/x/sys/unix"
)

func TestWorkspaceEntryTrash(t *testing.T) {
	w, root := entryWorkspace(t, true)
	trash := filepath.Join(os.Getenv("XDG_DATA_HOME"), "Trash")
	const folder = "Задачи 100% #1"
	original := filepath.Join(root, folder)
	for i := 0; i < 2; i++ {
		changeEntryOK(t, w, "directory", "", folder)
		changeEntryOK(t, w, "file", folder, "README")
		changeEntryOK(t, w, "trash", folder, "")
		if _, err := os.Lstat(original); !errors.Is(err, os.ErrNotExist) {
			t.Fatalf("исходник остался: %v", err)
		}
	}
	entries, err := os.ReadDir(filepath.Join(trash, "info"))
	if err != nil || len(entries) != 2 {
		t.Fatalf("записи корзины: %v %v", entries, err)
	}
	for _, entry := range entries {
		data, err := os.ReadFile(filepath.Join(trash, "info", entry.Name()))
		if err != nil {
			t.Fatal(err)
		}
		prefix := "[Trash Info]\nPath=" + (&url.URL{Path: original}).EscapedPath() + "\nDeletionDate="
		if !strings.HasPrefix(string(data), prefix) || !strings.HasSuffix(entry.Name(), ".trashinfo") {
			t.Fatalf("неверная запись %q", data)
		}
		if _, err = time.Parse("2006-01-02T15:04:05", strings.TrimSpace(strings.TrimPrefix(string(data), prefix))); err != nil {
			t.Fatal(err)
		}
		checkEntry(t, filepath.Join(trash, "files", strings.TrimSuffix(entry.Name(), ".trashinfo"), "README"), nil)
	}
}

func TestWorkspaceEntryTrashUnavailable(t *testing.T) {
	w, root := entryWorkspace(t, true)
	data := os.Getenv("XDG_DATA_HOME")
	if err := os.Mkdir(data, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(root, filepath.Join(data, "Trash")); err != nil {
		t.Fatal(err)
	}
	changeEntryOK(t, w, "file", "", "source")
	if _, err := w.Change("trash", "source", ""); err == nil || !strings.HasPrefix(err.Error(), "TRASH_UNAVAILABLE:") {
		t.Fatalf("ошибка корзины: %v", err)
	}
	checkEntry(t, filepath.Join(root, "source"), nil)
	if entries, err := os.ReadDir(root); err != nil || len(entries) != 1 {
		t.Fatal("запись через ссылку", entries, err)
	}
}

func TestWorkspaceEntryFIFO(t *testing.T) {
	w, root := entryWorkspace(t, true)
	if err := unix.Mkfifo(filepath.Join(root, "pipe"), 0600); err != nil {
		t.Fatal(err)
	}
	state, err := w.Refresh()
	if err != nil || len(state.Nodes) != 1 || !state.Nodes[0].Blocked {
		t.Fatalf("дерево не пометило FIFO: %+v, %v", state, err)
	}
	if _, err := w.FilePath("pipe"); err == nil {
		t.Fatal("FIFO допускается к открытию")
	}
	for _, action := range []string{"copy", "move", "trash", "delete"} {
		if _, err := w.Change(action, "pipe", ""); err == nil {
			t.Fatal("принят FIFO", action)
		}
	}
}
