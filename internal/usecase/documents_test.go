package usecase

import (
	"errors"
	"stroka/internal/domain"
	"testing"
)

type memoryFiles struct {
	data []byte
	err  error
}

func (m *memoryFiles) Read(string) ([]byte, error) { return m.data, m.err }
func (m *memoryFiles) Write(_ string, data []byte) error {
	if m.err != nil {
		return m.err
	}
	m.data = data
	return nil
}
func TestDocuments(t *testing.T) {
	storage := &memoryFiles{data: []byte("# Текст\n")}
	service := NewDocuments(storage)
	doc, err := service.Open("a.md")
	if err != nil || doc.Text != "# Текст\n" {
		t.Fatal(doc, err)
	}
	if err = service.Save(domain.Document{Path: "a.md", Text: "новый"}); err != nil || string(storage.data) != "новый" {
		t.Fatal(err)
	}
	if service.Save(domain.Document{}) == nil {
		t.Fatal("пустой путь принят")
	}
	storage.data = []byte{0xff}
	if _, err = service.Open("a.md"); err == nil {
		t.Fatal("невалидный UTF-8 принят")
	}
	storage.err = errors.New("нет доступа")
	if _, err = service.Open("a.md"); err == nil {
		t.Fatal("потеряна ошибка чтения")
	}
	if service.Save(doc) == nil {
		t.Fatal("потеряна ошибка записи")
	}
}
