package gitcli_test

import (
	"fmt"
	"os"
	"path/filepath"
	"testing"
)

func TestGitFileHistoryAndBlame(t *testing.T) {
	root, c := repo(t)
	old := filepath.Join(root, "a.txt")
	put(t, old, "one\ntwo\nthree\n")
	run(t, root, "add", ".")
	run(t, root, "commit", "-m", "Первый")
	first := run(t, root, "rev-parse", "HEAD")
	name := "--отчёт [x].txt"
	file := filepath.Join(root, name)
	run(t, root, "mv", "--", "a.txt", name)
	run(t, root, "commit", "-m", "Переименование")
	t.Setenv("GIT_AUTHOR_NAME", "Пётр Иванов")
	t.Setenv("GIT_AUTHOR_EMAIL", "peter@example.test")
	put(t, file, "one\nновая\nthree\n")
	run(t, root, "add", ".")
	run(t, root, "commit", "-m", "<тема> с пробелами")
	head := run(t, root, "rev-parse", "HEAD")
	put(t, file, "локальная правка\n")
	run(t, root, "add", ".")
	put(t, file, "другая правка\n")
	status := run(t, root, "status", "--porcelain")
	page, err := c.GitFileHistory(file, head, 0)
	if err != nil || len(page.Entries) != 3 || page.More {
		t.Fatalf("%+v %v", page, err)
	}
	if page.Entries[2].Path != "a.txt" || page.Entries[2].Hash != first || page.Entries[0].Subject != "<тема> с пробелами" {
		t.Fatal(page)
	}
	timeline, err := c.GitFileTimeline(file, head)
	if err != nil || len(timeline) != 3 || timeline[2].Hash != first || timeline[0] != page.Entries[0] {
		t.Fatal(timeline, err)
	}
	if _, err := c.GitFileTimeline(file, first); err == nil {
		t.Fatal("календарь принял устаревший HEAD")
	}
	if entries, err := c.GitFileTimeline(old, head); err != nil || len(entries) != 0 {
		t.Fatal("история старого пути после переименования", entries, err)
	}
	for i, want := range []string{"one\nновая\nthree\n", "one\ntwo\nthree\n", "one\ntwo\nthree\n"} {
		if text, err := c.GitFileVersion(file, head, i); err != nil || text != want {
			t.Fatalf("%d: %q %v", i, text, err)
		}
	}
	rows, err := c.GitBlame(file, head)
	if err != nil || len(rows) != 3 || rows[0].Hash != first || rows[1].Login != "peter" || rows[1].Time == 0 || rows[1].Start != 2 || rows[1].Hash != head || rows[2].Author != "Тест" || rows[2].Count != 1 {
		t.Fatalf("%+v %v", rows, err)
	}
	if _, err := c.GitBlame(file, first); err == nil {
		t.Fatal("устаревший HEAD")
	}
	if _, err := c.GitFileVersion(file, head, -1); err == nil {
		t.Fatal("отрицательная позиция")
	}
	if _, err := c.GitFileHistory(filepath.Join(t.TempDir(), "x"), head, 0); err == nil {
		t.Fatal("путь вне Git")
	}
	if after := run(t, root, "status", "--porcelain"); after != status {
		t.Fatal(after)
	}
	if text, err := os.ReadFile(file); err != nil || string(text) != "другая правка\n" {
		t.Fatal(err)
	}
}

func TestGitFileHistoryPages(t *testing.T) {
	root, c := repo(t)
	file := filepath.Join(root, "a.txt")
	for i := 0; i < 51; i++ {
		put(t, file, fmt.Sprint(i))
		run(t, root, "add", ".")
		run(t, root, "commit", "-m", fmt.Sprint(i))
	}
	head := run(t, root, "rev-parse", "HEAD")
	page, err := c.GitFileHistory(file, head, 0)
	if err != nil || !page.More || len(page.Entries) != 50 {
		t.Fatal(page, err)
	}
	rest, err := c.GitFileHistory(file, head, len(page.Entries))
	if err != nil || rest.More || len(rest.Entries) != 1 || rest.Entries[0].Subject != "0" {
		t.Fatal(rest, err)
	}
	all, err := c.GitFileTimeline(file, head)
	if err != nil || len(all) != 51 || all[50] != rest.Entries[0] || all[0] != page.Entries[0] {
		t.Fatal(all, err)
	}
}
