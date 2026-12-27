package gitcli_test

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"stroka/internal/adapter/desktop"
	"stroka/internal/domain"
)

func readConflict(t *testing.T, c *desktop.Commands, file, path string) (domain.GitRequest, domain.GitConflict) {
	t.Helper()
	q := request(t, c, file, "conflict", "")
	q.Paths = []string{path}
	var snapshot domain.GitConflict
	if err := json.Unmarshal([]byte(must(t, c, q)), &snapshot); err != nil || snapshot.Token == "" {
		t.Fatal(err)
	}
	q.Token, q.Confirm, q.Action = snapshot.Token, true, "resolve"
	return q, snapshot
}

func TestResolvePullConflict(t *testing.T) {
	c, pull := conflictedPull(t)
	q, s := readConflict(t, c, pull.File, "a.txt")
	if *s.Left != "local" || *s.Base != "initial" || *s.Right != "remote" || s.Incoming != pull.Hash || !strings.Contains(s.Disk, "<<<<<<<") {
		t.Fatalf("неверные версии %+v", s)
	}
	before := run(t, q.Root, "ls-files", "-u")
	result := "вместе\r\nитог"
	q.Result = &result
	stale := q
	stale.Token = "старый"
	reject(t, c, stale)
	stale = q
	stale.Confirm = false
	reject(t, c, stale)
	stale = q
	stale.Remove = true
	stale.Result = nil
	reject(t, c, stale)
	for _, p := range []string{"../a.txt", ".", "a.txt/..", "a.txt/", "*", "несуществующий"} {
		stale = q
		stale.Paths = []string{p}
		reject(t, c, stale)
	}
	if b, _ := os.ReadFile(pull.File); string(b) != s.Disk || run(t, q.Root, "ls-files", "-u") != before {
		t.Fatal("отклонённый запрос изменил файл или индекс")
	}
	put(t, q.File, "правка из терминала")
	reject(t, c, q)
	if b, _ := os.ReadFile(q.File); string(b) != "правка из терминала" {
		t.Fatal("потеряна внешняя правка")
	}
	q, s = readConflict(t, c, pull.File, "a.txt")
	if s.Disk != "правка из терминала" {
		t.Fatal(s.Disk)
	}
	q.Result = &result
	must(t, c, q)
	reject(t, c, q)
	if b, _ := os.ReadFile(q.File); string(b) != result || run(t, q.Root, "ls-files", "-u") != "" || run(t, q.Root, "show", ":a.txt") != result {
		t.Fatal("результат не попал в индекс")
	}
	if info(t, c, q.File).Merge == nil || run(t, q.Root, "rev-parse", "HEAD") != pull.Head {
		t.Fatal("преждевременный коммит")
	}
}

func TestResolveIndependentPaths(t *testing.T) {
	root, c := repo(t)
	file := filepath.Join(root, "a.txt")
	name := "-файл [1].go"
	run(t, root, "add", ".")
	run(t, root, "commit", "-m", "база")
	run(t, root, "switch", "-c", "other")
	put(t, filepath.Join(root, name), "right\n")
	run(t, root, "rm", "a.txt")
	run(t, root, "add", ".")
	run(t, root, "commit", "-m", "входящая")
	run(t, root, "switch", "main")
	put(t, file, "left\n")
	put(t, filepath.Join(root, name), "mine")
	run(t, root, "add", ".")
	run(t, root, "commit", "-m", "текущая")
	reject(t, c, request(t, c, file, "merge", "refs/heads/other"))
	q, s := readConflict(t, c, file, name)
	if s.Base != nil || *s.Left != "mine" || *s.Right != "right\n" {
		t.Fatal("неверные версии при одновременном создании")
	}
	q.Result = new(string)
	must(t, c, q)
	if b, e := os.ReadFile(filepath.Join(root, name)); e != nil || len(b) != 0 {
		t.Fatal("пустой файл удалён")
	}
	q, s = readConflict(t, c, file, "a.txt")
	if s.Right != nil || *s.Left != "left\n" || *s.Base != "initial" {
		t.Fatal("неверные версии при удалении")
	}
	q.Remove = true
	must(t, c, q)
	if _, err := os.Stat(file); !os.IsNotExist(err) || run(t, root, "ls-files", "-u") != "" {
		t.Fatal("не применено удаление")
	}
}

func TestResolveRejectUnsafe(t *testing.T) {
	c, pull := conflictedPull(t)
	q, _ := readConflict(t, c, pull.File, "a.txt")
	result := "ok"
	q.Result = &result
	put(t, pull.File, "a\x00b")
	reject(t, c, q)
	if err := os.Remove(pull.File); err != nil {
		t.Fatal(err)
	}
	other := filepath.Join(t.TempDir(), "other")
	put(t, other, "данные")
	if err := os.Symlink(other, pull.File); err != nil {
		t.Skip(err)
	}
	reject(t, c, q)
	if b, _ := os.ReadFile(other); string(b) != "данные" {
		t.Fatal("изменён файл по ссылке")
	}
}

func TestResolveRebase(t *testing.T) {
	c, q, _ := pullRepo(t, "a.txt")
	q = pullChoice(t, c, q)
	q.Strategy = "rebase"
	reject(t, c, q)
	state := info(t, c, q.File)
	if state.Merge != nil || strings.Join(state.Conflicts, ",") != "a.txt" {
		t.Fatal("не найден конфликт Rebase")
	}
	q, s := readConflict(t, c, q.File, "a.txt")
	if *s.Left != "remote" || *s.Right != "local" {
		t.Fatal("перепутаны стадии Rebase")
	}
	q.Result = s.Right
	must(t, c, q)
	if len(info(t, c, q.File).Conflicts) != 0 {
		t.Fatal("остался конфликт")
	}
}
