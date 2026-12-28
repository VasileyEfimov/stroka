package indexcli

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"stroka/internal/usecase/codeindex"
)

// Текущий документ и изменённая вкладка затеняют записи на диске.
// Сохранённый вызов из другого файла должен остаться доступным.
func TestRealUsages(t *testing.T) {
	program := os.Getenv("STROKA_TEST_INDEX")
	if program == "" {
		t.Skip("укажите абсолютный путь к локальной сборке Rust в STROKA_TEST_INDEX")
	}
	root := indexRoot(t)
	for path, text := range map[string]string{
		"client.go": "package p\nfunc call(s Store, d Disk) { s.Save(); d.Save() }",
		"disk.go":   "package p\ntype Disk struct{}\nfunc (Disk) Save(){}",
		"draft.go":  "package p\nfunc f(s Store){s.Save();s.Save()}",
	} {
		if err := os.WriteFile(filepath.Join(root, path), []byte(text), 0600); err != nil {
			t.Fatal(err)
		}
	}
	cli := Local{Path: func() (string, error) { return program, nil }}
	if _, err := cli.Index(t.Context(), root, nil); err != nil {
		t.Fatal(err)
	}
	doc := "package p\ntype Store interface{ Save() }"
	draft := "package p\n// 😀 Save()\nfunc draft(s Store){ s.Save() }"
	req := codeindex.Request{Kind: "usages", Path: "store.go", Text: doc, Offset: strings.Index(doc, "Save"),
		Overlays: []codeindex.Overlay{{Path: "draft.go", Text: draft}}}
	result, err := cli.Query(t.Context(), root, req)
	if err != nil || len(result.Items) != 2 || result.Truncated {
		t.Fatal(err, result)
	}
	a, b := result.Items[0], result.Items[1]
	if a.Path != "draft.go" || a.Name != "Save" || a.Kind != "usage" || a.Owner != "Store" || a.Line != 3 || a.Signature != "func draft(s Store){ s.Save() }" || b.Path != "client.go" || b.Line != 2 {
		t.Fatalf("неверные места использования %+v", result.Items)
	}
	req.Path, req.Text, req.Offset = a.Path, draft, a.Start
	req.Overlays = []codeindex.Overlay{{Path: "store.go", Text: doc}}
	again, err := cli.Query(t.Context(), root, req)
	if err != nil || len(again.Items) != 2 || again.Items[0] != a || again.Items[1] != b {
		t.Fatal(err, again)
	}
}

// Проверяем смещения именно из ответа для стрелок, включая текст с
// символом вне BMP перед объявлением. Исходник интерфейса ещё не сохранён.
func TestRealInterfaces(t *testing.T) {
	program := os.Getenv("STROKA_TEST_INDEX")
	if program == "" {
		t.Skip("укажите абсолютный путь к локальной сборке Rust в STROKA_TEST_INDEX")
	}
	root := indexRoot(t)
	for path, body := range map[string]string{
		"local.go":   "package p\ntype Local struct{}\nfunc (Local) Save(k string) bool { return true }\nfunc (Local) Close() error { return nil }",
		"Local.java": "class Local implements Repo { @Override public boolean save(String k) { return true; } public boolean save(int k) {return false;} }",
	} {
		if err := os.WriteFile(filepath.Join(root, path), []byte(body), 0600); err != nil {
			t.Fatal(err)
		}
	}
	ready := make(chan codeindex.Status, 1)
	manager := codeindex.New(Local{Path: func() (string, error) { return program, nil }}, func(s codeindex.Status) {
		if !s.Running {
			ready <- s
		}
	})
	defer manager.Shutdown()
	manager.Select(root)
	manager.Enable(root, true)
	select {
	case state := <-ready:
		if !state.Ready || state.Error != "" || state.Files != 2 {
			t.Fatal(state)
		}
	case <-time.After(15 * time.Second):
		t.Fatal("анализ не завершился")
	}
	for _, tc := range []struct {
		path, body, implementation string
		methods                    int
	}{
		{"repo.go", "// 😀\npackage p\ntype Repo interface {Save(key string) bool; Close() error}", "local.go", 2},
		{"Repo.java", "// 😀\ninterface Repo { boolean save(String key); }", "Local.java", 1},
	} {
		req := codeindex.Request{Kind: "interfaces", Path: tc.path, Text: tc.body}
		markers, err := manager.Navigate(root, req)
		if err != nil || len(markers.Items) != tc.methods+1 || markers.Truncated {
			t.Fatal(tc.path, err, markers)
		}
		for i, marker := range markers.Items {
			if i == 0 && (marker.Kind != "interface" || marker.Name != "Repo") || i > 0 && marker.Kind != "method" {
				t.Fatal(tc.path, marker)
			}
			req.Kind = "implementation"
			req.Offset = marker.Start
			hits, err := manager.Navigate(root, req)
			if err != nil || len(hits.Items) != 1 || hits.Items[0].Path != tc.implementation {
				t.Fatal(tc.path, marker, err, hits)
			}
			target := hits.Items[0]
			if i == 0 && target.Name != "Local" || i > 0 && (target.Owner != "Local" || target.Name != marker.Name) {
				t.Fatal(tc.path, marker, target)
			}
			// Обратный переход из сохранённой реализации должен учитывать
			// определение, которое ещё не попало на диск.
			body, err := os.ReadFile(filepath.Join(root, target.Path))
			if err != nil {
				t.Fatal(err)
			}
			back, err := manager.Navigate(root, codeindex.Request{
				Kind: "parent", Path: target.Path, Text: string(body), Offset: target.Start,
				Overlays: []codeindex.Overlay{{Path: tc.path, Text: tc.body}},
			})
			if err != nil || len(back.Items) != 1 || back.Items[0].Path != tc.path ||
				back.Items[0].Start != marker.Start || back.Items[0].End != marker.End || back.Items[0].Name != marker.Name {
				t.Fatal(tc.path, marker, err, back)
			}
		}
	}
	lambda := codeindex.Request{Kind: "interfaces", Path: "Job.java", Text: "// 😀\nclass Job { Repo task = k -> true; }"}
	arrows, err := manager.Navigate(root, lambda)
	if err != nil || len(arrows.Items) != 1 || arrows.Items[0].Name != "->" || arrows.Items[0].Direction != "up" {
		t.Fatal(err, arrows)
	}
	lambda.Kind, lambda.Offset = "parent", arrows.Items[0].Start
	lambda.Overlays = []codeindex.Overlay{{Path: "Repo.java", Text: "interface Repo { boolean save(String key); }"}}
	methods, err := manager.Navigate(root, lambda)
	if err != nil || len(methods.Items) != 1 || methods.Items[0].Path != "Repo.java" || methods.Items[0].Name != "save" {
		t.Fatal(err, methods)
	}
	// Одно чрезмерно длинное имя не должно лишить стрелок остальной файл.
	var source strings.Builder
	fmt.Fprintf(&source, "package p\ntype Example interface {\n%s()\n", strings.Repeat("X", 513))
	for i := range 256 {
		fmt.Fprintf(&source, "Method%d()\n", i)
	}
	source.WriteString("}\n")
	markers, err := manager.Navigate(root, codeindex.Request{Kind: "interfaces", Path: "large.go", Text: source.String()})
	if err != nil || len(markers.Items) != 257 || !markers.Truncated || markers.Items[256].Name != "Method255" {
		t.Fatal(err, len(markers.Items), markers.Truncated)
	}
}
