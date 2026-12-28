package indexcli

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"stroka/internal/usecase/codeindex"
)

// Имитируем протокол нативного анализатора отдельным процессом теста.
// В аргументах разрешена только операция, данные поступают через stdin.
func TestMain(m *testing.M) {
	if os.Getenv("STROKA_FAKE_INDEX") != "1" {
		os.Exit(m.Run())
	}
	var in input
	if len(os.Args) != 2 || json.NewDecoder(os.Stdin).Decode(&in) != nil {
		os.Exit(2)
	}
	switch in.Root {
	case "cancel":
		time.Sleep(time.Minute)
	case "error":
		fmt.Fprint(os.Stderr, "ошибка чтения")
		os.Exit(1)
	case "memory":
		fmt.Fprint(os.Stderr, os.Getenv("STROKA_INDEX_MEMORY_MIB"))
		os.Exit(1)
	case "oom":
		fmt.Fprint(os.Stderr, "memory allocation of 4096 bytes failed")
		os.Exit(1)
	case "tree-sitter-oom":
		fmt.Fprint(os.Stderr, "tree-sitter failed to allocate 88 bytes")
		os.Exit(1)
	case "oversize":
		fmt.Print(`{"items":[{"start":0,"name":"`, strings.Repeat("x", 8<<20), `"}]}`)
	case "stderr":
		fmt.Fprint(os.Stderr, strings.Repeat("x", 128<<10))
		os.Exit(1)
	case "проект с пробелами":
		if os.Args[1] == "index" && in.Request == nil {
			fmt.Println(`{"processed":0,"total":2}`)
			fmt.Println(`{"processed":1,"total":2}`)
			fmt.Println(`{"files":4,"parsed":2,"reused":2,"symbols":6,"skipped":1}`)
		} else if q := in.Request; os.Args[1] == "query" && q != nil && q.Kind == "outline" && q.Text == "🙂Пример" && q.Offset == 2 && len(q.Overlays) == 1 && q.Overlays[0].Text == "другой файл" {
			fmt.Println(`{"items":[{"name":"Пример","kind":"function","path":"x.go","owner":"A","signature":"Пример()","start":2,"end":8,"line":1}],"truncated":true}`)
		} else {
			os.Exit(3)
		}
	}
	os.Exit(0)
}

func TestProcessMemory(t *testing.T) {
	t.Setenv("STROKA_FAKE_INDEX", "1")
	t.Setenv("STROKA_INDEX_MEMORY_MIB", "999")
	t.Setenv("GORACE", "atexit_sleep_ms=0")
	cli := Local{Path: os.Executable}
	if _, err := cli.Index(t.Context(), "memory", nil); err == nil || err.Error() != "256" {
		t.Fatal(err)
	}
	limit := 128
	cli.MemoryMiB = func() int { return limit }
	if _, err := cli.Query(t.Context(), "memory", codeindex.Request{}); err == nil || err.Error() != "128" {
		t.Fatal(err)
	}
	limit = 512
	if _, err := cli.Index(t.Context(), "memory", nil); err == nil || err.Error() != "512" {
		t.Fatal(err)
	}
	for _, root := range []string{"oom", "tree-sitter-oom"} {
		if _, err := cli.Index(t.Context(), root, nil); err == nil || err.Error() != "Индексатору не хватило памяти. Увеличьте лимит в настройках." {
			t.Fatal(err)
		}
	}
}

func TestProcess(t *testing.T) {
	t.Setenv("STROKA_FAKE_INDEX", "1")
	t.Setenv("GORACE", "atexit_sleep_ms=0")
	cli := Local{Path: os.Executable}
	const root = "проект с пробелами"
	var done []int
	stats, err := cli.Index(t.Context(), root, func(n, total int) {
		if total != 2 {
			t.Error(total)
		}
		done = append(done, n)
	})
	if err != nil || stats != (codeindex.Stats{Files: 4, Parsed: 2, Reused: 2, Symbols: 6, Skipped: 1}) || len(done) != 2 || done[1] != 1 {
		t.Fatal(stats, done, err)
	}
	query := codeindex.Request{Kind: "outline", Path: "x.go", Offset: 2, Text: "🙂Пример", Overlays: []codeindex.Overlay{{Path: "y.go", Text: "другой файл"}}}
	result, err := cli.Query(t.Context(), root, query)
	if err != nil || len(result.Items) != 1 || result.Items[0].Start != 2 || !result.Truncated {
		t.Fatal(result, err)
	}
	if _, err := cli.Query(t.Context(), "error", query); err == nil || err.Error() != "ошибка чтения" {
		t.Fatal(err)
	}
	if _, err := cli.Query(t.Context(), "stderr", query); err == nil || len(err.Error()) != 4096 {
		t.Fatal(err)
	}
	if _, err := cli.Query(t.Context(), "oversize", query); err == nil || !strings.Contains(err.Error(), "8 МиБ") {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(t.Context(), 100*time.Millisecond)
	defer cancel()
	if _, err := cli.Query(ctx, "cancel", query); !errors.Is(err, context.DeadlineExceeded) {
		t.Fatal(err)
	}
}

func TestInvalidIndexStream(t *testing.T) {
	for _, data := range []string{"", "{}", `{"processed":0,"total":1}`, `{"files":-1,"skipped":0,"symbols":0}`, `{"files":1,"skipped":0,"symbols":1}` + "\n{}", `{"processed":2,"total":1}`, "broken", strings.Repeat("a", 80<<10)} {
		if _, err := readIndex(strings.NewReader(data), func(int, int) {}); !errors.Is(err, errResponse) {
			t.Error(err)
		}
	}
}

func TestRejectPathLookup(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("PATH", dir)
	path := filepath.Join(dir, "stroka-index")
	if err := os.WriteFile(path, []byte("ignored"), 0700); err != nil {
		t.Fatal(err)
	}
	cli := Local{Path: func() (string, error) { return "stroka-index", nil }}
	if _, err := cli.Index(t.Context(), "", nil); err == nil || !strings.Contains(err.Error(), "недопустимый путь") {
		t.Fatal(err)
	}
	link := path + "-link"
	if err := os.Symlink(path, link); err == nil {
		cli.Path = func() (string, error) { return link, nil }
		if _, err := cli.Index(t.Context(), "", nil); err == nil || !strings.Contains(err.Error(), "не найден") {
			t.Fatal(err)
		}
	}
}

// Как и открытие пространства, разворачиваем ссылки в родительском пути
// (например, системный каталог /var/folders в macOS).
func indexRoot(t *testing.T) string {
	t.Helper()
	root, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	return root
}

func TestRealIndex(t *testing.T) {
	program := os.Getenv("STROKA_TEST_INDEX")
	if program == "" {
		t.Skip("укажите абсолютный путь к локальной сборке Rust в STROKA_TEST_INDEX")
	}
	root := indexRoot(t)
	for file, text := range map[string]string{
		"main.go":  "package main\nfunc G() {}\n",
		"C.java":   "class C { void f() {} }",
		"x.js":     "function greeting() {}",
		"other.md": "не участвует в индексе",
	} {
		if err := os.WriteFile(filepath.Join(root, file), []byte(text), 0600); err != nil {
			t.Fatal(err)
		}
	}
	cli := Local{Path: func() (string, error) { return program, nil }}
	var progress int
	watch := func(_, total int) { progress = total }
	stats, err := cli.Index(t.Context(), root, watch)
	if err != nil || stats.Files != 3 || stats.Parsed != 3 || progress != 3 {
		t.Fatal(err, stats, progress)
	}
	progress = 0
	stats, err = cli.Index(t.Context(), root, watch)
	if err != nil || stats.Files != 3 || stats.Reused != 3 || stats.Parsed != 0 || progress != 0 {
		t.Fatal(err, stats, progress)
	}
	result, err := cli.Query(t.Context(), root, codeindex.Request{Kind: "search", Query: "fresh", Overlays: []codeindex.Overlay{{Path: "x.js", Text: "function fresh() {}"}}})
	if err != nil || len(result.Items) != 1 || result.Items[0].Name != "fresh" {
		t.Fatal(err, result)
	}
	result, err = cli.Query(t.Context(), root, codeindex.Request{Kind: "search", Query: "greeting"})
	if err != nil || len(result.Items) != 1 || result.Items[0].Name != "greeting" {
		t.Fatal(err, result)
	}
	if err := os.WriteFile(filepath.Join(root, "main.go"), []byte("package main\nfunc Updated() {}\n"), 0600); err != nil {
		t.Fatal(err)
	}
	stats, err = cli.Index(t.Context(), root, watch)
	if err != nil || stats.Parsed != 1 || stats.Reused != 2 || progress != 1 {
		t.Fatal(err, stats, progress)
	}
}

func TestReadResult(t *testing.T) {
	q := codeindex.Request{Kind: "interfaces", Path: "a.go"}
	for _, bad := range []string{"", "{}", `{"items":null}`, `{"items":[{}]}`, `{"items":[{"start":null}]}`, `{"items":[],"items":[]}`, `{"items":[]}{}`, `{"items":[{"start":0}]`} {
		if _, err := readResult(strings.NewReader(bad), q); err == nil {
			t.Errorf("пропущен неверный ответ %q", bad)
		}
	}
	one := `{"start":0,"end":1,"line":1,"kind":"interface","name":"A","path":"a.go"}`
	data := `{"truncated":true,"items":[` + strings.Repeat(one+",", 16_383) + one + `]}`
	if result, err := readResult(strings.NewReader(data), q); err != nil || len(result.Items) != 16_384 || !result.Truncated {
		t.Fatal(len(result.Items), err)
	}
	if _, err := readResult(strings.NewReader(strings.Replace(data, "]}", ","+one+"]}", 1)), q); err == nil {
		t.Fatal("декодер принял слишком много стрелок")
	}
	q.Kind = "outline"
	if _, err := readResult(strings.NewReader(data), q); err == nil {
		t.Fatal("превышен лимит обычного запроса")
	}
}
