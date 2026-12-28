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
		}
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
