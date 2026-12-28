//go:build lang_index

package indexbin

import (
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"errors"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"strings"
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
	z, err := gzip.NewReader(strings.NewReader(image))
	if err != nil {
		t.Fatal(err)
	}
	expected := sha256.New()
	size, err := io.Copy(expected, z)
	if err = errors.Join(err, z.Close()); err != nil || size == 0 {
		t.Fatal("не удалось прочитать встроенную программу", err)
	}
	f, err := os.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	actual := sha256.New()
	_, err = io.Copy(actual, f)
	if err = errors.Join(err, f.Close()); err != nil || !bytes.Equal(expected.Sum(nil), actual.Sum(nil)) {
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

func packed(t *testing.T, data string) string {
	t.Helper()
	var buf strings.Builder
	z := gzip.NewWriter(&buf)
	_, err := io.WriteString(z, data)
	if err = errors.Join(err, z.Close()); err != nil {
		t.Fatal(err)
	}
	return buf.String()
}

func TestInvalidImageLeavesNoExecutable(t *testing.T) {
	dir := t.TempDir()
	for _, name := range []string{"TMPDIR", "TMP", "TEMP"} {
		t.Setenv(name, dir)
	}
	valid := packed(t, "index")
	badCRC := []byte(valid)
	badCRC[len(valid)-8] ^= 1
	var e executable
	defer e.close()
	for name, broken := range map[string]string{
		"header": "not gzip", "empty": packed(t, ""),
		"short": valid[:len(valid)-1], "checksum": string(badCRC),
		"trailing": valid + "extra", "multiple": valid + valid,
	} {
		if path, err := e.path(broken); err == nil || path != "" {
			t.Fatalf("%s: принят повреждённый архив %q", name, path)
		}
		if entries, err := os.ReadDir(dir); err != nil || len(entries) != 0 {
			t.Fatalf("%s: остались временные файлы %v, %v", name, entries, err)
		}
	}
	if _, err := e.path(valid); err != nil {
		t.Fatal("не удалось повторить распаковку", err)
	}
}

func TestExecutableSizeLimit(t *testing.T) {
	const limit = 1024
	for _, size := range []int{limit - 1, limit, limit + 1} {
		want := strings.Repeat("x", size)
		data := packed(t, want)
		var out strings.Builder
		err := unpack(&out, data, limit)
		if size > limit {
			if err == nil || out.Len() > limit {
				t.Fatal("распаковка за пределами лимита", out.Len(), err)
			}
		} else if err != nil || out.String() != want {
			t.Fatal("неверная распаковка", size, err)
		}
	}
	data := []byte(packed(t, strings.Repeat("x", limit)))
	data[len(data)-8] ^= 1
	if err := unpack(io.Discard, string(data), limit); !errors.Is(err, gzip.ErrChecksum) {
		t.Fatal("нет проверки CRC на границе лимита", err)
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
