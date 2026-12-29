package desktop

import (
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"testing"

	"stroka/internal/infrastructure/gitcli"
	"stroka/internal/usecase"
)

func TestGitWorkspaceFilesCommands(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("нет системного Git")
	}
	t.Setenv("HOME", t.TempDir())
	t.Setenv("GIT_CONFIG_NOSYSTEM", "1")
	t.Setenv("GIT_CONFIG_GLOBAL", os.DevNull)
	app := windowApp(t.TempDir())
	app.ConfigureGit(usecase.NewGit(gitcli.Local{}))
	c := app.Commands()
	state, err := c.WorkspaceAttach(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	root := state.Root
	repo := filepath.Join(root, "проект")
	if err := os.Mkdir(repo, 0700); err != nil {
		t.Fatal(err)
	}
	if err := c.GitWorkspaceRun(root, "проект", true, "", "init"); err != nil {
		t.Fatal(err)
	}
	paths := []string{"за пределами", "проект/a", "проект/b", "проект/c.log"}
	for _, path := range paths {
		if err := os.WriteFile(filepath.Join(root, path), []byte("текст"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	ignore := filepath.Join(repo, ".gitignore")
	if err := os.WriteFile(ignore, []byte("*.log\n"), 0600); err != nil {
		t.Fatal(err)
	}
	groups, err := c.GitWorkspaceFiles(root, paths)
	if err != nil || len(groups) != 1 || groups[0].Root != repo ||
		!slices.Equal(groups[0].Untracked, []int{1, 2}) || !slices.Equal(groups[0].Ignore, []int{1, 2}) {
		t.Fatalf("выделение %+v, ошибка %v", groups, err)
	}

	// Некорректный второй путь должен остановить запись до изменения первого.
	for _, path := range []string{"../b", "проект", "проект/.git/HEAD", "проект/нет", "за пределами"} {
		if _, err := c.GitWorkspaceFilesRun(root, []string{paths[1], path}, repo, "ignore"); err == nil {
			t.Fatalf("принят путь %q", path)
		}
	}
	if data, err := os.ReadFile(ignore); err != nil || string(data) != "*.log\n" {
		t.Fatalf("изменились правила %q, ошибка %v", data, err)
	}

	// В промежутке между открытием меню и действием первый путь уже добавили.
	if err := c.GitWorkspaceRun(root, paths[1], false, repo, "add"); err != nil {
		t.Fatal(err)
	}
	if n, err := c.GitWorkspaceFilesRun(root, paths[1:], repo, "add"); err != nil || n != 1 {
		t.Fatalf("добавлено %d, ошибка %v", n, err)
	}
	if _, err := c.WorkspaceAttach(t.TempDir()); err != nil {
		t.Fatal(err)
	}
	if _, err := c.GitWorkspaceFiles(root, paths); err == nil {
		t.Fatal("меню другого пространства")
	}
	if _, err := c.GitWorkspaceFilesRun(root, paths[1:], repo, "unstageNew"); err == nil {
		t.Fatal("принято устаревшее выделение")
	}
}
