package desktop

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func TestMindmapSavePath(t *testing.T) {
	base := filepath.Join(t.TempDir(), "Карта")
	calls := 0
	confirm := func(path string) (bool, error) {
		calls++
		if path != base+".stroka" {
			t.Fatal(path)
		}
		return true, nil
	}
	path, err := mindmapSavePath(base, confirm)
	if err != nil || path != base+".stroka" || calls != 0 {
		t.Fatal(path, err, calls)
	}
	if err = os.WriteFile(path, []byte("не перезаписывать"), 0600); err != nil {
		t.Fatal(err)
	}
	path, err = mindmapSavePath(base, func(string) (bool, error) { return false, nil })
	if err != nil || path != "" {
		t.Fatal("Отмена проигнорирована", path, err)
	}
	path, err = mindmapSavePath(base, confirm)
	if err != nil || path != base+".stroka" || calls != 1 {
		t.Fatal(path, err, calls)
	}
	failure := errors.New("сбой диалога")
	if _, err = mindmapSavePath(base, func(string) (bool, error) { return false, failure }); !errors.Is(err, failure) {
		t.Fatal(err)
	}
	path, err = mindmapSavePath(base+".STROKA", confirm)
	if err != nil || path != base+".STROKA" || calls != 1 {
		t.Fatal(path, err, calls)
	}
	data, _ := os.ReadFile(base + ".stroka")
	if string(data) != "не перезаписывать" {
		t.Fatal("Файл изменен проверкой пути")
	}
}
