package files

import (
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"stroka/internal/domain"
)

func TestMemoryProfile(t *testing.T) {
	base := t.TempDir()
	p := MemoryProfile{Directory: filepath.Join(base, "stroka")}
	path := filepath.Join(p.Directory, "memory.json")
	defaults := domain.DefaultMemoryLimits()
	if p.Load() != defaults {
		t.Fatal("неверные настройки при первом запуске")
	}
	if _, err := os.Stat(p.Directory); !os.IsNotExist(err) {
		t.Fatal("чтение создало каталог", err)
	}
	want := domain.MemoryLimits{StrokaMiB: 640, IndexMiB: 96}
	if err := p.Store(want); err != nil || p.Load() != want {
		t.Fatal(err, p.Load())
	}
	if err := p.Store(domain.MemoryLimits{StrokaMiB: 1024, IndexMiB: 0}); err == nil || p.Load() != want {
		t.Fatal(err, p.Load())
	}
	for _, invalid := range []string{"{", `{"strokaMiB":1024}`, `{"strokaMiB":1024,"indexMiB":-1}`, `{"strokaMiB":1024.5,"indexMiB":64}`, `{"strokaMiB":1024,"indexMiB":64}` + strings.Repeat(" ", 1024)} {
		if err := os.WriteFile(path, []byte(invalid), 0600); err != nil || p.Load() != defaults {
			t.Fatal(err, p.Load())
		}
	}
	if err := p.Store(want); err != nil {
		t.Fatal(err)
	}
	target := filepath.Join(base, "other")
	if err := os.Rename(path, target); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(target, path); err != nil {
		t.Skip(err)
	}
	if p.Load() != defaults || p.Store(defaults) == nil {
		t.Fatal("вместо файла принята ссылка")
	}
	if data, err := os.ReadFile(target); err != nil || string(data) != "{\"strokaMiB\":640,\"indexMiB\":96}\n" {
		t.Fatal("изменён посторонний файл", err)
	}
}

func TestMemoryProfileConcurrent(t *testing.T) {
	p := MemoryProfile{Directory: t.TempDir()}
	var writers sync.WaitGroup
	for i := 1; i <= 4; i++ {
		writers.Go(func() {
			pair := domain.MemoryLimits{StrokaMiB: i * 128, IndexMiB: i * 64}
			for range 10 {
				if err := p.Store(pair); err != nil {
					t.Error(err)
					return
				}
				if got := p.Load(); !got.Valid() || got.StrokaMiB != 2*got.IndexMiB {
					t.Error(got)
				}
			}
		})
	}
	writers.Wait()
}
