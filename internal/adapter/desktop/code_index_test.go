package desktop

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"testing/synctest"
	"time"

	"stroka/internal/infrastructure/projectwatch"
	"stroka/internal/usecase/codeindex"
)

type indexProbe chan string

func (p indexProbe) Index(ctx context.Context, root string, progress func(int, int)) (codeindex.Stats, error) {
	select {
	case p <- root:
	case <-ctx.Done():
		return codeindex.Stats{}, ctx.Err()
	}
	return codeindex.Stats{Files: 1, Reused: 1}, nil
}

func (p indexProbe) Query(context.Context, string, codeindex.Request) (codeindex.Result, error) {
	return codeindex.Result{Items: []codeindex.Symbol{}}, nil
}

func TestCodeIndexWorkspaceCommands(t *testing.T) {
	root, second := t.TempDir(), t.TempDir()
	app := windowApp(t.TempDir())
	p := make(indexProbe, 10)
	app.ConfigureCodeIndex(p)
	c := app.Commands()
	synctest.Test(t, func(t *testing.T) {
		defer app.Shutdown(t.Context())
		state, err := c.WorkspaceAttach(root)
		if err != nil {
			t.Fatal(err)
		}
		root = state.Root
		c.CodeAnalysis(second, true)
		c.CodeIndexStatus(root, true)
		time.Sleep(time.Second)
		if len(p) != 0 {
			t.Fatal("анализ до явного включения")
		}
		c.CodeAnalysis(root, true)
		synctest.Wait()
		if _, err := c.WorkspaceOpen(root, false, false); err != nil {
			t.Fatal(err)
		}
		synctest.Wait()
		if got := c.CodeIndexStatus(root, false); !got.Ready || got.Reused != 1 || len(p) != 1 {
			t.Fatal("повторное открытие того же пространства", got, len(p))
		}
		path := filepath.Join(root, "main.go")
		if _, err := c.SaveTyped(path, "package p", false, nil, "text"); err != nil {
			t.Fatal(err)
		}
		time.Sleep(time.Second)
		if len(p) != 2 {
			t.Fatal("сохранение без наблюдателя", len(p))
		}
		if err := c.Autosave(path, "package q", "package p", "text"); err != nil {
			t.Fatal(err)
		}
		time.Sleep(time.Second)
		if len(p) != 3 {
			t.Fatal("автосохранение без наблюдателя", len(p))
		}
		if err := c.Autosave(path, "package q", "package q", "text"); err != nil {
			t.Fatal(err)
		}
		if _, err := c.Save(filepath.Join(root, "notes.md"), "текст", false, nil); err != nil {
			t.Fatal(err)
		}
		time.Sleep(time.Second)
		if _, err := c.CodeNavigate(root, codeindex.Request{Kind: "search"}); err != nil {
			t.Fatal(err)
		}
		state, err = c.WorkspaceAttach(second)
		if err != nil {
			t.Fatal(err)
		}
		second = state.Root
		c.CodeAnalysis(root, true)
		if _, err := c.CodeNavigate(root, codeindex.Request{Kind: "search"}); err == nil {
			t.Fatal("принята команда прежнего пространства")
		}
		if got := c.CodeIndexStatus(second, true); got.Ready || got.Running || got.Root != second {
			t.Fatal(got)
		}
		synctest.Wait()
		if len(p) != 3 {
			t.Fatal("лишний запуск", len(p))
		}
		c.CodeAnalysis(second, true)
		synctest.Wait()
		if got := c.CodeIndexStatus(second, false); !got.Ready || len(p) != 4 {
			t.Fatal("анализ во втором пространстве", got, len(p))
		}
	})
}

func TestCodeIndexProjectWatch(t *testing.T) {
	app := windowApp(t.TempDir())
	p := make(indexProbe, 20)
	app.ConfigureCodeIndex(p)
	app.ConfigureProjects(&projectwatch.Manager{})
	defer app.Shutdown(t.Context())
	c := app.Commands()
	state, err := c.WorkspaceAttach(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	root := state.Root
	src := filepath.Join(root, "com.example", "src")
	if err := os.MkdirAll(src, 0700); err != nil {
		t.Fatal(err)
	}
	if len(c.GitObserve(root, nil)) == 0 {
		t.Fatal("отсутствует подписка")
	}
	await := func() {
		t.Helper()
		select {
		case got := <-p:
			if got != root {
				t.Fatal(got)
			}
		case <-time.After(5 * time.Second):
			t.Fatal("наблюдатель не передал событие индексатору")
		}
	}
	quiet := func() {
		t.Helper()
		select {
		case <-p:
			t.Fatal("лишний вызов анализатора")
		case <-time.After(time.Second):
		}
	}
	c.CodeAnalysis(root, true)
	await()
	write := func(name string) {
		t.Helper()
		if err := os.WriteFile(name, []byte("текст"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	cache := filepath.Join(root, ".stroka", "index")
	if err := os.MkdirAll(cache, 0700); err != nil {
		t.Fatal(err)
	}
	write(filepath.Join(cache, "chunk.js"))
	md := filepath.Join(src, "notes.md")
	write(md)
	if err := os.Remove(md); err != nil {
		t.Fatal(err)
	}
	quiet()
	file := filepath.Join(src, "X.java")
	write(file)
	await()
	if _, err := c.SaveTyped(file, "class X {}", false, nil, "text"); err != nil {
		t.Fatal(err)
	}
	await()
	quiet()
	if err := os.Rename(filepath.Dir(src), filepath.Join(root, "com.moved")); err != nil {
		t.Fatal(err)
	}
	await()
	if err := os.Remove(filepath.Join(root, "com.moved", "src", "X.java")); err != nil {
		t.Fatal(err)
	}
	await()
}
