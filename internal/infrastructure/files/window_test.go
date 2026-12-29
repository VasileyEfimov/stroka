package files

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"stroka/internal/domain"
)

func TestWindowProfile(t *testing.T) {
	base := t.TempDir()
	p := WindowProfile{Directory: filepath.Join(base, "stroka")}
	path := filepath.Join(p.Directory, "window.json")
	defaults := domain.DefaultWindowState()
	if state := p.Load(); state != defaults || state.Mode != domain.WindowMaximised {
		t.Fatalf("запуск без файла настроек: %+v", state)
	}
	if _, err := os.Stat(p.Directory); !os.IsNotExist(err) {
		t.Fatal("чтение создало каталог", err)
	}
	for _, mode := range []string{domain.WindowNormal, domain.WindowMaximised, domain.WindowFullscreen} {
		want := domain.WindowState{Mode: mode, Width: 930, Height: 580}
		if err := p.Store(want); err != nil || p.Load() != want {
			t.Fatal(err, p.Load())
		}
		if err := p.Store(domain.WindowState{}); err == nil || p.Load() != want {
			t.Fatal("испорчен корректный размер", err, p.Load())
		}
	}
	for _, text := range []string{
		"{", `{"mode":"minimised"}`, `{"mode":"normal","width":639}`,
		`{"mode":"normal","height":419}`, `{"mode":"fullscreen","width":1000000000}`,
		`{"mode":"fullscreen"}` + strings.Repeat(" ", 1024),
	} {
		if err := os.WriteFile(path, []byte(text), 0600); err != nil || p.Load() != defaults {
			t.Fatal(err, p.Load())
		}
	}
	if err := os.WriteFile(path, []byte(`{"mode":"fullscreen"}`), 0600); err != nil || p.Load().Mode != domain.WindowFullscreen {
		t.Fatal(err, p.Load())
	}
	target := filepath.Join(base, "other")
	if err := os.Rename(path, target); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(target, path); err != nil {
		t.Skip(err)
	}
	if p.Load() != defaults || p.Store(defaults) == nil {
		t.Fatal("вместо настроек использована ссылка")
	}
}
