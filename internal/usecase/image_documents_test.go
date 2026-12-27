package usecase

import (
	"bytes"
	"encoding/base64"
	"image"
	"image/png"
	"strings"
	"testing"

	"stroka/internal/domain"
)

func TestImageDocumentsAndTextSaveGuard(t *testing.T) {
	var buffer bytes.Buffer
	if err := png.Encode(&buffer, image.NewRGBA(image.Rect(0, 0, 3, 2))); err != nil {
		t.Fatal(err)
	}
	storage := &memoryFiles{data: buffer.Bytes()}
	documents := NewDocuments(storage)
	doc, err := documents.Open("/tmp/Картинка.PNG")
	if err != nil || doc.Format != "image" || doc.Text != "" {
		t.Fatal(doc, err)
	}
	decoded, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(doc.ImageURL, "data:image/png;base64,"))
	if err != nil || !bytes.Equal(decoded, storage.data) {
		t.Fatal("изменены данные изображения", err)
	}
	before := append([]byte(nil), storage.data...)
	for _, d := range []domain.Document{doc, {Path: "/tmp/picture.png", Text: "испортить"}, {Path: "/tmp/text.txt", Text: "испортить", Format: "image"}} {
		if documents.Save(d) == nil {
			t.Fatal("изображение разрешено перезаписать текстом")
		}
		if !bytes.Equal(before, storage.data) {
			t.Fatal("ошибка изменила файл")
		}
	}
	storage.data = []byte("# Обычный текст\n<svg onload=\"alert(1)\"/>\n\tколонки")
	for _, path := range []string{"/tmp/log.TXT", "/tmp/config.json", "/tmp/без-расширения"} {
		doc, err = documents.Open(path)
		if err != nil || doc.Format != "text" || doc.ImageURL != "" || doc.Text != string(storage.data) {
			t.Fatal(doc, err)
		}
		doc.Text += "\nправка"
		if err = documents.Save(doc); err != nil {
			t.Fatal(err)
		}
	}
	for _, path := range []string{"a.md", "a.markdown", "a.puml"} {
		doc, err = documents.Open(path)
		if err != nil || doc.Format == "text" {
			t.Fatal(doc, err)
		}
	}
	storage.data = []byte{'a', 0, 'b'}
	if _, err = documents.Open("binary.bin"); err == nil {
		t.Fatal("двоичные данные открыты как текст")
	}
}

func TestImageValidationAndSVGIsolationPayload(t *testing.T) {
	storage := &memoryFiles{}
	documents := NewDocuments(storage)
	for _, data := range []string{"не изображение", "<html/>", `<svg xmlns="http://www.w3.org/2000/svg">`, `<!DOCTYPE svg><svg xmlns="http://www.w3.org/2000/svg"/>`, `<svg xmlns="http://www.w3.org/2000/svg"/><svg xmlns="http://www.w3.org/2000/svg"/>`} {
		storage.data = []byte(data)
		if _, err := documents.Open("a.svg"); err == nil {
			t.Fatal("приняты поврежденные данные", data)
		}
	}
	storage.data = []byte(`<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"><script>alert(1)</script><rect width="20" height="10"/></svg>`)
	doc, err := documents.Open("a.svg")
	if err != nil || !strings.HasPrefix(doc.ImageURL, "data:image/svg+xml;base64,") || doc.Text != "" {
		t.Fatal(doc, err)
	}
	storage.data = make([]byte, 32*1024*1024+1)
	if _, err = documents.Open("large.png"); err == nil {
		t.Fatal("потерян лимит размера")
	}
}

func TestSessionRestoresImageAndTextFromDisk(t *testing.T) {
	// Хранилище сеанса содержит пути; данные изображения читаются повторно с диска.
	storage := &memoryFiles{data: []byte(`<svg xmlns="http://www.w3.org/2000/svg" width="4" height="3"/>`)}
	session := NewSession(NewDocuments(storage), &memoryLastFile{state: domain.SessionState{Paths: []string{"/a.svg", "/a.txt"}, ActivePath: "/a.svg"}})
	restored, err := session.RestoreSession()
	if err != nil || len(restored.Documents) != 2 || restored.Documents[0].Format != "image" || restored.Documents[1].Format != "text" || restored.ActivePath != "/a.svg" {
		t.Fatal(restored, err)
	}
}
