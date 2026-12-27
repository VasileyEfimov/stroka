package files

import (
	"os"
	"path/filepath"
	"reflect"
	"stroka/internal/domain"
	"sync"
	"testing"
)

func TestSessionStorage(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "stroka")
	store := &Session{Directory: dir}
	if path, err := store.Load(); len(path.Paths) != 0 || err != nil {
		t.Fatalf("первый запуск: %v %v", path, err)
	}
	path := "/tmp/заметка с пробелами.md"
	if err := store.Store(domain.SessionState{Paths: []string{path}, ActivePath: path}); err != nil {
		t.Fatal(err)
	}
	restarted := &Session{Directory: dir}
	if actual, err := restarted.Load(); actual.ActivePath != path || !reflect.DeepEqual(actual.Paths, []string{path}) || err != nil {
		t.Fatalf("перезапуск: %v %v", actual, err)
	}
	info, err := os.Stat(filepath.Join(dir, "session.json"))
	if err != nil {
		t.Fatal(err)
	}
	if info.Mode().Perm() != 0600 {
		t.Fatalf("слишком широкие права: %v", info.Mode())
	}
	var wg sync.WaitGroup
	for i := 0; i < 10; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if err := store.Store(domain.SessionState{Paths: []string{path}, ActivePath: path}); err != nil {
				t.Error(err)
			}
			if _, err := store.Load(); err != nil {
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	if err := store.Store(domain.SessionState{Paths: []string{}}); err != nil {
		t.Fatal(err)
	}
	if actual, err := restarted.Load(); len(actual.Paths) != 0 || actual.ActivePath != "" || err != nil {
		t.Fatalf("пустой путь: %v %v", actual, err)
	}
	if err := os.WriteFile(filepath.Join(dir, "session.json"), []byte("{"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := store.Load(); err == nil {
		t.Fatal("поврежденная конфигурация не обнаружена")
	}
}

func TestSessionWriteFailure(t *testing.T) {
	path := filepath.Join(t.TempDir(), "file")
	if err := os.WriteFile(path, nil, 0600); err != nil {
		t.Fatal(err)
	}
	store := &Session{Directory: path}
	if err := store.Store(domain.SessionState{Paths: []string{"/note.md"}, ActivePath: "/note.md"}); err == nil {
		t.Fatal("нет ошибки создания каталога")
	}
}

func TestSessionMultipleAndLegacy(t *testing.T) {
	dir := t.TempDir()
	store := &Session{Directory: dir}
	old := []byte(`{"path":"/old.md"}`)
	if err := os.WriteFile(filepath.Join(dir, "session.json"), old, 0600); err != nil {
		t.Fatal(err)
	}
	state, err := store.Load()
	if err != nil || state.ActivePath != "/old.md" || !reflect.DeepEqual(state.Paths, []string{"/old.md"}) {
		t.Fatalf("прежняя настройка: %#v %v", state, err)
	}
	expected := domain.SessionState{Paths: []string{"/two.puml", "/one.md"}, ActivePath: "/one.md"}
	if err = store.Store(expected); err != nil {
		t.Fatal(err)
	}
	state, err = (&Session{Directory: dir}).Load()
	if err != nil || !reflect.DeepEqual(state, expected) {
		t.Fatalf("новый запуск: %#v %v", state, err)
	}
	if err = os.WriteFile(filepath.Join(dir, "session.json"), []byte(`{"paths":[],"path":"/old.md"}`), 0600); err != nil {
		t.Fatal(err)
	}
	state, err = store.Load()
	if err != nil || len(state.Paths) != 0 {
		t.Fatalf("пустой список подменен прежним файлом: %#v %v", state, err)
	}
}

func TestConcurrentSessionSnapshots(t *testing.T) {
	store := &Session{Directory: t.TempDir()}
	states := []domain.SessionState{
		{Paths: []string{"/one.md", "/two.puml"}, ActivePath: "/two.puml"},
		{Paths: []string{"/three.md"}, ActivePath: "/three.md"},
	}
	var wg sync.WaitGroup
	for i := 0; i < 20; i++ {
		wg.Add(1)
		go func(state domain.SessionState) {
			defer wg.Done()
			if err := store.Store(state); err != nil {
				t.Error(err)
			}
			loaded, err := store.Load()
			if err != nil || (!reflect.DeepEqual(loaded, states[0]) && !reflect.DeepEqual(loaded, states[1])) {
				t.Errorf("частичный снимок: %#v %v", loaded, err)
			}
		}(states[i%2])
	}
	wg.Wait()
}
