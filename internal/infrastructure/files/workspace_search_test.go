package files

import (
	"bufio"
	"bytes"
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"stroka/internal/domain"
	"stroka/internal/usecase"
)

func TestSearchStream(t *testing.T) {
	for _, phrase := range []string{"а", "🙂a", "aaa", "AA", "\r\n", "a"} {
		for n := 0; n < 27; n++ {
			input := strings.Repeat("x", n) + strings.Repeat("яя🙂aaaa🙂a\r\nААAA", 14) + phrase
			var out bytes.Buffer
			writer := bufio.NewWriter(&out)
			stats, err := scanText(t.Context(), strings.NewReader(input), make([]byte, 17), []byte(phrase), []byte("$&!"), writer)
			if err != nil || writer.Flush() != nil || stats.Count != strings.Count(input, phrase) || stats.Offset != int64(strings.Index(input, phrase)) || out.String() != strings.ReplaceAll(input, phrase, "$&!") {
				t.Fatalf("смещение %d, фраза %q, найдено %d, ошибка %v", n, phrase, stats.Count, err)
			}
		}
	}
	for _, suffix := range []string{"\x00", "\xff", "\xf0\x9f"} {
		_, err := scanText(t.Context(), strings.NewReader(strings.Repeat("test", 100)+suffix), make([]byte, 17), []byte("test"), nil, nil)
		if !errors.Is(err, errBinary) {
			t.Fatal("двоичный хвост", err)
		}
	}
}

func TestWorkspaceSearchAndReplace(t *testing.T) {
	base := t.TempDir()
	root := filepath.Join(base, "root")
	write := func(name, text string) {
		t.Helper()
		path := filepath.Join(root, name)
		if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(text), 0750); err != nil {
			t.Fatal(err)
		}
	}
	write(".hidden/deep/script", "Раз\r\nРаз Раз\r\n")
	write(".git/config", "Раз")
	write("binary", "Раз\x00")
	write("invalid", "Раз\xff")
	write("open.md", "пусто")
	write("other", "Раз")
	write("case", "раз")
	write("../outside", "Раз")
	if err := os.Symlink(base, filepath.Join(root, "link")); err != nil {
		t.Log(err)
	}
	if err := os.Symlink(filepath.Join(base, "outside"), filepath.Join(root, "alias")); err != nil {
		t.Log(err)
	}
	w := usecase.NewWorkspaces(&Workspace{Directory: t.TempDir()})
	if _, err := w.Attach(root); err != nil {
		t.Fatal(err)
	}
	if _, err := w.Search(root, "", nil, nil); err == nil {
		t.Fatal("пустая строка")
	}
	if _, err := w.Search(base, "Раз", nil, nil); err == nil {
		t.Fatal("неактивный корень")
	}
	var partial []domain.WorkspaceMatch
	found, err := w.Search(root, "Раз", map[string]int{filepath.Join(root, "other"): 0, filepath.Join(root, "open.md"): 2, filepath.Join(root, "link/outside"): 1}, func(m domain.WorkspaceMatch) { partial = append(partial, m) })
	if len(partial) != 2 || partial[0] != found.Files[0] || partial[1] != found.Files[1] {
		t.Fatal(partial)
	}
	if err != nil || len(found.Files) != 2 || found.Skipped != 0 {
		t.Fatal(found, err)
	}
	m, open := found.Files[0], found.Files[1]
	if m.Path != ".hidden/deep/script" || m.Count != 3 || m.Digest == "" || open.Path != "open.md" || open.Count != 2 || open.Digest != "" {
		t.Fatal(found)
	}
	if next, err := w.Refresh(); err != nil || next.Nodes[0].Expanded {
		t.Fatal("поиск раскрыл ветку", next, err)
	}
	if err = w.Replace(root, open, "Раз", "два"); err == nil {
		t.Fatal("заменено содержимое открытой вкладки на диске")
	}
	if err = w.Replace(root, m, "Раз", "$1"); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(root, m.Path)
	data, err := os.ReadFile(path)
	if err != nil || string(data) != "$1\r\n$1 $1\r\n" {
		t.Fatal(string(data), err)
	}
	if info, err := os.Stat(path); err != nil || info.Mode().Perm() != 0750 {
		t.Fatal(info, err)
	}
	write(m.Path, "Раз Раз Раз извне")
	if err = w.Replace(root, m, "Раз", ""); err == nil {
		t.Fatal("перезаписана новая версия")
	}
	if data, _ := os.ReadFile(path); string(data) != "Раз Раз Раз извне" {
		t.Fatal(string(data))
	}
	if entries, _ := os.ReadDir(filepath.Dir(path)); len(entries) != 1 {
		t.Fatal(entries)
	}
	found, err = w.Search(root, "Раз", nil, nil)
	if err != nil || len(found.Files) != 2 {
		t.Fatal(found, err)
	}
	for _, name := range []string{"../outside", "link/outside", "alias", ".git/config", "/outside"} {
		bad := found.Files[1]
		bad.Path = name
		if err := w.Replace(root, bad, "Раз", ""); err == nil {
			t.Fatal(name)
		}
	}
	if err = w.Replace(root, found.Files[1], "Раз", ""); err != nil {
		t.Fatal(err)
	}
	if data, _ := os.ReadFile(filepath.Join(root, "other")); len(data) != 0 {
		t.Fatal(string(data))
	}
	if _, err = w.Attach(base); err != nil {
		t.Fatal(err)
	}
	if err = w.Replace(root, found.Files[0], "Раз", ""); err == nil {
		t.Fatal("сменился активный корень")
	}
}

func TestWorkspaceSearchManaged(t *testing.T) {
	root := filepath.Join(t.TempDir(), "managed")
	w := usecase.NewWorkspaces(&Workspace{Directory: t.TempDir()})
	if _, err := w.Open(root, true, false); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"Корзина/old.md", "Работа/file.md", "Работа/.stroka-log", "Работа/config.stroka.json", "Работа/config.stroka.json.bak-123"} {
		if err := os.WriteFile(filepath.Join(root, name), []byte("nodes"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	found, err := w.Search(root, "nodes", nil, nil)
	if err != nil || len(found.Files) != 1 || found.Files[0].Path != "Работа/file.md" {
		t.Fatal(found, err)
	}
	if err := w.Replace(root, found.Files[0], "nodes", "узлы"); err != nil {
		t.Fatal(err)
	}
}

// Смена корня и отмена должны завершать активный поиск без ожидания
// блокировки, даже когда последний ещё не получил следующую порцию данных.
type waitingSearch struct {
	Workspace
	started chan struct{}
}

func (s *waitingSearch) Search(ctx context.Context, _ domain.WorkspaceEntry, _ string, _ map[string]int, _ func(domain.WorkspaceMatch)) (domain.WorkspaceSearchResult, error) {
	s.started <- struct{}{}
	<-ctx.Done()
	return domain.WorkspaceSearchResult{}, ctx.Err()
}
func TestWorkspaceSearchCancellation(t *testing.T) {
	store := &waitingSearch{Workspace: Workspace{Directory: t.TempDir()}, started: make(chan struct{})}
	w := usecase.NewWorkspaces(store)
	root := t.TempDir()
	if _, err := w.Attach(root); err != nil {
		t.Fatal(err)
	}
	for _, action := range []func(){w.CancelSearch, func() {
		if _, err := w.Attach(t.TempDir()); err != nil {
			t.Fatal(err)
		}
	}} {
		done := make(chan error, 1)
		go func() { _, err := w.Search(root, "text", nil, nil); done <- err }()
		<-store.started
		action()
		if err := <-done; !errors.Is(err, context.Canceled) {
			t.Fatal(err)
		}
	}
}

func TestWorkspaceSearchContext(t *testing.T) {
	root := t.TempDir()
	path := filepath.Join(root, "test.md")
	phrase := "Искомое"
	prefix := strings.Repeat("🙂", 18000) + "\n\nвторая\r\nтретья\r\n"
	text := prefix + phrase + " слово\nпятая\nшестая\n" + strings.Repeat("я", 20000)
	if err := os.WriteFile(path, []byte(text), 0600); err != nil {
		t.Fatal(err)
	}
	w := usecase.NewWorkspaces(&Workspace{Directory: t.TempDir()})
	if _, err := w.Attach(root); err != nil {
		t.Fatal(err)
	}
	result, err := w.Search(root, phrase, nil, nil)
	if err != nil || len(result.Files) != 1 {
		t.Fatal(result, err)
	}
	match := result.Files[0]
	if match.Offset != int64(len(prefix)) || match.Line != 5 {
		t.Fatal(match)
	}
	snippet, err := w.SearchContext(root, match.Path, phrase, match.Offset)
	if err != nil || !strings.Contains(snippet, "вторая\r\nтретья\r\nИскомое слово\nпятая\nшестая") || len(snippet) > 16384+len(phrase) {
		t.Fatal(len(snippet), err)
	}
	for _, rel := range []string{"../test.md", ".git/config", ""} {
		if _, err := w.SearchContext(root, rel, phrase, 0); err == nil {
			t.Fatal(rel)
		}
	}
	if _, err := w.SearchContext(root, match.Path, phrase, -1); err == nil {
		t.Fatal("отрицательное смещение")
	}
	if _, err := w.SearchContext(root, match.Path, phrase, match.Offset+1); err == nil {
		t.Fatal("неверное смещение")
	}
	if _, err := w.SearchContext(filepath.Dir(root), match.Path, phrase, match.Offset); err == nil {
		t.Fatal("чужой корень")
	}
	if err := os.WriteFile(path, []byte("новый текст"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := w.SearchContext(root, match.Path, phrase, match.Offset); err == nil {
		t.Fatal("содержимое изменилось")
	}
}
