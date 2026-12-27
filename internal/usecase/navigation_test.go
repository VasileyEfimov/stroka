package usecase_test

import (
	"os"
	"path/filepath"
	"stroka/internal/infrastructure/files"
	"stroka/internal/usecase"
	"sync"
	"sync/atomic"
	"testing"
)

func TestNavigationCreateAndProtectExisting(t *testing.T) {
	parent := t.TempDir()
	nav := usecase.NewNavigation(files.Local{})
	dir, err := nav.CreateDirectory(parent, "заметки")
	if err != nil {
		t.Fatal(err)
	}
	doc, err := nav.CreateMarkdown(dir, "новый")
	if err != nil || doc.Path != filepath.Join(dir, "новый.md") || doc.Text != "" {
		t.Fatalf("%v %v", doc, err)
	}
	if err = os.WriteFile(doc.Path, []byte("содержимое"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err = nav.CreateMarkdown(dir, "новый.md"); err == nil {
		t.Fatal("перезапись разрешена")
	}
	data, _ := os.ReadFile(doc.Path)
	if string(data) != "содержимое" {
		t.Fatal("потеря текста")
	}
	if _, err = nav.CreateDirectory(parent, "заметки"); err == nil {
		t.Fatal("существующий каталог принят")
	}
	for _, name := range []string{"", ".", "..", "../escape", "a/b", "a\\b", " name", "name ", "name.", "CON.md", "NUL", "COM1", "x\x00y", "x\ny"} {
		if _, err = nav.CreateMarkdown(parent, name); err == nil {
			t.Errorf("принято имя %q", name)
		}
	}
	if _, err = nav.CreateMarkdown("relative", "a"); err == nil {
		t.Fatal("принят относительный каталог")
	}
	if _, err = nav.CreateMarkdown(filepath.Join(parent, "нет"), "a"); err == nil {
		t.Fatal("нет ошибки отсутствующего каталога")
	}
}
func TestNavigationConcurrentCreation(t *testing.T) {
	parent := t.TempDir()
	nav := usecase.NewNavigation(files.Local{})
	var count atomic.Int32
	var workers sync.WaitGroup
	for i := 0; i < 10; i++ {
		workers.Add(1)
		go func() {
			defer workers.Done()
			if _, err := nav.CreateMarkdown(parent, "один"); err == nil {
				count.Add(1)
			}
		}()
	}
	workers.Wait()
	if count.Load() != 1 {
		t.Fatalf("созданий: %d", count.Load())
	}
}
func TestNavigationDoesNotFollowExistingSymlink(t *testing.T) {
	parent := t.TempDir()
	target := filepath.Join(parent, "target.md")
	if err := os.WriteFile(target, []byte("оригинал"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(target, filepath.Join(parent, "link.md")); err != nil {
		t.Skip(err)
	}
	if _, err := usecase.NewNavigation(files.Local{}).CreateMarkdown(parent, "link"); err == nil {
		t.Fatal("принята ссылка")
	}
	data, _ := os.ReadFile(target)
	if string(data) != "оригинал" {
		t.Fatal("изменена цель ссылки")
	}
}

func TestNavigationFileExactName(t *testing.T) {
	dir := t.TempDir()
	nav := usecase.NewNavigation(files.Local{})
	for _, name := range []string{"Dockerfile", "Makefile", "LICENSE", "без расширения", ".env", "Main.java"} {
		doc, err := nav.CreateFile(dir, name)
		if err != nil || doc.Path != filepath.Join(dir, name) || doc.Format != "text" {
			t.Fatal(name, doc, err)
		}
		if err := os.WriteFile(doc.Path, []byte("сохранено"), 0600); err != nil {
			t.Fatal(err)
		}
		if _, err := nav.CreateFile(dir, name); err == nil {
			t.Fatal("повторное создание", name)
		}
		if data, err := os.ReadFile(doc.Path); err != nil || string(data) != "сохранено" {
			t.Fatal(name, err)
		}
	}
	for _, bad := range []string{"", ".", "..", "../test", "dir/sub", "test."} {
		if _, err := nav.CreateFile(dir, bad); err == nil {
			t.Fatal(bad)
		}
	}
}
