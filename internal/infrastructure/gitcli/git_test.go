package gitcli_test

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"stroka/internal/adapter/desktop"
	"stroka/internal/domain"
	"stroka/internal/infrastructure/gitcli"
	"stroka/internal/usecase"
)

func run(t *testing.T, dir string, args ...string) string {
	t.Helper()
	cmd := exec.Command("git", args...)
	cmd.Dir = dir
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("git %v: %s %v", args, out, err)
	}
	return strings.TrimSpace(string(out))
}

func put(t *testing.T, path, text string) {
	t.Helper()
	if err := os.WriteFile(path, []byte(text), 0600); err != nil {
		t.Fatal(err)
	}
}

func repo(t *testing.T) (string, *desktop.Commands) {
	t.Helper()
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("нет системного Git")
	}
	root := t.TempDir()
	t.Setenv("HOME", t.TempDir())
	t.Setenv("GIT_CONFIG_NOSYSTEM", "1")
	t.Setenv("GIT_CONFIG_GLOBAL", os.DevNull)
	for _, key := range []string{"GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_CONFIG_COUNT"} {
		if val, ok := os.LookupEnv(key); ok {
			os.Unsetenv(key)
			t.Cleanup(func() { os.Setenv(key, val) })
		}
	}
	for k, v := range map[string]string{"GIT_AUTHOR_NAME": "Тест", "GIT_COMMITTER_NAME": "Тест", "GIT_AUTHOR_EMAIL": "test@localhost", "GIT_COMMITTER_EMAIL": "test@localhost"} {
		t.Setenv(k, v)
	}
	run(t, root, "init", "-b", "main")
	put(t, filepath.Join(root, "a.txt"), "initial")
	app := desktop.New(nil, nil, nil)
	app.ConfigureGit(usecase.NewGit(gitcli.Local{}))
	return root, app.Commands()
}

func info(t *testing.T, c *desktop.Commands, file string) domain.GitInfo {
	t.Helper()
	i, err := c.GitInfo(file, true)
	if err != nil {
		t.Fatal(err)
	}
	return i
}

func request(t *testing.T, c *desktop.Commands, file, action, ref string) domain.GitRequest {
	t.Helper()
	i := info(t, c, file)
	q := domain.GitRequest{File: file, Action: action, Root: i.Root, Branch: i.Branch, Head: i.Head, Ref: ref}
	for _, r := range i.Refs {
		if r.ID == ref {
			q.Hash = r.Hash
		}
	}
	if ref != "" && q.Hash == "" {
		t.Fatalf("нет %s в %v", ref, i.Refs)
	}
	return q
}
func must(t *testing.T, c *desktop.Commands, q domain.GitRequest) string {
	t.Helper()
	v, err := c.GitRun(q)
	if err != nil {
		t.Fatalf("%s: %v", q.Action, err)
	}
	return v
}
func reject(t *testing.T, c *desktop.Commands, q domain.GitRequest) {
	t.Helper()
	if _, err := c.GitRun(q); err == nil {
		t.Fatalf("неожиданный успех %s", q.Action)
	}
}

func TestBranchesAndWorktrees(t *testing.T) {
	root, c := repo(t)
	file := filepath.Join(root, "a.txt")
	if i := info(t, c, file); i.Head != "" || i.Branch != "main" || i.Root != root {
		t.Fatal(i)
	}
	if i := info(t, c, filepath.Join(t.TempDir(), "file")); i.Root != "" {
		t.Fatal(i)
	}
	q := request(t, c, file, "commit", "")
	q.Message = "первый"
	q.Paths = []string{"a.txt"}
	must(t, c, q)
	run(t, root, "tag", "-a", "v1", "-m", "первая")
	q = request(t, c, file, "create", "refs/tags/v1")
	q.Name = "--bad"
	reject(t, c, q)
	q.Name = "work/first"
	must(t, c, q)
	reject(t, c, q)
	put(t, file, "feature")
	run(t, root, "commit", "-am", "новое")
	must(t, c, request(t, c, file, "switch", "refs/heads/main"))
	must(t, c, request(t, c, file, "merge", "refs/heads/work/first"))
	if run(t, root, "show", "HEAD:a.txt") != "feature" {
		t.Fatal("слияние не обновило main")
	}
	q = request(t, c, file, "delete", "refs/heads/work/first")
	reject(t, c, q)
	q.Confirm = true
	must(t, c, q)
	q = request(t, c, file, "delete", "refs/heads/main")
	q.Confirm = true
	reject(t, c, q)
	must(t, c, request(t, c, file, "detach", "refs/tags/v1"))
	if info(t, c, file).Branch != "" {
		t.Fatal("ожидался detached HEAD")
	}
	extra := filepath.Join(t.TempDir(), "working tree")
	run(t, root, "worktree", "add", extra, "main")
	if i := info(t, c, filepath.Join(extra, "a.txt")); i.Root != extra || i.Branch != "main" {
		t.Fatal(i)
	}
}

func TestSelectedFilesAndRollback(t *testing.T) {
	root, c := repo(t)
	file := filepath.Join(root, "a.txt")
	run(t, root, "add", "a.txt")
	run(t, root, "commit", "-m", "первый")
	put(t, file, "staged")
	run(t, root, "add", "a.txt")
	name := ":(glob)* [пример].go"
	if os.PathSeparator == '\\' {
		name = "имя с пробелами.go"
	}
	put(t, filepath.Join(root, name), "package example")
	put(t, filepath.Join(root, "other"), "other")
	q := request(t, c, file, "commit", "")
	q.Paths = []string{name}
	q.Message = "только выбранный файл"
	must(t, c, q)
	if run(t, root, "show", "HEAD:a.txt") != "initial" || run(t, root, "show", ":a.txt") != "staged" {
		t.Fatal("потеря чужого индекса")
	}
	changes, err := c.GitChanges(file)
	if err != nil || len(changes) != 2 {
		t.Fatal(changes, err)
	}
	q = request(t, c, file, "diff", "")
	q.Paths = []string{"a.txt"}
	if !strings.Contains(must(t, c, q), "+staged") {
		t.Fatal("нет diff")
	}
	q.Action = "rollbackPreview"
	token := must(t, c, q)
	q.Action = "rollback"
	q.Token = token
	reject(t, c, q)
	put(t, file, "external")
	q.Confirm = true
	reject(t, c, q)
	q.Action = "rollbackPreview"
	q.Token = must(t, c, q)
	q.Action = "rollback"
	must(t, c, q)
	if data, _ := os.ReadFile(file); string(data) != "initial" {
		t.Fatal("откат не выполнен")
	}
	q.Paths = []string{"other"}
	q.Action = "rollbackPreview"
	reject(t, c, q)
	q.Paths = []string{"../other"}
	q.Action = "commit"
	reject(t, c, q)
	if data, _ := os.ReadFile(filepath.Join(root, "other")); string(data) != "other" {
		t.Fatal("удалён новый файл")
	}
}

func TestLocalRemote(t *testing.T) {
	root, c := repo(t)
	file := filepath.Join(root, "a.txt")
	run(t, root, "add", "a.txt")
	run(t, root, "commit", "-m", "первый")
	bare := filepath.Join(t.TempDir(), "remote.git")
	run(t, root, "clone", "--bare", root, bare)
	q := domain.GitRequest{Action: "clone", Parent: t.TempDir(), Name: "copy", Source: bare}
	other := must(t, c, q)
	reject(t, c, q)
	q.Source = "ext::invalid"
	q.Name = "bad"
	reject(t, c, q)
	q.Source = "https://user:secret@example.invalid/repo"
	reject(t, c, q)
	run(t, root, "remote", "add", "origin", bare)
	run(t, other, "switch", "-c", "topic/new")
	put(t, filepath.Join(other, "a.txt"), "feature")
	run(t, other, "commit", "-am", "изменение")
	run(t, other, "push", "origin", "topic/new")
	must(t, c, request(t, c, file, "fetch", ""))
	ref := "refs/remotes/origin/topic/new"
	must(t, c, request(t, c, file, "switch", ref))
	if run(t, root, "rev-parse", "--abbrev-ref", "@{upstream}") != "origin/topic/new" {
		t.Fatal("нет связи")
	}
	old := request(t, c, file, "delete", ref)
	old.Confirm = true
	put(t, filepath.Join(other, "a.txt"), "more")
	run(t, other, "commit", "-am", "ещё")
	run(t, other, "push", "origin", "topic/new")
	reject(t, c, old)
	q = request(t, c, file, "pull", "")
	q.Remote = "origin"
	q.Name = "topic/new"
	must(t, c, q)
	put(t, file, "ours")
	run(t, root, "commit", "-am", "свой")
	q = request(t, c, file, "outgoing", "")
	q.Remote = "origin"
	q.Name = "topic/new"
	if !strings.Contains(must(t, c, q), "свой") {
		t.Fatal("нет коммита")
	}
	q.Action = "push"
	q.Track = true
	must(t, c, q)
	if run(t, bare, "show", "topic/new:a.txt") != "ours" {
		t.Fatal("push")
	}
	q = request(t, c, file, "delete", ref)
	q.Confirm = true
	must(t, c, q)
	if run(t, bare, "branch", "--list", "topic/new") != "" {
		t.Fatal("ветка осталась на сервере")
	}
}

func TestCancelled(t *testing.T) {
	root, _ := repo(t)
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := (gitcli.Local{}).Inspect(ctx, filepath.Join(root, "a.txt"), true); err == nil {
		t.Fatal("отмена не сработала")
	}
}

func TestDirtyAndOrder(t *testing.T) {
	root, c := repo(t)
	file := filepath.Join(root, "a.txt")
	run(t, root, "add", "a.txt")
	run(t, root, "commit", "-m", "основание")
	run(t, root, "branch", "z-first")
	put(t, file, "later")
	if i, err := c.GitInfo(file, false); err != nil || !i.Dirty {
		t.Fatal(i, err)
	}
	t.Setenv("GIT_COMMITTER_DATE", "2035-01-02T10:00:00Z")
	run(t, root, "commit", "-am", "новый коммит")
	run(t, root, "branch", "a-last")
	i := info(t, c, file)
	if len(i.Refs) != 3 || i.Refs[0].Name != "a-last" || i.Refs[1].Name != "main" || i.Refs[2].Name != "z-first" || i.Refs[0].Subject != "новый коммит" || i.Refs[0].Author != "Тест" {
		t.Fatal(i)
	}
	put(t, file, "changed")
	run(t, root, "config", "filter.demo.clean", "cat")
	if i, err := c.GitInfo(file, false); err != nil || i.Dirty {
		t.Fatal("фоновый status с фильтром", i, err)
	}
}

func TestRefChangedBeforeDeletion(t *testing.T) {
	root, c := repo(t)
	file := filepath.Join(root, "a.txt")
	run(t, root, "add", "a.txt")
	run(t, root, "commit", "-m", "первый")
	run(t, root, "branch", "old")
	q := request(t, c, file, "delete", "refs/heads/old")
	q.Confirm = true
	q.Hash = "bad"
	reject(t, c, q)
	if run(t, root, "branch", "--list", "old") == "" {
		t.Fatal("удалена изменившаяся ветка")
	}
}

func TestWorkspaceStatus(t *testing.T) {
	root, c := repo(t)
	dir := filepath.Join(root, "вложенная папка")
	if err := os.Mkdir(dir, 0700); err != nil {
		t.Fatal(err)
	}
	put(t, filepath.Join(dir, "edit.java"), "old")
	put(t, filepath.Join(dir, "gone.go"), "del")
	run(t, root, "add", ".")
	run(t, root, "commit", "-m", "начало")
	put(t, filepath.Join(root, "a.txt"), "outside")
	put(t, filepath.Join(dir, "edit.java"), "new")
	put(t, filepath.Join(dir, "новый файл.txt"), "new")
	put(t, filepath.Join(dir, "add.yml"), "add")
	run(t, dir, "add", "add.yml")
	run(t, dir, "rm", "gone.go")
	changes, err := c.GitWorkspaceStatus(dir)
	if err != nil || len(changes) != 4 {
		t.Fatalf("%v %v", changes, err)
	}
	want := map[string]string{"edit.java": " M", "gone.go": "D ", "add.yml": "A ", "новый файл.txt": "??"}
	for _, change := range changes {
		if want[change.Path] != change.Status {
			t.Fatalf("%q %q", change.Path, change.Status)
		}
	}
	run(t, root, "config", "filter.test.clean", "cat")
	if changes, err = c.GitWorkspaceStatus(root); err != nil || len(changes) != 0 {
		t.Fatalf("фоновый вызов с фильтром: %v %v", changes, err)
	}
}

func TestIgnoredFiles(t *testing.T) {
	root, c := repo(t)
	dir := filepath.Join(root, "проект")
	deep := filepath.Join(dir, "cache", "подкаталог")
	if err := os.MkdirAll(deep, 0700); err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(root, "a.txt")
	put(t, filepath.Join(dir, "tracked.tmp"), "old")
	run(t, root, "add", ".")
	run(t, root, "commit", "-m", "начало")
	put(t, filepath.Join(root, ".gitignore"), "*.tmp\ncache/\n")
	put(t, filepath.Join(dir, ".gitignore"), "!keep.tmp\n")
	put(t, filepath.Join(dir, "tracked.tmp"), "edit")
	put(t, filepath.Join(dir, "skip.tmp"), "ignored")
	put(t, filepath.Join(dir, "keep.tmp"), "new")
	put(t, filepath.Join(deep, "файл с пробелами"), "ignored")
	run(t, root, "add", ".gitignore", "проект/.gitignore")
	run(t, root, "commit", "-m", "правила")
	changes, err := c.GitWorkspaceStatus(dir)
	want := map[string]string{"cache/": "!!", "skip.tmp": "!!", "keep.tmp": "??", "tracked.tmp": " M"}
	if err != nil || len(changes) != len(want) {
		t.Fatal(changes, err)
	}
	for _, change := range changes {
		if want[change.Path] != change.Status {
			t.Fatal(change)
		}
	}
	if got, err := c.GitWorkspaceStatus(deep); err != nil || len(got) != 1 || got[0].Path != "./" || got[0].Status != "!!" {
		t.Fatal(got, err)
	}
	changes, err = c.GitChanges(file)
	if err != nil || len(changes) != len(want) {
		t.Fatal(changes, err)
	}
	ignored := must(t, c, request(t, c, file, "ignored", ""))
	if ignored != "проект/cache/подкаталог/файл с пробелами\x00проект/skip.tmp\x00" {
		t.Fatalf("%q", ignored)
	}
	// Устаревший выбор и прямой запрос не должны обходить правила Git.
	for _, action := range []string{"commit", "rollbackPreview", "diff"} {
		q := request(t, c, file, action, "")
		q.Paths, q.Message = []string{"проект/skip.tmp"}, "проверка"
		reject(t, c, q)
	}
	q := request(t, c, file, "commit", "")
	q.Paths, q.Message = []string{"проект/keep.tmp", "проект/tracked.tmp"}, "выбор"
	must(t, c, q)
	if run(t, root, "status", "--porcelain") != "" || run(t, root, "ls-files", "проект/skip.tmp", "проект/cache") != "" {
		t.Fatal("нарушен состав коммита")
	}
}

func TestIgnoredAfterRemovingFromIndex(t *testing.T) {
	root, c := repo(t)
	file := filepath.Join(root, "a.txt")
	if err := os.Mkdir(filepath.Join(root, "cache"), 0700); err != nil {
		t.Fatal(err)
	}
	put(t, filepath.Join(root, "cache", "local"), "old")
	put(t, filepath.Join(root, "cache", "gone"), "old")
	run(t, root, "add", ".")
	run(t, root, "commit", "-m", "начало")
	run(t, root, "rm", "--cached", "a.txt", "cache/local")
	run(t, root, "rm", "cache/gone")
	put(t, filepath.Join(root, ".gitignore"), "a.txt\ncache/\n")
	put(t, file, "local")
	put(t, filepath.Join(root, "cache", "local"), "local")
	changes, err := c.GitChanges(file)
	if err != nil {
		t.Fatal(err)
	}
	var deleted []string
	for _, change := range changes {
		if change.Status == "D " {
			deleted = append(deleted, change.Path)
		}
	}
	if len(deleted) != 1 || deleted[0] != "cache/gone" {
		t.Fatal(changes)
	}
	for _, name := range []string{"a.txt", "cache/local"} {
		q := request(t, c, file, "commit", "")
		q.Paths, q.Message = []string{name}, "проверка"
		reject(t, c, q)
	}
	if run(t, root, "ls-files") != "" {
		t.Fatal("исключённый файл вернулся в индекс")
	}
}

func TestGitLineBase(t *testing.T) {
	root, c := repo(t)
	file := filepath.Join(root, "a.txt")
	check := func(file string, want string, exists, inHead bool) {
		t.Helper()
		base, err := c.GitLineBase(file)
		if err != nil || (base != nil) != exists || base != nil && (base.Text != want || base.InHead != inHead) {
			t.Errorf("%s: %+v, %v", file, base, err)
		}
	}
	check(file, "", false, false)
	run(t, root, "add", "--", "a.txt")
	check(file, "", true, false)
	run(t, root, "rm", "--cached", "--", "a.txt")
	check(file, "", false, false)
	put(t, filepath.Join(root, ".gitignore"), "*.tmp\n")
	ignored := filepath.Join(root, "skip.tmp")
	put(t, ignored, "ignored")
	check(ignored, "", false, false)
	folder := filepath.Join(root, "src")
	if err := os.Mkdir(folder, 0700); err != nil {
		t.Fatal(err)
	}
	code := filepath.Join(folder, "имя [1].go")
	put(t, code, "a\r\nb\r\n")
	binary := filepath.Join(root, "data.bin")
	put(t, binary, "a\x00c")
	empty := filepath.Join(root, "empty")
	put(t, empty, "")
	run(t, root, "add", ".")
	check(code, "", true, false)
	run(t, root, "commit", "-m", "base")
	check(binary, "", false, false)
	check(empty, "", true, true)
	check(file, "initial", true, true)
	put(t, code, "a\nstage\n")
	run(t, root, "add", ".")
	put(t, code, "changed")
	before := run(t, root, "status", "--porcelain")
	check(code, "a\r\nb\r\n", true, true)
	if after := run(t, root, "status", "--porcelain"); before != after {
		t.Fatal(after)
	}
	run(t, root, "commit", "-m", "update")
	check(code, "a\nstage\n", true, true)
	newPath := filepath.Join(root, "--new")
	put(t, newPath, "new")
	check(newPath, "", false, false)
	run(t, root, "add", ".")
	check(newPath, "", true, false)
	run(t, root, "rm", "--cached", "--", "--new")
	check(newPath, "", false, false)
	check(filepath.Join(t.TempDir(), "file"), "", false, false)
}
