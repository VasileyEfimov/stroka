package desktop

import (
	"bytes"
	"encoding/base64"
	"errors"
	"github.com/wailsapp/wails/v2/pkg/runtime"
	"image"
	"image/png"
	"os"
	"path/filepath"
	"stroka/internal/infrastructure/files"
	"stroka/internal/usecase"
	"testing"
)

func TestPNGDialogAndDisk(t *testing.T) {
	var encoded bytes.Buffer
	png.Encode(&encoded, image.NewRGBA(image.Rect(0, 0, 7, 5)))
	url := "data:image/png;base64," + base64.StdEncoding.EncodeToString(encoded.Bytes())
	directory := t.TempDir()
	target := filepath.Join(directory, "database.png")
	app := New(nil, nil, nil)
	app.ConfigurePNGExports(usecase.NewPNGExports(files.Local{}))
	selected := ""
	var dialogErr error
	calls := 0
	app.pngDialog = func(options runtime.SaveDialogOptions) (string, error) {
		calls++
		if options.DefaultDirectory != directory || options.DefaultFilename != "database.png" || options.Filters[0].Pattern != "*.png" || !options.CanCreateDirectories {
			t.Fatal(options)
		}
		return selected, dialogErr
	}
	save := func() (string, error) { return app.Commands().ExportPNG(url, "database.png", directory) }
	if path, err := save(); err != nil || path != "" {
		t.Fatal(path, err)
	}
	dialogErr = errors.New("диалог недоступен")
	if _, err := save(); err == nil {
		t.Fatal("нет ошибки диалога")
	}
	dialogErr = nil
	selected = target
	if path, err := save(); err != nil || path != target {
		t.Fatal(path, err)
	}
	data, err := os.ReadFile(target)
	if err != nil || !bytes.Equal(data, encoded.Bytes()) {
		t.Fatal("PNG не сохранен", err)
	}
	os.WriteFile(target, []byte("оригинал"), 0600)
	selected = target[:len(target)-4]
	confirmed := false
	app.pngOverwrite = func(path string) (bool, error) {
		if path != target {
			t.Fatal(path)
		}
		return confirmed, nil
	}
	if path, err := save(); err != nil || path != "" {
		t.Fatal(path, err)
	}
	data, _ = os.ReadFile(target)
	if string(data) != "оригинал" {
		t.Fatal("отмена замены повредила файл")
	}
	confirmed = true
	if _, err := save(); err != nil {
		t.Fatal(err)
	}
	data, _ = os.ReadFile(target)
	if !bytes.Equal(data, encoded.Bytes()) {
		t.Fatal("замена не выполнена")
	}
	selected = filepath.Join(directory, "source.puml")
	os.WriteFile(selected, []byte("исходник"), 0600)
	if _, err := save(); err == nil {
		t.Fatal("исходник перезаписан")
	}
	data, _ = os.ReadFile(selected)
	if string(data) != "исходник" {
		t.Fatal("поврежден исходник")
	}
	before := calls
	if _, err := app.Commands().ExportPNG("bad", "database.png", directory); err == nil || calls != before {
		t.Fatal("неверный PNG дошел до диалога")
	}
	entries, _ := os.ReadDir(directory)
	if len(entries) != 2 {
		t.Fatal("остались временные файлы")
	}
}
