package desktop

import (
	"os"
	"path/filepath"
	"testing"
)

func TestWorkspaceCopyToClipboard(t *testing.T) {
	app := windowApp(t.TempDir())
	c := app.Commands()
	root := t.TempDir()
	name := "Отчёт #1.txt"
	file := filepath.Join(root, name)
	if err := os.WriteFile(file, []byte("текст"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(filepath.Join(root, "dir"), 0700); err != nil {
		t.Fatal(err)
	}
	state, err := c.WorkspaceAttach(root)
	if err != nil {
		t.Fatal(err)
	}
	var published []string
	app.ConfigureFileClipboard(func(path string) error { published = append(published, path); return nil })
	for _, rel := range []string{name, "dir"} {
		if err := c.WorkspaceCopyToClipboard(state.Root, rel, rel == "dir"); err != nil || published[len(published)-1] != filepath.Join(state.Root, rel) {
			t.Fatal(rel, published, err)
		}
	}
	for _, rel := range []string{"", "../outside", file, "dir", "missing"} {
		if err := c.WorkspaceCopyToClipboard(state.Root, rel, false); err == nil {
			t.Fatal(rel)
		}
	}
	if os.Symlink(file, filepath.Join(root, "link")) == nil && c.WorkspaceCopyToClipboard(state.Root, "link", false) == nil {
		t.Fatal("ссылка")
	}
	if _, err := c.WorkspaceAttach(t.TempDir()); err != nil {
		t.Fatal(err)
	}
	if c.WorkspaceCopyToClipboard(state.Root, name, false) == nil || len(published) != 2 {
		t.Fatal("устаревший запрос", published)
	}
}
