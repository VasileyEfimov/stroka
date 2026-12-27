package files

import (
	"os"
	"path/filepath"
	"testing"
)

func TestSave(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "test.md")
	f := Local{}
	if err := f.Write(path, []byte("# Первый")); err != nil {
		t.Fatal(err)
	}
	if err := f.Write(path, []byte("# Второй")); err != nil {
		t.Fatal(err)
	}
	data, err := f.Read(path)
	if err != nil || string(data) != "# Второй" {
		t.Fatal(string(data), err)
	}
	if err = f.Write(dir, []byte("ошибка")); err == nil {
		t.Fatal("каталог перезаписан")
	}
	entries, _ := os.ReadDir(dir)
	if len(entries) != 1 {
		t.Fatal("остались временные файлы")
	}
}
