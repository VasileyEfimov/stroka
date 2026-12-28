package codeindex

import (
	"context"
	"errors"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"

	"stroka/internal/domain"
)

type fakeEngine struct {
	index func(context.Context, string, func(int, int)) (Stats, error)
	query func(context.Context, string, Request) (Result, error)
}

func (f fakeEngine) Index(ctx context.Context, root string, progress func(int, int)) (Stats, error) {
	if f.index == nil {
		return Stats{}, nil
	}
	return f.index(ctx, root, progress)
}

func (f fakeEngine) Query(ctx context.Context, root string, q Request) (Result, error) {
	return f.query(ctx, root, q)
}

func TestLifecycle(t *testing.T) {
	a, b := t.TempDir(), t.TempDir()
	synctest.Test(t, func(t *testing.T) {
		var starts, stops atomic.Int32
		var events []Status
		m := New(fakeEngine{
			index: func(ctx context.Context, root string, progress func(int, int)) (Stats, error) {
				starts.Add(1)
				if root == b {
					return Stats{Files: 7, Reused: 7, Symbols: 11, Skipped: 2}, nil
				}
				progress(1, 3)
				<-ctx.Done()
				stops.Add(1)
				// Намеренно возвращаем запоздалый результат после отмены.
				progress(3, 3)
				return Stats{Files: 99}, nil
			},
			query: func(ctx context.Context, root string, q Request) (Result, error) {
				starts.Add(1)
				<-ctx.Done()
				stops.Add(1)
				return Result{Items: []Symbol{}}, nil
			},
		}, func(s Status) { events = append(events, s) })
		defer m.Shutdown()
		m.Select(a)
		m.Enable(b, true)
		m.Changed(domain.ProjectEvent{Files: []string{filepath.Join(a, "x.go")}})
		m.Status(a, true)
		synctest.Wait()
		if starts.Load() != 0 || len(events) != 0 {
			t.Fatal("анализ до явного включения")
		}
		if _, err := m.Navigate(a, Request{Kind: "search"}); err == nil {
			t.Fatal("запрос при выключенном анализе")
		}

		m.Enable(a, true)
		m.Enable(a, true)
		m.Select(a)
		synctest.Wait()
		if got := m.Status(a, false); !got.Running || got.Processed != 1 || got.Total != 3 || starts.Load() != 1 {
			t.Fatal(got)
		}
		query := make(chan error, 1)
		go func() { _, err := m.Navigate(a, Request{Kind: "search"}); query <- err }()
		synctest.Wait()
		m.Select(b)
		m.Enable(a, true)
		synctest.Wait()
		if err := <-query; !errors.Is(err, context.Canceled) || stops.Load() != 2 || starts.Load() != 2 {
			t.Fatalf("поздний запрос %v, запусков %d, отмен %d", err, starts.Load(), stops.Load())
		}
		if got := m.Status(a, true); got.Error == "" || got.Root != "" {
			t.Fatal("показано состояние чужого пространства", got)
		}
		if got := m.Status(b, true); got.Running || got.Ready {
			t.Fatal("смена корня должна выключать анализ", got)
		}
		m.Enable(b, true)
		synctest.Wait()
		if got := m.Status(b, false); !got.Ready || got.Running || got.Files != 7 || got.Symbols != 11 || got.Reused != 7 || got.Parsed != 0 || got.Skipped != 2 {
			t.Fatal(got)
		}
		for _, s := range events {
			if s.Files == 99 || s.Root == b && s.Running {
				t.Fatal("проявился поздний ответ или индикация проверки метаданных", s)
			}
		}

		m.Select(a)
		m.Enable(a, true)
		synctest.Wait()
		m.Enable(a, false)
		synctest.Wait()
		if got := m.Status(a, true); got.Running || got.Ready || stops.Load() != 3 {
			t.Fatal(got)
		}
		m.Enable(a, true)
		synctest.Wait()
		m.Shutdown()
		m.Enable(a, true)
		if starts.Load() != 5 || stops.Load() != 4 {
			t.Fatal(starts.Load(), stops.Load())
		}
	})
}

func TestDebounceAndRefresh(t *testing.T) {
	root := t.TempDir()
	synctest.Test(t, func(t *testing.T) {
		var calls atomic.Int32
		m := New(fakeEngine{index: func(ctx context.Context, root string, progress func(int, int)) (Stats, error) {
			switch calls.Add(1) {
			case 1:
				progress(0, 5)
				time.Sleep(2 * time.Second)
			case 2:
				return Stats{}, errors.New("повреждён индекс")
			}
			return Stats{Files: 5, Parsed: 5}, nil
		}}, nil)
		defer m.Shutdown()
		m.Select(root)
		m.Enable(root, true)
		synctest.Wait()
		change := func() {
			m.Changed(domain.ProjectEvent{Files: []string{filepath.Join(root, "вложенная", "src", "App.java")}})
		}
		for i := 0; i < 100; i++ {
			change()
		}
		time.Sleep(time.Second)
		if calls.Load() != 1 {
			t.Fatal("два одновременных обхода")
		}
		time.Sleep(2 * time.Second)
		synctest.Wait()
		if got := m.Status(root, false); calls.Load() != 2 || got.Error == "" || !got.Ready || got.Files != 5 || got.Running {
			t.Fatal("ошибка не должна затереть прошлый снимок", got, calls.Load())
		}
		m.Status(root, true)
		synctest.Wait()
		if got := m.Status(root, false); calls.Load() != 3 || got.Error != "" || got.Parsed != 5 {
			t.Fatal("повторная сверка", got)
		}
		change()
		time.Sleep(300 * time.Millisecond)
		change()
		time.Sleep(300 * time.Millisecond)
		if calls.Load() != 3 {
			t.Fatal("не объединены события сохранения и наблюдателя")
		}
		time.Sleep(200 * time.Millisecond)
		synctest.Wait()
		if calls.Load() != 4 {
			t.Fatal("пропущен отложенный запуск")
		}
		for i := 0; i < 40; i++ {
			change()
			time.Sleep(100 * time.Millisecond)
		}
		if calls.Load() != 5 {
			t.Fatal("при непрерывной записи сверка должна выполняться", calls.Load())
		}
		m.Enable(root, false)
		time.Sleep(time.Minute)
		if calls.Load() != 5 {
			t.Fatal("не отменён таймер")
		}
	})
}

func TestAffects(t *testing.T) {
	base := t.TempDir()
	root := filepath.Join(base, "project")
	for _, name := range []string{"a.go", "src/app.JAVA", "a.b/file.js", "nested/lib.mjs", "module.cjs", "cmake-build-tools.cpp"} {
		if !affects(root, domain.ProjectEvent{Files: []string{filepath.Join(root, name)}}) {
			t.Error(name)
		}
	}
	for _, name := range []string{"notes.md", "../project2/a.js", "lib.ts.map", "node_modules/app.js", "src/.git/a.go", "build/a.go", ".stroka/index/cache.go", ".stroka/.db/User.java", "vendor/go/a.go", "d/.codex/a.go", "config.stroka.json"} {
		path := filepath.Join(root, name)
		if affects(root, domain.ProjectEvent{Files: []string{path}, Removed: []string{path}, Tree: true}) {
			t.Error(name)
		}
	}
	if !affects(root, domain.ProjectEvent{Directories: []string{filepath.Join(root, "com.example")}}) {
		t.Error("перемещение поддерева")
	}
	if affects(root, domain.ProjectEvent{Directories: []string{filepath.Join(root, ".stroka", "index")}}) {
		t.Error("кеш")
	}
	for _, dir := range strings.Fields(".venv Venv __pycache__ .tox .nox .pytest_cache .mypy_cache .ruff_cache .cache .next .nuxt .dart_tool .build .swiftpm CMakeFiles cmake-build-debug") {
		path := filepath.Join(root, "sub", dir, "nested")
		if affects(root, domain.ProjectEvent{Full: true, Scope: domain.ProjectScope{Path: path},
			Directories: []string{path}, Files: []string{filepath.Join(path, "main.py")}}) {
			t.Errorf("лишний обход для %q", dir)
		}
	}
	if !affects(root, domain.ProjectEvent{Full: true, Scope: domain.ProjectScope{Path: base}}) || affects(root, domain.ProjectEvent{Full: true, Scope: domain.ProjectScope{Path: filepath.Join(base, "other")}}) {
		t.Error("область подписки")
	}
}

func TestLanguageExtensions(t *testing.T) {
	root := t.TempDir()
	for _, ext := range strings.Fields("go java js cjs mjs jsx ts mts cts tsx py pyi pyw rs c h cpp cxx cc hpp hxx hh cs kt kts php rb html htm css sql sh bash lua swift dart") {
		path := "src/app." + strings.ToUpper(ext)
		if !affects(root, domain.ProjectEvent{Files: []string{filepath.Join(root, path)}}) {
			t.Errorf("нет реакции на изменение %s", path)
		}
		q := Request{Kind: "definition", Path: path, Overlays: []Overlay{{Path: "other." + ext}}}
		if err := q.validate(); err != nil {
			t.Errorf("запрос по %s: %v", path, err)
		}
		if err := q.validateResult(Result{Items: []Symbol{{Name: "X", Path: path, End: 1, Line: 1}}}); err != nil {
			t.Errorf("переход в %s: %v", path, err)
		}
	}
}

func TestValidateNavigation(t *testing.T) {
	for _, path := range []string{"/abs/main.go", "../app.js", "a/../a.go", "lib//sample.js", "dir/./s.java", "C:/tmp/file.go", `dir\escape.go`, "a\x00b.java", ".git/content.go", ".stroka/a.go", "other.md"} {
		if (Request{Kind: "outline", Path: path}).validate() == nil {
			t.Errorf("путь %q пропущен", path)
		}
	}
	for _, q := range []Request{{Kind: "bad", Path: "x.go"}, {Kind: "definition", Path: "a.go", Offset: 4}, {Kind: "search", Text: "bad"}, {Kind: "search", Overlays: []Overlay{{Path: "../a.js"}}}, {Kind: "search", Overlays: make([]Overlay, 513)}, {Kind: "outline", Path: "a.go", Text: strings.Repeat("x", 8<<20+1)}, {Kind: "search", Overlays: []Overlay{{Path: "a.js", Text: strings.Repeat("a", 8<<20)}, {Path: "b.js", Text: "a"}}}} {
		if q.validate() == nil {
			t.Errorf("неверный запрос %s", q.Kind)
		}
	}
	for _, q := range []Request{{Kind: "search"}, {Kind: "definition", Path: "名.java", Text: "🙂A", Offset: 2, Overlays: []Overlay{{Path: "b.js", Text: "я"}}}, {Kind: "implementation", Path: "x.go"}} {
		if err := q.validate(); err != nil {
			t.Error(q, err)
		}
	}
}

func TestUsageCoordinates(t *testing.T) {
	q := Request{Kind: "usages", Path: "Repo.java", Text: "void 𐐀() {}", Offset: 5}
	if err := q.validate(); err != nil {
		t.Fatal(err)
	}
	item := Symbol{Path: "Test.java", Name: "𐐀", Kind: "usage", Start: 20, End: 22, Line: 2}
	if err := q.validateResult(Result{Items: []Symbol{item}}); err != nil {
		t.Fatal(err)
	}
	for _, invalid := range []Symbol{
		{Path: item.Path, Name: item.Name, Kind: "method", Start: 20, End: 22, Line: 2},
		{Path: item.Path, Name: item.Name, Kind: "usage", Start: 20, End: 21, Line: 2},
		{Path: item.Path, Name: item.Name, Kind: "usage", Start: 8 << 20, End: 8<<20 + 2, Line: 2},
		{Path: "../Test.java", Name: item.Name, Kind: "usage", Start: 20, End: 22, Line: 2},
	} {
		if q.validateResult(Result{Items: []Symbol{invalid}}) == nil {
			t.Fatalf("принято неверное место использования %+v", invalid)
		}
	}
}

func TestValidateResponse(t *testing.T) {
	root := t.TempDir()
	m := New(fakeEngine{query: func(_ context.Context, _ string, q Request) (Result, error) {
		return Result{Items: []Symbol{{Path: q.Query, Name: "name", Line: 1, Start: 1, End: 5}}}, nil
	}}, nil)
	defer m.Shutdown()
	m.Select(root)
	m.Enable(root, true)
	for _, path := range []string{"../b.go", "b.go", "a.go"} {
		_, err := m.Navigate(root, Request{Kind: "outline", Path: "a.go", Text: " name", Query: path})
		if (path == "a.go") != (err == nil) {
			t.Error(path, err)
		}
	}
}

func TestEventMayReadStatusAndDisable(t *testing.T) {
	root := t.TempDir()
	synctest.Test(t, func(t *testing.T) {
		var m *Manager
		var events []bool
		m = New(fakeEngine{index: func(ctx context.Context, root string, progress func(int, int)) (Stats, error) {
			progress(0, 1)
			return Stats{Parsed: 1, Files: 1}, nil
		}}, func(status Status) {
			events = append(events, status.Running)
			if m.Status(root, false) != status {
				t.Error("снимок отличается от события")
			}
			if status.Running {
				m.Enable(root, false)
			}
		})
		defer m.Shutdown()
		m.Select(root)
		m.Enable(root, true)
		synctest.Wait()
		if len(events) != 2 || !events[0] || events[1] {
			t.Fatal(events)
		}
	})
}
