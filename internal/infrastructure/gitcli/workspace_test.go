package gitcli_test

import (
	"os"
	"os/exec"
	"path/filepath"
	"testing"

	"stroka/internal/adapter/desktop"
	"stroka/internal/infrastructure/files"
	"stroka/internal/infrastructure/gitcli"
	"stroka/internal/usecase"
)

func TestWorkspaceGitDirectory(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("нет системного Git")
	}
	t.Setenv("HOME", t.TempDir())
	t.Setenv("GIT_CONFIG_NOSYSTEM", "1")
	t.Setenv("GIT_CONFIG_GLOBAL", os.DevNull)
	app := desktop.New(nil, nil, nil)
	app.ConfigureWorkspaces(usecase.NewWorkspaces(&files.Workspace{Directory: t.TempDir()}))
	app.ConfigureGit(usecase.NewGit(gitcli.Local{}))
	c := app.Commands()
	root := t.TempDir()
	state, err := c.WorkspaceAttach(root)
	if err != nil {
		t.Fatal(err)
	}
	root = state.Root
	const name = "мой проект"
	dir := filepath.Join(root, name)
	if err := os.MkdirAll(filepath.Join(dir, "src"), 0700); err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(dir, "src", "test.txt")
	put(t, file, "исходный текст")
	command := func(root, rel, action string) error {
		repo := ""
		if action == "add" || action == "unstageNew" {
			repo = dir
		}
		return c.GitWorkspaceRun(root, rel, true, repo, action)
	}
	check := func(rel string, want string) {
		t.Helper()
		menu, err := c.GitWorkspaceMenu(root, rel, true)
		got := ""
		if menu.Init {
			got = "init"
		} else if menu.Root != "" {
			got = "add"
		}
		if err != nil || got != want {
			t.Fatalf("GitWorkspaceMenu(%q) = %q, %v", rel, got, err)
		}
	}
	check("", "init")
	check(name, "init")
	if err := command(root, name, "init"); err != nil {
		t.Fatal(err)
	}
	got := info(t, c, file)
	if got.Root != dir || got.Head != "" || got.Branch == "" || len(got.Remotes) != 0 {
		t.Fatal(got)
	}
	if data, err := os.ReadFile(file); err != nil || string(data) != "исходный текст" || run(t, dir, "ls-files") != "" {
		t.Fatal("файл или индекс изменён", err)
	}
	check(name, "add")
	check(name+"/src", "add")
	check(name+"/.git", "")
	for _, rel := range []string{name, name + "/src", name + "/src/test.txt", "../outside", "нет"} {
		if err := command(root, rel, "init"); err == nil {
			t.Fatalf("разрешена инициализация %q", rel)
		}
	}
	if _, err := os.Lstat(filepath.Join(dir, "src", ".git")); !os.IsNotExist(err) {
		t.Fatal("создан вложенный репозиторий")
	}
	put(t, filepath.Join(dir, ".gitignore"), "*.tmp\n")
	put(t, filepath.Join(dir, "src", "ignored.tmp"), "игнорируется")
	put(t, filepath.Join(dir, "outside.txt"), "соседний файл")
	if err := command(root, name+"/src", "add"); err != nil {
		t.Fatal(err)
	}
	if staged := run(t, dir, "ls-files"); staged != "src/test.txt" {
		t.Fatal(staged)
	}
	rel := name + "/src/test.txt"
	menu, err := c.GitWorkspaceMenu(root, rel, false)
	if err != nil || !menu.Added || menu.Root != dir {
		t.Fatal(menu, err)
	}
	if err := c.GitWorkspaceRun(root, rel, false, dir, "unstageNew"); err != nil {
		t.Fatal(err)
	}
	if got := run(t, dir, "ls-files"); got != "" {
		t.Fatal(got)
	}
	if err := c.GitWorkspaceRun(root, rel, false, dir, "add"); err != nil {
		t.Fatal(err)
	}
	run(t, dir, "-c", "user.name=Test", "-c", "user.email=t@localhost", "commit", "-m", "Тест")
	put(t, file, "вторая версия")
	put(t, filepath.Join(dir, "src", "new.txt"), "новый")
	if err := command(root, name, "add"); err != nil {
		t.Fatal(err)
	}
	menu, err = c.GitWorkspaceMenu(root, name+"/src", true)
	if err != nil || !menu.Added {
		t.Fatal(menu, err)
	}
	if err := command(root, name+"/src", "unstageNew"); err != nil {
		t.Fatal(err)
	}
	if got := run(t, dir, "ls-files"); got != ".gitignore\noutside.txt\nsrc/test.txt" {
		t.Fatal(got)
	}
	if got := run(t, dir, "show", ":src/test.txt"); got != "вторая версия" {
		t.Fatal(got)
	}
	if _, err := os.Stat(filepath.Join(dir, "src", "new.txt")); err != nil {
		t.Fatal(err)
	}
	if err := c.GitWorkspaceRun(root, rel, false, dir, "unstageNew"); err == nil {
		t.Fatal("удалён отслеживаемый файл")
	}
	if err := command(root, "", "add"); err == nil {
		t.Fatal("добавление вне Git")
	}
	if err := command(root, name, "push"); err == nil {
		t.Fatal("посторонняя операция")
	}
	run(t, root, "init", "--bare", "bare")
	check("bare", "")
	if err := os.Mkdir(filepath.Join(root, "linked"), 0700); err != nil {
		t.Fatal(err)
	}
	put(t, filepath.Join(root, "linked", ".git"), "gitdir: ../other")
	if err := command(root, "linked", "init"); err == nil {
		t.Fatal("перезапись ссылки worktree")
	}
	if err := os.Symlink(t.TempDir(), filepath.Join(root, "link")); err == nil {
		if err := command(root, "link", "init"); err == nil {
			t.Fatal("принята ссылка")
		}
	}
	next, err := c.WorkspaceAttach(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	if err := command(root, "", "init"); err == nil {
		t.Fatal("принят прежний корень")
	}
	if err := command(next.Root, "", "init"); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(next.Root, ".git", "HEAD")); err != nil {
		t.Fatal(err)
	}
}

func TestWorkspaceGitAddMenu(t *testing.T) {
	root, _ := repo(t)
	client := gitcli.Local{}
	const name = "тест [1].txt"
	file := filepath.Join(root, name)
	put(t, file, "первая")
	check := func(untracked, added bool) {
		t.Helper()
		menu, err := client.WorkspaceMenu(t.Context(), file, false)
		if err != nil || menu.Root != root || menu.Untracked != untracked || menu.Added != added {
			t.Fatalf("меню %+v, %v, ждали untracked=%v added=%v", menu, err, untracked, added)
		}
	}
	add := func() error { return client.RunWorkspace(t.Context(), file, false, root, "add") }
	check(true, false)
	put(t, filepath.Join(root, ".gitignore"), "*.txt\n")
	check(false, false)
	if add() == nil {
		t.Fatal("принята команда устаревшего меню для игнорируемого файла")
	}
	put(t, filepath.Join(root, ".gitignore"), "")
	if err := add(); err != nil {
		t.Fatal(err)
	}
	check(false, true)
	put(t, file, "вторая")
	check(false, true)
	if add() == nil || run(t, root, "show", ":"+name) != "первая" {
		t.Fatal("устаревшая команда добавления затёрла версию в индексе")
	}
	run(t, root, "commit", "-m", "Первая версия")
	check(false, false)
	if add() == nil {
		t.Fatal("повторное добавление изменённого файла")
	}
	run(t, root, "add", "--", name)
	check(false, false)
	run(t, root, "commit", "-m", "Вторая версия")
	check(false, false)
}

func TestWorkspaceGitIgnore(t *testing.T) {
	root, _ := repo(t)
	client := gitcli.Local{}
	dir := filepath.Join(root, "sub")
	if err := os.Mkdir(dir, 0700); err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(dir, "test [1].txt")
	put(t, file, "тест")
	name := filepath.Join(root, ".gitignore")
	put(t, name, "*.tmp\r\n# конец")
	for range 2 {
		if err := client.RunWorkspace(t.Context(), file, false, root, "ignore"); err != nil {
			t.Fatal(err)
		}
	}
	got, err := os.ReadFile(name)
	if err != nil || string(got) != "*.tmp\r\n# конец\r\n/sub/test\\ \\[1\\].txt\r\n" {
		t.Fatal(string(got), err)
	}
	if got := run(t, root, "check-ignore", "--", "sub/test [1].txt", "test [1].txt", "sub/test 1.txt"); got != "sub/test [1].txt" {
		t.Fatal(got)
	}
	if err := os.Remove(name); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(file, name); err == nil {
		if err := client.RunWorkspace(t.Context(), file, false, root, "ignore"); err == nil {
			t.Fatal("запись в ссылку .gitignore")
		}
	}
}

// Контекстное меню передаёт удалённый путь как источник команды, даже
// если ни сам файл, ни его родительская папка уже не существуют.
func TestWorkspaceGitRestoreDeleted(t *testing.T) {
	root, c := repo(t)
	dir := filepath.Join(root, "docs")
	if err := os.Mkdir(dir, 0700); err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(dir, "note.md")
	put(t, file, "сохранённая версия")
	run(t, root, "add", "docs/note.md")
	run(t, root, "commit", "-m", "Документ")
	for _, staged := range []bool{false, true} {
		if staged {
			run(t, root, "rm", "--", "docs/note.md")
		} else {
			if err := os.Remove(file); err != nil {
				t.Fatal(err)
			}
			if err := os.Remove(dir); err != nil {
				t.Fatal(err)
			}
		}
		q := request(t, c, file, "rollbackPreview", "")
		q.Paths = []string{"docs/note.md"}
		q.Token = must(t, c, q)
		q.Action = "rollback"
		q.Confirm = true
		must(t, c, q)
		if got, err := os.ReadFile(file); err != nil || string(got) != "сохранённая версия" {
			t.Fatal(string(got), err)
		}
		if got := run(t, root, "status", "--short", "--", "docs"); got != "" {
			t.Fatal(got)
		}
	}
}
