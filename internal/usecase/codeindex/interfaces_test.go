package codeindex

import (
	"context"
	"errors"
	"strings"
	"testing"
	"testing/synctest"
)

func TestInterfacesIndependentCancellation(t *testing.T) {
	root, other := t.TempDir(), t.TempDir()
	synctest.Test(t, func(t *testing.T) {
		proceed := make(chan struct{})
		m := New(fakeEngine{query: func(ctx context.Context, _ string, q Request) (Result, error) {
			select {
			case <-ctx.Done():
			case <-proceed:
			}
			// Даже при запоздалом успешном ответе должна победить отмена.
			return Result{Items: []Symbol{}}, nil
		}}, nil)
		defer m.Shutdown()
		m.Select(root)
		m.Enable(root, true)
		start := func(kind string) <-chan error {
			result := make(chan error, 1)
			go func() {
				_, err := m.Navigate(root, Request{Kind: kind, Path: "a.go", Text: "type Repo interface {}"})
				result <- err
			}()
			synctest.Wait()
			return result
		}
		canceled := func(done <-chan error) {
			t.Helper()
			select {
			case err := <-done:
				if !errors.Is(err, context.Canceled) {
					t.Fatal(err)
				}
			default:
				t.Fatal("не отменён предыдущий запрос")
			}
		}
		interactive := start("definition")
		background := start("interfaces")
		if len(interactive) != 0 || len(background) != 0 {
			t.Fatal("стрелки отменили переход по F12")
		}
		next := start("implementation")
		canceled(interactive)
		up := start("parent")
		canceled(next)
		if len(background) != 0 {
			t.Fatal("переход по иерархии отменил стрелки")
		}
		markers := start("interfaces")
		canceled(background)
		close(proceed)
		if err := <-up; err != nil {
			t.Fatal(err)
		}
		if err := <-markers; err != nil {
			t.Fatal(err)
		}
		proceed = make(chan struct{})
		for _, stop := range []func(){func() { m.Enable(root, false) }, func() { m.Select(other) }, m.Shutdown} {
			m.Select(root)
			m.Enable(root, true)
			interactive, background = start("implementation"), start("interfaces")
			stop()
			synctest.Wait()
			canceled(interactive)
			canceled(background)
		}
	})
}

func TestInterfacesValidate(t *testing.T) {
	q := Request{Kind: "interfaces", Path: "a/Repo.java", Text: "// 😀\r\ninterface Репо {\n  void foo();\n}\n"}
	if err := q.validate(); err != nil {
		t.Fatal(err)
	}
	for _, bad := range []Request{
		{Kind: "interfaces"},
		{Kind: "interfaces", Path: "a/../Repo.java"},
		{Kind: "interfaces", Path: q.Path, Overlays: []Overlay{{Path: "other.java", Text: "class Other {}"}}},
	} {
		if bad.validate() == nil {
			t.Errorf("принят недопустимый запрос %+v", bad)
		}
	}
	typ := Symbol{Path: q.Path, Kind: "interface", Name: "Репо", Start: 16, End: 20, Line: 2}
	method := Symbol{Path: q.Path, Kind: "method", Name: "foo", Start: 30, End: 33, Line: 3}
	if err := q.validateResult(Result{Items: []Symbol{typ, method}, Truncated: true}); err != nil {
		t.Fatal(err)
	}
	for _, mutate := range []func(*Symbol){
		func(s *Symbol) { s.Path = "" }, func(s *Symbol) { s.Path = "other.java" },
		func(s *Symbol) { s.Kind = "field" }, func(s *Symbol) { s.Kind = "" },
		func(s *Symbol) { s.Direction = "sideways" },
		func(s *Symbol) { s.Direction = "up"; s.Kind = "lambda" },
		func(s *Symbol) { s.Start = -1 }, func(s *Symbol) { s.Start = 4 }, func(s *Symbol) { s.End = 100 },
		func(s *Symbol) { s.End = s.Start }, func(s *Symbol) { s.End-- },
		func(s *Symbol) { s.Line = 0 }, func(s *Symbol) { s.Line++ },
		func(s *Symbol) { s.Name = "" }, func(s *Symbol) { s.Name = "bar" },
	} {
		item := typ
		mutate(&item)
		if q.validateResult(Result{Items: []Symbol{item}}) == nil {
			t.Errorf("принят недопустимый символ %+v", item)
		}
	}
}

func TestHierarchyMarkers(t *testing.T) {
	q := Request{Kind: "interfaces", Path: "Test.JAVA", Text: "// 😀\r\nA B ->"}
	typ := Symbol{Path: q.Path, Kind: "class", Direction: "both", Name: "A", Start: 6, End: 7, Line: 2}
	method := Symbol{Path: q.Path, Kind: "method", Direction: "down", Name: "B", Start: 8, End: 9, Line: 2}
	lambda := Symbol{Path: q.Path, Kind: "lambda", Direction: "up", Name: "->", Start: 10, End: 12, Line: 2}
	for _, kind := range []string{"class", "struct", "type", "interface", "record", "enum"} {
		typ.Kind = kind
		if err := q.validateResult(Result{Items: []Symbol{typ, method, lambda}}); err != nil {
			t.Fatalf("%s: %v", kind, err)
		}
	}
	for _, items := range [][]Symbol{{typ, typ}, {lambda, method}} {
		if q.validateResult(Result{Items: items}) == nil {
			t.Fatal("пропущены повтор или перестановка диапазонов")
		}
	}
	for _, direction := range []string{"", "both", "down"} {
		invalid := lambda
		invalid.Direction = direction
		if q.validateResult(Result{Items: []Symbol{invalid}}) == nil {
			t.Fatal("неверное направление перехода у лямбды", direction)
		}
	}
	q.Path, lambda.Path = "test.go", "test.go"
	if q.validateResult(Result{Items: []Symbol{lambda}}) == nil {
		t.Fatal("принята Java-лямбда в файле Go")
	}
}

func TestParentOverlays(t *testing.T) {
	q := Request{Kind: "parent", Path: "src/Impl.java", Text: "class Impl extends Base {}", Offset: 6,
		Overlays: []Overlay{{Path: "src/Base.java", Text: "abstract class Base {}"}}}
	if err := q.validate(); err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{"../Base.java", ".stroka/Base.java", q.Path} {
		q.Overlays[0].Path = path
		if q.validate() == nil {
			t.Fatal("недопустимый путь", path)
		}
	}
}

func TestInterfacesLimit(t *testing.T) {
	const count = 16_384
	q := Request{Kind: "interfaces", Path: "a.go", Text: strings.Repeat("X ", count+1)}
	items := make([]Symbol, count+1)
	for i := range items {
		items[i] = Symbol{Path: q.Path, Kind: "method", Name: "X", Start: 2 * i, End: 2*i + 1, Line: 1}
	}
	for _, tc := range []struct {
		kind  string
		limit int
	}{{"interfaces", count}, {"outline", 200}, {"implementation", 200}, {"parent", 200}} {
		q.Kind = tc.kind
		if err := q.validateResult(Result{Items: items[:tc.limit]}); err != nil {
			t.Fatal(tc, err)
		}
		if q.validateResult(Result{Items: items[:tc.limit+1]}) == nil {
			t.Fatal("превышение лимита", tc)
		}
	}
}
