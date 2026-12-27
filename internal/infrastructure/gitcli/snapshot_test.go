package gitcli_test

import (
	"os"
	"path/filepath"
	"stroka/internal/domain"
	"testing"
)

func TestRootSnapshotAndStaleForm(t *testing.T) {
	root, c := repo(t)
	file := filepath.Join(root, "a.txt")
	run(t, root, "add", ".")
	run(t, root, "commit", "-m", "start")
	put(t, filepath.Join(root, ".gitignore"), "ignored\n")
	put(t, filepath.Join(root, "ignored"), "x")
	run(t, root, "add", ".gitignore")
	run(t, root, "commit", "-m", "ignore")
	snap, err := c.GitSnapshot(root)
	if err != nil || snap.Info.Dirty || len(snap.Changes) != 1 || snap.Changes[0].Status != "!!" {
		t.Fatal(snap, err)
	}
	put(t, file, "first")
	snap, err = c.GitSnapshot(root)
	if err != nil || !snap.Info.Dirty || snap.Info.Branch != "main" {
		t.Fatal(snap, err)
	}
	list, err := c.GitChanges(file)
	if err != nil {
		t.Fatal(err)
	}
	q := domain.GitRequest{File: file, Root: root, Action: "commit", Branch: "main", Head: snap.Info.Head, Paths: []string{"a.txt"}, Message: "first", Versions: map[string]string{}}
	for _, item := range list {
		if item.Path == "a.txt" {
			q.Versions[item.Path] = item.Version
		}
	}
	if q.Versions["a.txt"] == "" {
		t.Fatal("нет версии")
	}
	put(t, file, "other version")
	if _, err := c.GitRun(q); err == nil {
		t.Fatal("записана внешняя правка")
	}
	if run(t, root, "show", ":a.txt") != "initial" {
		t.Fatal("изменён индекс")
	}
	run(t, root, "switch", "-c", "next")
	if _, err := c.GitRun(q); err == nil {
		t.Fatal("устаревшая ветка")
	}
	run(t, root, "config", "filter.bad.clean", "false")
	snap, err = c.GitSnapshot(root)
	if err != nil || len(snap.Changes) != 0 || snap.Info.Dirty {
		t.Fatal("обход защиты фильтров", snap, err)
	}
	if _, err := os.Stat(filepath.Join(root, ".git", "index.lock")); !os.IsNotExist(err) {
		t.Fatal(err)
	}
}
