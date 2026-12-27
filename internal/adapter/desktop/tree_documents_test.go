package desktop

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestWorkspaceTreeFile(t *testing.T) {
	app := windowApp(t.TempDir())
	c := app.Commands()
	state, err := c.WorkspaceAttach(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	root := state.Root
	var opened []string
	app.ConfigureSystemFiles(func(path string) error { opened = append(opened, path); return nil })
	write := func(name, content string) {
		t.Helper()
		if err := os.WriteFile(filepath.Join(root, name), []byte(content), 0600); err != nil {
			t.Fatal(err)
		}
	}
	for name, content := range map[string]string{
		"Схема #2.DRAWIO": "<mxfile/>", "План.docx": "PK\x03\x04", "1.xlsx": "PK\x00",
		"test.doc": "\xd0\xcf", "test.xls": "\xd0\xcf", "example.pdf": "%PDF-1.6", "binary": "\x00data", "data.new": "\xff\x00",
	} {
		write(name, content)
		before := len(opened)
		if doc, err := c.WorkspaceTreeFile(root, name, false); err != nil || doc != nil || len(opened) != before {
			t.Fatal(name, doc, err, opened)
		}
		if doc, err := c.WorkspaceTreeFile(root, name, true); err != nil || doc != nil || len(opened) != before+1 || opened[before] != filepath.Join(root, name) {
			t.Fatal(name, doc, err, opened)
		}
	}
	if doc, err := c.WorkspaceOpenFile("Схема #2.DRAWIO", true); err != nil || doc.Text != "<mxfile/>" {
		t.Fatal(doc, err)
	}
	opened = nil
	for _, file := range []struct{ name, content, format string }{
		{"note.txt", "привет", "text"}, {"empty", "", "text"}, {"raw.bin", "текст", "text"}, {"data.csv", "a,b", "text"},
		{"doc.md", "# пример", "md"}, {"f.puml", "@startuml\n@enduml", "puml"}, {"a.svg", `<svg xmlns="http://www.w3.org/2000/svg"/>`, "image"},
	} {
		write(file.name, file.content)
		doc, err := c.WorkspaceTreeFile(root, file.name, false)
		if err != nil || doc == nil || doc.Format != file.format {
			t.Fatal(file.name, doc, err)
		}
		if doc.Format == "image" && !strings.HasPrefix(doc.ImageURL, "data:image/") {
			t.Fatal(doc)
		}
		if doc.Format != "image" && doc.Text != file.content {
			t.Fatal(doc)
		}
		if _, err = c.WorkspaceTreeFile(root, file.name, true); err != nil {
			t.Fatal(err)
		}
	}
	write("changed.dat", "a\x00")
	if doc, err := c.WorkspaceTreeFile(root, "changed.dat", false); doc != nil || err != nil {
		t.Fatal(doc, err)
	}
	write("changed.dat", "обычный текст")
	if _, err := c.WorkspaceTreeFile(root, "changed.dat", true); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(filepath.Join(root, "folder.xlsx"), 0700); err != nil {
		t.Fatal(err)
	}
	for _, rel := range []string{"", "../data.new", "folder.xlsx", "missing.xls", filepath.Join(root, "example.pdf")} {
		if _, err := c.WorkspaceTreeFile(root, rel, true); err == nil {
			t.Fatal(rel)
		}
	}
	if os.Symlink(filepath.Join(root, "example.pdf"), filepath.Join(root, "alias.pdf")) == nil {
		if _, err := c.WorkspaceTreeFile(root, "alias.pdf", true); err == nil {
			t.Fatal("ссылка открыта")
		}
	}
	if _, err := c.WorkspaceAttach(t.TempDir()); err != nil {
		t.Fatal(err)
	}
	if _, err := c.WorkspaceTreeFile(root, "example.pdf", true); err == nil {
		t.Fatal("устаревший корень")
	}
	if len(opened) != 0 {
		t.Fatal(opened)
	}
}
