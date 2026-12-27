package speech

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
)

type roundTrip func(*http.Request) (*http.Response, error)

func (f roundTrip) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func digest(data []byte) string {
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}

func fixture(t *testing.T) (bundle, *http.Client) {
	t.Helper()
	var buf bytes.Buffer
	writer := zip.NewWriter(&buf)
	const text = "тестовые данные"
	for _, name := range []string{"root/one/data", "../посторонний", "root/ignored"} {
		entry, err := writer.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = io.WriteString(entry, text); err != nil {
			t.Fatal(err)
		}
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}
	pack := bundle{"https://test.invalid/test.zip", digest(buf.Bytes()), "root/", map[string]string{"one/data": digest([]byte(text))}}
	client := &http.Client{Transport: roundTrip(func(req *http.Request) (*http.Response, error) {
		if req.Method != http.MethodGet || req.Body != nil || req.URL.String() != pack.url {
			t.Error("нужен GET без пользовательских данных")
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(buf.Bytes()))}, nil
	})}
	return pack, client
}

func TestResources(t *testing.T) {
	pack, client := fixture(t)
	root := t.TempDir()
	dir := filepath.Join(root, "voice")
	packs := []bundle{pack}
	var updates atomic.Int32
	progress := func(string) { updates.Add(1) }
	// Два окна могут впервые запросить одну и ту же модель.
	done := make(chan error, 2)
	for range 2 {
		go func() { done <- install(t.Context(), dir, client, packs, progress) }()
	}
	for range 2 {
		if err := <-done; err != nil {
			t.Fatal(err)
		}
	}
	if !verify(dir, packs) || updates.Load() == 0 {
		t.Fatal("не удалось подготовить модель")
	}
	if err := install(t.Context(), dir, nil, packs, nil); err != nil {
		t.Fatal("нужен повторный запуск без сети", err)
	}
	if files, err := os.ReadDir(root); err != nil || len(files) != 1 {
		t.Fatal("распакованы посторонние файлы", files, err)
	}
	if err := os.WriteFile(filepath.Join(dir, "one", "data"), []byte("замена"), 0600); err != nil {
		t.Fatal(err)
	}
	if verify(dir, packs) {
		t.Fatal("подмена содержимого не обнаружена")
	}
}

func TestResourcesFailure(t *testing.T) {
	for _, mode := range []string{"digest", "content", "missing", "cancel", "network"} {
		t.Run(mode, func(t *testing.T) {
			pack, client := fixture(t)
			root := t.TempDir()
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			want := errData
			switch mode {
			case "digest":
				pack.digest = "другая сумма"
			case "content":
				pack.files["one/data"] = "другая сумма"
			case "missing":
				pack.files["отсутствует"] = ""
			case "cancel":
				cancel()
				want = context.Canceled
			case "network":
				client.Transport = roundTrip(func(*http.Request) (*http.Response, error) {
					return nil, errors.New("внутренние данные")
				})
				want = errNetwork
			}
			err := install(ctx, filepath.Join(root, "voice"), client, []bundle{pack}, func(string) {})
			if !errors.Is(err, want) {
				t.Fatalf("получено %v, ожидалось %v", err, want)
			}
			if files, err := os.ReadDir(root); err != nil || len(files) != 0 {
				t.Fatal("осталась неполная установка", files, err)
			}
		})
	}
}

func TestVerifyModel(t *testing.T) {
	root := t.TempDir()
	packs := []bundle{{files: map[string]string{"a": digest([]byte("abcd"))}}}
	if verify(root, packs) {
		t.Fatal("нет файла")
	}
	if err := os.WriteFile(filepath.Join(root, "a"), []byte("abcd"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "other"), nil, 0600); err != nil {
		t.Fatal(err)
	}
	if verify(root, packs) {
		t.Fatal("дополнительный файл в каталоге")
	}
	if err := os.Remove(filepath.Join(root, "other")); err != nil {
		t.Fatal(err)
	}
	link := filepath.Join(root, "link")
	if err := os.Symlink(filepath.Join(root, "a"), link); err != nil {
		t.Skip(err)
	}
	if verify(root, packs) {
		t.Fatal("обнаружена ссылка")
	}
}

func TestResourcesForPlatforms(t *testing.T) {
	for _, target := range []string{"linux-amd64", "linux-arm64", "windows-amd64", "darwin-amd64", "darwin-arm64"} {
		for _, pack := range []bundle{libraries[target], russian} {
			if !strings.HasPrefix(pack.url, "https://") || len(pack.files) == 0 || len(pack.digest) != 64 {
				t.Fatal(target)
			}
			for name, h := range pack.files {
				if !filepath.IsLocal(name) || len(h) != 64 {
					t.Fatal(target, name)
				}
			}
		}
	}
}
