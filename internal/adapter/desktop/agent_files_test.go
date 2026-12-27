package desktop

import (
	"bytes"
	"image"
	"image/png"
	"os"
	"path/filepath"
	"testing"

	"github.com/wailsapp/wails/v2/pkg/runtime"
	"stroka/internal/infrastructure/files"
)

func TestAgentFiles(t *testing.T) {
	root := t.TempDir()
	app := windowApp(root)
	source := filepath.Join(root, "Файл #1.zip")
	data := []byte{0, 255, 1, 6}
	if err := os.WriteFile(source, data, 0600); err != nil {
		t.Fatal(err)
	}
	dest := filepath.Join(root, "copy")
	app.ConfigureAgentFiles(func() []string { return []string{source, root} }, nil, files.Local{})
	dialogs := 0
	app.agentSave = func(opts runtime.SaveDialogOptions) (string, error) {
		dialogs++
		if !filepath.IsLocal(opts.DefaultFilename) {
			t.Fatal(opts)
		}
		return dest, nil
	}
	c := app.Commands()
	paths, err := c.AgentFiles(nil, true)
	if err != nil || len(paths) != 1 || paths[0] != source {
		t.Fatal(paths, err)
	}
	if _, err = c.AgentFiles([]string{root}, false); err == nil {
		t.Fatal("принят каталог")
	}
	check := func(expected []byte) {
		raw, err := os.ReadFile(dest)
		if err != nil || !bytes.Equal(raw, expected) {
			t.Fatal(err, raw)
		}
	}
	if ok, err := c.AgentSaveFile(source, "", "file", ""); !ok || err != nil {
		t.Fatal(err)
	}
	check(data)
	if ok, err := c.AgentSaveFile("", "code.go", "text", "фрагмент"); !ok || err != nil {
		t.Fatal(err)
	}
	check([]byte("фрагмент"))
	if ok, err := c.AgentSaveFile("", "data.bin", "base64", "AP8BBg=="); !ok || err != nil {
		t.Fatal(err)
	}
	check(data)
	for _, test := range [][4]string{{"", "bad", "base64", "!"}, {"", "../outside", "text", "x"}, {"https://example.test/", "", "file", ""}} {
		if ok, err := c.AgentSaveFile(test[0], test[1], test[2], test[3]); ok || err == nil {
			t.Fatal(test)
		}
	}
	if dialogs != 3 {
		t.Fatal(dialogs)
	}
	check(data)
	dest = source
	if ok, err := c.AgentSaveFile(source, "", "file", ""); ok || err == nil {
		t.Fatal("источник совпадает с назначением")
	}
	check(data)
	dest = ""
	if ok, err := c.AgentSaveFile(source, "", "file", ""); ok || err != nil {
		t.Fatal("отмена", err)
	}
}

func TestClipboardImageLifetime(t *testing.T) {
	var data bytes.Buffer
	if err := png.Encode(&data, image.NewRGBA(image.Rect(0, 0, 10, 10))); err != nil {
		t.Fatal(err)
	}
	a := windowApp(t.TempDir())
	a.ConfigureAgentFiles(func() []string { return nil }, data.Bytes, files.Local{})
	t.Cleanup(a.closeImages)
	paths, err := a.Commands().AgentFiles(nil, true)
	if err != nil || len(paths) != 1 {
		t.Fatal(paths, err)
	}
	raw, err := os.ReadFile(paths[0])
	if err != nil || !bytes.Equal(raw, data.Bytes()) || filepath.Ext(paths[0]) != ".png" {
		t.Fatal(paths, err)
	}
	if _, err = a.Commands().AgentPasteImage("YWJj"); err == nil {
		t.Fatal("принят текст вместо картинки")
	}
	a.closeImages()
	if _, err = os.Stat(paths[0]); !os.IsNotExist(err) {
		t.Fatal(err)
	}
}
