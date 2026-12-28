//go:build lang_index

package indexbin

import (
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"sync"
	"testing"

	"stroka/internal/infrastructure/indexcli"
	"stroka/internal/usecase/codeindex"
)

func TestPrivateExecutable(t *testing.T) {
	var e executable
	defer e.close()
	const n = 8
	var wg sync.WaitGroup
	paths := make([]string, n)
	for i := range paths {
		wg.Add(1)
		go func() {
			defer wg.Done()
			path, err := e.path(image)
			if err != nil {
				t.Error(err)
			}
			paths[i] = path
		}()
	}
	wg.Wait()
	path := paths[0]
	for _, other := range paths {
		if other != path {
			t.Fatalf("создано несколько копий: %v", paths)
		}
	}
	data, err := os.ReadFile(path)
	if err != nil || len(data) == 0 || string(data) != image {
		t.Fatal("не совпала встроенная программа", err)
	}
	if !filepath.IsAbs(path) || (filepath.Ext(path) == ".exe") != (runtime.GOOS == "windows") {
		t.Fatal("неверный путь исполняемого файла", path)
	}
	for _, name := range []string{path, filepath.Dir(path)} {
		info, err := os.Lstat(name)
		if err != nil || name == path && !info.Mode().IsRegular() || name != path && !info.IsDir() {
			t.Fatal(name, info, err)
		}
		// В Windows Mode().Perm() отражает атрибут read-only, а не ACL.
		if runtime.GOOS != "windows" && info.Mode().Perm() != 0700 {
			t.Fatal(name, info, err)
		}
	}
	e.close()
	if _, err := os.Stat(filepath.Dir(path)); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("не удалён каталог", err)
	}
	if _, err := e.path(image); !errors.Is(err, os.ErrClosed) {
		t.Fatal("повторный запуск", err)
	}
}

// Проверяем именно встроенный исполняемый файл текущей платформы.
// Отдельный путь из окружения и установленный Rust не требуются.
func TestEmbeddedAnalysis(t *testing.T) {
	root, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	const name = "тест с пробелами.go"
	if err := os.WriteFile(filepath.Join(root, name), []byte("package sample\nfunc Example() {}\n"), 0600); err != nil {
		t.Fatal(err)
	}
	var e executable
	defer e.close()
	client := indexcli.Local{Path: func() (string, error) { return e.path(image) }}
	stats, err := client.Index(t.Context(), root, nil)
	if err != nil || stats.Parsed != 1 {
		t.Fatal(stats, err)
	}
	result, err := client.Query(t.Context(), root, codeindex.Request{Kind: "search", Query: "Example"})
	if err != nil || len(result.Items) != 1 || result.Items[0].Path != name {
		t.Fatal(result, err)
	}
}
