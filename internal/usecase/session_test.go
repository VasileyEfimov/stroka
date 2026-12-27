package usecase

import (
	"errors"
	"stroka/internal/domain"
	"testing"
)

type memoryLastFile struct {
	state domain.SessionState
	err   error
}

func (s *memoryLastFile) Load() (domain.SessionState, error) { return s.state, s.err }
func (s *memoryLastFile) Update(change func(*domain.SessionState)) error {
	if s.err != nil {
		return s.err
	}
	change(&s.state)
	return nil
}

type sessionFiles struct{ data map[string]string }

func (f sessionFiles) Read(path string) ([]byte, error) {
	text, ok := f.data[path]
	if !ok {
		return nil, errors.New("файл отсутствует")
	}
	return []byte(text), nil
}
func (f sessionFiles) Write(path string, data []byte) error { f.data[path] = string(data); return nil }

func TestSessionRestore(t *testing.T) {
	files := sessionFiles{data: map[string]string{"/note.md": "# С диска"}}
	store := &memoryLastFile{}
	session := NewSession(NewDocuments(files), store)
	doc, err := session.Restore()
	if err != nil || doc != nil {
		t.Fatalf("пустая сессия: %v %v", doc, err)
	}
	if err := session.Remember("/note.md"); err != nil {
		t.Fatal(err)
	}
	doc, err = session.Restore()
	if err != nil || *doc != (domain.Document{Path: "/note.md", Text: "# С диска", Format: "md"}) {
		t.Fatalf("восстановление: %v %v", doc, err)
	}
	files.data["/note.md"] = "Изменён извне"
	doc, err = session.Restore()
	if err != nil || doc.Text != "Изменён извне" {
		t.Fatalf("нужен актуальный файл: %v %v", doc, err)
	}
	delete(files.data, "/note.md")
	if _, err = session.Restore(); err == nil {
		t.Fatal("нет ошибки отсутствующего файла")
	}
	store.err = errors.New("ошибка конфигурации")
	if _, err = session.Restore(); err == nil {
		t.Fatal("нет ошибки хранилища")
	}
	if err = session.Remember(""); err == nil {
		t.Fatal("ошибка записи потеряна")
	}
}

func TestSessionRestoresAllInOrderWithPartialFailure(t *testing.T) {
	files := sessionFiles{data: map[string]string{"/one.md": "Первый", "/two.puml": "@startuml\n@enduml", "/bad.md": string([]byte{0xff})}}
	store := &memoryLastFile{}
	session := NewSession(NewDocuments(files), store)
	if err := session.RememberSession([]string{"/two.puml", "", "/missing.md", "/bad.md", "/one.md", "/two.puml"}, "/one.md"); err != nil {
		t.Fatal(err)
	}
	state, err := session.RestoreSession()
	if err != nil || len(state.Documents) != 2 || state.Documents[0].Path != "/two.puml" || state.Documents[1].Path != "/one.md" || state.ActivePath != "/one.md" || len(state.Warnings) != 2 {
		t.Fatalf("восстановление: %#v %v", state, err)
	}
	if err = session.RememberSession([]string{"/missing.md", "/one.md"}, "/missing.md"); err != nil {
		t.Fatal(err)
	}
	state, err = session.RestoreSession()
	if err != nil || state.ActivePath != "/one.md" {
		t.Fatalf("замена отсутствующей активной: %#v %v", state, err)
	}
	files.data["/one.md"] = "Новая версия с диска"
	state, err = session.RestoreSession()
	if err != nil || state.Documents[0].Text != "Новая версия с диска" {
		t.Fatalf("актуальный текст: %#v %v", state, err)
	}
	if err = session.RememberSession(nil, ""); err != nil {
		t.Fatal(err)
	}
	state, err = session.RestoreSession()
	if err != nil || len(state.Documents) != 0 || state.ActivePath != "" {
		t.Fatalf("пустая сессия: %#v %v", state, err)
	}
	store.err = errors.New("ошибка конфигурации")
	if _, err = session.RestoreSession(); err == nil {
		t.Fatal("ошибка конфигурации потеряна")
	}
}

func TestWorkspaceSessions(t *testing.T) {
	store := &memoryLastFile{state: domain.SessionState{Paths: []string{"/old.md"}}}
	session := NewSession(NewDocuments(sessionFiles{data: map[string]string{"/old.md": "традиционная сессия", "/a.md": "один", "/b.md": "два"}}), store)
	check := func(root string, startup bool, active string, count int) {
		t.Helper()
		restored, err := session.RestoreWorkspaceSession(root, startup)
		if err != nil || len(restored.Documents) != count || restored.ActivePath != active {
			t.Fatalf("%q: %#v %v", root, restored, err)
		}
	}
	check("/a", true, "/old.md", 1)
	check("/b", false, "", 0)
	done := make(chan error, 2)
	go func() { done <- session.RememberWorkspaceSession("/a", []string{"/a.md", "/b.md", "/a.md"}, "/b.md") }()
	go func() { done <- session.RememberWorkspaceSession("/b", []string{"/a.md"}, "/a.md") }()
	for i := 0; i < 2; i++ {
		if err := <-done; err != nil {
			t.Fatal(err)
		}
	}
	check("/a", true, "/b.md", 2)
	check("/b", false, "/a.md", 1)
	check("/new", true, "", 0)
	if err := session.RememberWorkspaceSession("/a", nil, ""); err != nil {
		t.Fatal(err)
	}
	check("/a", true, "", 0)
	check("/b", true, "/a.md", 1)
	check("", true, "/old.md", 1)
}
