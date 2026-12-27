package files

import (
	"fmt"
	"os"
	"path/filepath"
	"testing"
)

func TestWorkspaceRegistryConcurrentReplacement(t *testing.T) {
	dir := t.TempDir()
	writer, reader := &Workspace{Directory: dir}, &Workspace{Directory: dir}
	roots := []string{t.TempDir(), t.TempDir()}
	if err := writer.remember(roots[0], true, true); err != nil {
		t.Fatal(err)
	}
	// Второе окно должно видеть один из двух полных снимков реестра.
	// Запись использует штатные settings.lock, временный файл и Rename.
	stop := make(chan struct{})
	done := make(chan error, 1)
	go func() {
		for {
			root, err := reader.Last()
			if err != nil || (root != roots[0] && root != roots[1]) {
				done <- fmt.Errorf("чтение реестра во время замены: %q, %v", root, err)
				return
			}
			select {
			case <-stop:
				done <- nil
				return
			default:
			}
		}
	}()
	for i := 1; i <= 12; i++ {
		if err := writer.remember(roots[i%2], true, true); err != nil {
			t.Error(err)
			break
		}
	}
	close(stop)
	if err := <-done; err != nil {
		t.Fatal(err)
	}
}

func TestWorkspaceRegistryReadOnly(t *testing.T) {
	dir := t.TempDir()
	w := &Workspace{Directory: dir}
	path := filepath.Join(dir, "workspace.json")
	if err := os.WriteFile(path, []byte(`{"last":"","spaces":[]}`), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := w.Entries(); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Lstat(filepath.Join(dir, "settings.lock")); !os.IsNotExist(err) {
		t.Fatal("чтение не должно создавать файл блокировки")
	}
	target := filepath.Join(dir, "other.json")
	if err := os.Rename(path, target); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(target, path); err != nil {
		t.Skip(err)
	}
	if _, err := w.Entries(); err == nil {
		t.Fatal("прочитан реестр по символической ссылке")
	}
}
