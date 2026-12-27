package gitcli_test

import (
	"context"
	"fmt"
	"path/filepath"
	"strings"
	"testing"

	"stroka/internal/domain"
	"stroka/internal/infrastructure/gitcli"
	"stroka/internal/usecase"
)

func TestLogGraphFiltersCommitAndPatch(t *testing.T) {
	root, c := repo(t)
	q := domain.GitLogQuery{File: filepath.Join(root, "a.txt"), Root: root}
	read := func(q domain.GitLogQuery, n int) domain.GitLogPage {
		t.Helper()
		page, err := c.GitLog(q)
		if err != nil || len(page.Entries) != n {
			t.Fatalf("запрос %+v: %v %+v", q, err, page)
		}
		return page
	}
	read(q, 0)
	run(t, root, "add", ".")
	run(t, root, "commit", "-qm", "Start")
	first := run(t, root, "rev-parse", "HEAD")
	run(t, root, "tag", "-a", "v1", "-m", "первая")
	run(t, root, "checkout", "-qb", "side")
	run(t, root, "mv", "a.txt", "renamed one.txt")
	run(t, root, "commit", "-qm", "Rename", "-m", "Body <test>")
	rename := run(t, root, "rev-parse", "HEAD")
	run(t, root, "checkout", "-q", "main")
	put(t, filepath.Join(root, "b.txt"), "second")
	run(t, root, "add", ".")
	run(t, root, "commit", "-qm", "Other")
	remote := t.TempDir()
	run(t, remote, "init", "--bare")
	run(t, root, "remote", "add", "origin", remote)
	run(t, root, "push", "-qu", "origin", "main")
	run(t, root, "merge", "--no-ff", "side", "-m", "merge")
	page := read(q, 4)
	if len(page.Entries[0].Parents) != 2 || len(page.Refs) != 4 || page.Entries[0].Hash != page.Head || page.Ahead != 2 || page.Behind != 0 {
		t.Fatal(page)
	}
	for _, test := range []struct {
		ref string
		n   int
	}{{"HEAD", 4}, {"refs/heads/side", 2}, {"refs/tags/v1", 1}, {"refs/remotes/origin/main", 2}} {
		f := q
		f.Ref = test.ref
		read(f, test.n)
	}
	f := q
	f.Text = "body"
	read(f, 1)
	f.MatchCase = true
	read(f, 0)
	f.Regex = true
	f.Text = "^Ren.*e$"
	read(f, 1)
	f = q
	f.Text = rename[:9]
	read(f, 1)
	f.Ref = "refs/tags/v1"
	read(f, 0)
	f = q
	f.Author = "test@localhost"
	read(f, 4)
	f.Path = "b.txt"
	read(f, 1)
	f.Since = page.Entries[0].Time + 10
	read(f, 0)
	f = q
	f.Until = page.Entries[0].Time - 10
	read(f, 0)
	for _, hash := range []string{first, rename, page.Head} {
		detail, err := c.GitLogCommit(q.File, root, hash)
		if err != nil || len(detail.Files) != 1 {
			t.Fatal(hash, detail, err)
		}
		change := detail.Files[0]
		patch, err := c.GitLogPatch(q.File, root, hash, change)
		if err != nil || !strings.Contains(patch, "diff --git") {
			t.Fatal(patch, err)
		}
		if hash == first && (!strings.Contains(patch, "+initial") || len(detail.Branches) != 3) {
			t.Fatal(detail, patch)
		}
		if hash == rename && (change.Old != "a.txt" || change.Path != "renamed one.txt" || !strings.Contains(patch, "rename from") || !strings.Contains(detail.Message, "Body <test>")) {
			t.Fatal(detail, patch)
		}
	}
	for _, invalid := range []string{"--help", "HEAD", "refs/heads/nope..main"} {
		if _, err := c.GitLogCommit(q.File, root, invalid); err == nil {
			t.Fatal(invalid)
		}
	}
	f = q
	f.Ref = "--all"
	if _, err := c.GitLog(f); err == nil {
		t.Fatal("непроверенная ссылка")
	}
	if _, err := c.GitLogPatch(q.File, root, first, domain.GitLogFile{Path: "../a.txt"}); err == nil {
		t.Fatal("путь за корнем")
	}
	q.Root = t.TempDir()
	if _, err := c.GitLog(q); err == nil {
		t.Fatal("смена репозитория")
	}
}

func TestLogPaging(t *testing.T) {
	root, c := repo(t)
	q := domain.GitLogQuery{File: filepath.Join(root, "a.txt"), Root: root}
	// Пустые коммиты с одинаковым сообщением проверяют границу страниц.
	tree := run(t, root, "write-tree")
	head := run(t, root, "commit-tree", tree, "-m", "первый")
	for i := 1; i < 103; i++ {
		head = run(t, root, "commit-tree", tree, "-p", head, "-m", fmt.Sprint(i))
	}
	run(t, root, "update-ref", "HEAD", head)
	page, err := c.GitLog(q)
	if err != nil || len(page.Entries) != 100 || !page.More {
		t.Fatal(err, len(page.Entries))
	}
	q.Version, q.Offset = page.Version, 100
	last, err := c.GitLog(q)
	if err != nil || len(last.Entries) != 3 || last.More || page.Entries[99].Parents[0] != last.Entries[0].Hash {
		t.Fatal(err, last)
	}
	run(t, root, "branch", "new")
	if _, err := c.GitLog(q); err == nil {
		t.Fatal("устаревшая страница")
	}
}

func TestConsoleEvents(t *testing.T) {
	root, _ := repo(t)
	var events []domain.GitConsoleEntry
	ctx := usecase.WithGitConsole(context.Background(), func(e domain.GitConsoleEntry) { events = append(events, e) })
	cli := gitcli.Local{}
	if err := cli.RunWorkspace(ctx, filepath.Join(root, "a.txt"), false, root, "add"); err != nil {
		t.Fatal(err)
	}
	if len(events) != 2 || events[0].Done || !events[1].Done || events[1].Exit != 0 || events[0].ID != events[1].ID || !strings.Contains(events[1].Command, "git add") {
		t.Fatal(events)
	}
	_, err := cli.Execute(ctx, domain.GitRequest{Action: "fetch", Root: root})
	if err != nil {
		t.Fatal(err)
	}
	n := len(events)
	_, err = cli.Execute(ctx, domain.GitRequest{Action: "clone", Parent: root, Name: "test", Source: filepath.Join(root, "missing-private")})
	if err == nil || len(events) <= n || events[n].Done || strings.Contains(events[n].Command, "missing-private") || events[len(events)-1].Exit == 0 {
		t.Fatal(err, events)
	}
}
