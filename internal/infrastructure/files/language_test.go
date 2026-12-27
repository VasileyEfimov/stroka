package files

import (
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
)

func TestLanguageFile(t *testing.T) {
	dir := t.TempDir()
	l := Language{Directory: filepath.Join(dir, "stroka")}
	if l.Load() != "" {
		t.Fatal("выбор до первого запуска")
	}
	if _, err := os.Stat(l.Directory); !os.IsNotExist(err) {
		t.Fatal("чтение создало настройки")
	}
	if err := l.Store("pt"); err != nil || l.Load() != "pt" {
		t.Fatal(err, l.Load())
	}
	if err := l.Store(strings.Repeat("x", 100)); err != nil || l.Load() != "" {
		t.Fatal("прочитано слишком большое значение", err)
	}
	path := filepath.Join(l.Directory, "language")
	target := filepath.Join(dir, "other")
	if err := os.Rename(path, target); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(target, []byte("de"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(target, path); err != nil {
		t.Skip(err)
	}
	if l.Load() != "" || l.Store("ru") == nil {
		t.Fatal("вместо файла настроек принята ссылка")
	}
	if data, err := os.ReadFile(target); err != nil || string(data) != "de" {
		t.Fatal("изменён посторонний файл", err)
	}
}

func TestLanguageProcesses(t *testing.T) {
	codes := []string{"ru", "fr", "it", "zh", "auto"}
	// Дочерние процессы работают только во временном каталоге теста.
	if len(os.Args) > 2 && os.Args[len(os.Args)-2] == "--language-test" {
		l := Language{Directory: "."}
		for range 12 {
			if err := l.Store(os.Args[len(os.Args)-1]); err != nil {
				t.Fatal(err)
			}
			if code := l.Load(); !slices.Contains(codes, code) {
				t.Fatalf("неполное значение %q", code)
			}
		}
		return
	}
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	l := Language{Directory: t.TempDir()}
	var wg sync.WaitGroup
	for _, code := range codes {
		wg.Go(func() {
			child := exec.CommandContext(t.Context(), exe, "-test.run=^TestLanguageProcesses$", "--", "--language-test", code)
			child.Dir = l.Directory
			if data, err := child.CombinedOutput(); err != nil {
				t.Errorf("окно %s: %v, %s", code, err, data)
			}
		})
	}
	wg.Wait()
	if code := l.Load(); !slices.Contains(codes, code) {
		t.Fatalf("потерян выбор языка: %q", code)
	}
	// После закрытия окон дескрипторы уже не удерживают settings.lock.
	if err := l.Store("ja"); err != nil || l.Load() != "ja" {
		t.Fatal("настройка осталась заблокирована", err)
	}
}
