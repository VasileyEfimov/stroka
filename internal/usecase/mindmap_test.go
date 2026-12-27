package usecase_test

import (
	"os"
	"path/filepath"
	"stroka/internal/domain"
	"stroka/internal/infrastructure/files"
	"stroka/internal/usecase"
	"testing"
)

func TestMindmapFiles(t *testing.T) {
	dir := t.TempDir()
	nav := usecase.NewNavigation(files.Local{})
	docs := usecase.NewDocuments(files.Local{})
	doc, err := nav.CreateMindmap(dir, "карта")
	if err != nil {
		t.Fatal(err)
	}
	if doc.Path != filepath.Join(dir, "карта.stroka") || doc.Format != "mindmap" {
		t.Fatal(doc)
	}
	if _, err = nav.CreateMindmap(dir, "карта"); err == nil {
		t.Fatal("Перезаписан существующий файл")
	}
	if _, err = nav.CreateMindmap(dir, "../escape"); err == nil {
		t.Fatal("Принят обход пути")
	}
	if err = docs.Save(*doc); err != nil {
		t.Fatal(err)
	}
	opened, err := docs.Open(doc.Path)
	if err != nil || opened.Text != domain.EmptyMindmap || opened.Format != "mindmap" {
		t.Fatal(opened, err)
	}
	bad := *doc
	bad.Text = `{"version":2}`
	if docs.Save(bad) == nil {
		t.Fatal("Сохранена поврежденная карта")
	}
	data, _ := os.ReadFile(doc.Path)
	if string(data) != domain.EmptyMindmap {
		t.Fatal("Файл поврежден")
	}
	bad.Text = domain.EmptyMindmap
	bad.Path = filepath.Join(dir, "карта.md")
	if docs.Save(bad) == nil {
		t.Fatal("Потерян формат")
	}
	if err = os.WriteFile(doc.Path, []byte(`{"version":2}`), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err = docs.Open(doc.Path); err == nil {
		t.Fatal("Открыта будущая версия")
	}
	root := filepath.Join(dir, "space")
	store := usecase.NewWorkspaces(&files.Workspace{Directory: filepath.Join(dir, "settings")})
	if _, err = store.Open(root, true, false); err != nil {
		t.Fatal(err)
	}
	if _, err = store.Change("stroka", "Общее", "Новая"); err != nil {
		t.Fatal(err)
	}
	if _, err = docs.Open(filepath.Join(root, "Общее", "Новая.stroka")); err != nil {
		t.Fatal(err)
	}
	if _, err = store.Change("stroka", "Общее", "Новая"); err == nil {
		t.Fatal("Пространство перезаписало карту")
	}
	if _, err = store.Change("stroka", "Корзина", "Новая"); err == nil {
		t.Fatal("Создание в корзине")
	}

}
