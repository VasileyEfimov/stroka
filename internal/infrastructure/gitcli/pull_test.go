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

// Две копии одной истории. Вторая меняет файл и публикует его в локальный
// bare-репозиторий. Имена локальной и выбранной удалённой ветки различаются.
func pullRepo(t *testing.T, local string) (*desktop.Commands, domain.GitRequest, string) {
	t.Helper()
	root, c := repo(t)
	file := filepath.Join(root, "a.txt")
	run(t, root, "add", "a.txt")
	run(t, root, "commit", "-m", "база")
	bare := filepath.Join(t.TempDir(), "remote.git")
	run(t, root, "clone", "--bare", root, bare)
	run(t, root, "remote", "add", "origin", bare)
	other := filepath.Join(t.TempDir(), "other")
	run(t, root, "clone", bare, other)
	run(t, other, "switch", "-c", "release/new")
	put(t, filepath.Join(other, "a.txt"), "remote")
	run(t, other, "commit", "-am", "удалённый")
	run(t, other, "push", "origin", "release/new")
	if local != "" {
		put(t, filepath.Join(root, local), "local")
		run(t, root, "add", local)
		run(t, root, "commit", "-m", "локальный")
	}
	q := request(t, c, file, "pull", "")
	q.Remote = "origin"
	q.Name = "release/new"
	return c, q, other
}

func pullChoice(t *testing.T, c *desktop.Commands, q domain.GitRequest) domain.GitRequest {
	t.Helper()
	var reply struct {
		Ahead, Behind int
		Hash, Token   string
	}
	data := must(t, c, q)
	if err := json.Unmarshal([]byte(data), &reply); err != nil || reply.Ahead != 1 || reply.Behind != 1 || reply.Token == "" || reply.Hash != run(t, q.Root, "rev-parse", "FETCH_HEAD") {
		t.Fatalf("ожидался выбор стратегии, получено %q", data)
	}
	if run(t, q.Root, "rev-parse", "HEAD") != q.Head || run(t, q.Root, "status", "--porcelain") != "" {
		t.Fatal("запрос решения изменил ветку или файлы")
	}
	q.Hash, q.Token, q.Confirm = reply.Hash, reply.Token, true
	return q
}

func TestPullChoice(t *testing.T) {
	for _, strategy := range []string{"merge", "rebase"} {
		t.Run(strategy, func(t *testing.T) {
			c, q, _ := pullRepo(t, "local.txt")
			run(t, q.Root, "config", "merge.ff", "only")
			// Неявное выполнение запрещено. При отмене следующий Pull снова предлагает выбор.
			pullChoice(t, c, q)
			q = pullChoice(t, c, q)
			q.Strategy = strategy
			// Продолжение использует уже полученный коммит без нового доступа к серверу.
			run(t, q.Root, "remote", "set-url", "origin", filepath.Join(t.TempDir(), "offline"))
			must(t, c, q)
			if run(t, q.Root, "branch", "--show-current") != "main" || run(t, q.Root, "show", "HEAD:a.txt") != "remote" || run(t, q.Root, "show", "HEAD:local.txt") != "local" || run(t, q.Root, "status", "--porcelain") != "" {
				t.Fatal("не сохранились оба набора правок")
			}
			parents := run(t, q.Root, "log", "-1", "--format=%P")
			if strategy == "merge" && parents != q.Head+" "+q.Hash || strategy == "rebase" && parents != q.Hash {
				t.Fatalf("родители нового коммита %s", parents)
			}
		})
	}
}

func TestPullFastForwardAndAhead(t *testing.T) {
	c, q, _ := pullRepo(t, "")
	if must(t, c, q) != "" || run(t, q.Root, "rev-parse", "HEAD") != run(t, q.Root, "rev-parse", "FETCH_HEAD") {
		t.Fatal("ожидался fast-forward без выбора")
	}
	q.Head = run(t, q.Root, "rev-parse", "HEAD")
	must(t, c, q)
	run(t, q.Root, "commit", "--allow-empty", "-m", "впереди")
	q.Head = run(t, q.Root, "rev-parse", "HEAD")
	if must(t, c, q) != "" || run(t, q.Root, "rev-parse", "HEAD") != q.Head {
		t.Fatal("локальные коммиты должны остаться на месте")
	}
	q.Name = "missing"
	reject(t, c, q)
}

func TestPullRejectsStaleOrUnsafeChoice(t *testing.T) {
	c, q, other := pullRepo(t, "local.txt")
	q = pullChoice(t, c, q)
	q.Strategy = "rebase"
	for _, change := range []func(*domain.GitRequest){
		func(candidate *domain.GitRequest) { candidate.Confirm = false },
		func(candidate *domain.GitRequest) { candidate.Strategy = "--exec" },
		func(candidate *domain.GitRequest) { candidate.Hash = candidate.Head },
		func(candidate *domain.GitRequest) { candidate.Name = "main" },
		func(candidate *domain.GitRequest) { candidate.Token = "" },
	} {
		candidate := q
		change(&candidate)
		reject(t, c, candidate)
	}
	put(t, q.File, "правки")
	run(t, q.Root, "add", "a.txt")
	for _, strategy := range []string{"rebase", "merge"} {
		q.Strategy = strategy
		reject(t, c, q)
	}
	if run(t, q.Root, "show", ":a.txt") != "правки" {
		t.Fatal("изменён индекс")
	}
	run(t, q.Root, "restore", "--source=HEAD", "--staged", "--worktree", "a.txt")
	run(t, other, "commit", "--allow-empty", "-m", "другой коммит")
	run(t, other, "push", "origin", "release/new")
	run(t, q.Root, "fetch", "origin", "release/new")
	reject(t, c, q)
	if run(t, q.Root, "rev-parse", "HEAD") != q.Head {
		t.Fatal("изменился HEAD")
	}
	run(t, q.Root, "commit", "--allow-empty", "-m", "новый локальный")
	reject(t, c, q)
}

func TestPullConflicts(t *testing.T) {
	for _, strategy := range []string{"merge", "rebase"} {
		t.Run(strategy, func(t *testing.T) {
			c, q, _ := pullRepo(t, "a.txt")
			q = pullChoice(t, c, q)
			q.Strategy = strategy
			if _, err := c.GitRun(q); err == nil || !strings.Contains(err.Error(), "git "+strategy+" --abort") || !strings.Contains(err.Error(), "git "+strategy+" --continue") {
				t.Fatalf("нет подсказки для конфликта %v", err)
			}
			if run(t, q.Root, "diff", "--name-only", "--diff-filter=U") != "a.txt" {
				t.Fatal("нет конфликта")
			}
			run(t, q.Root, strategy, "--abort")
			if run(t, q.Root, "rev-parse", "HEAD") != q.Head {
				t.Fatal("HEAD не восстановлен")
			}
		})
	}
}

func TestPullIgnoredCollision(t *testing.T) {
	c, q, other := pullRepo(t, "local.txt")
	put(t, filepath.Join(other, "generated.txt"), "remote")
	run(t, other, "add", "generated.txt")
	run(t, other, "commit", "--amend", "--no-edit")
	run(t, other, "push", "origin", "HEAD:refs/heads/with-ignored")
	q.Name = "with-ignored"
	put(t, filepath.Join(q.Root, ".git", "info", "exclude"), "generated.txt\n")
	ignored := filepath.Join(q.Root, "generated.txt")
	put(t, ignored, "private")
	q = pullChoice(t, c, q)
	for _, strategy := range []string{"merge", "rebase"} {
		q.Strategy = strategy
		reject(t, c, q)
		if data, err := os.ReadFile(ignored); err != nil || string(data) != "private" {
			t.Fatal("перезаписан игнорируемый файл")
		}
	}
}

// В конечных деревьях файла generated.txt нет. Но при переносе первой
// локальной правки Rebase временно восстанавливает его и может затереть
// одноимённый игнорируемый файл, который появился после переименования.
func TestPullRebaseIntermediateFile(t *testing.T) {
	c, q, _ := pullRepo(t, "generated.txt")
	run(t, q.Root, "mv", "generated.txt", "final.txt")
	run(t, q.Root, "commit", "-m", "перенос")
	q.Head = run(t, q.Root, "rev-parse", "HEAD")
	put(t, filepath.Join(q.Root, ".git", "info", "exclude"), "generated.txt\n")
	ignored := filepath.Join(q.Root, "generated.txt")
	put(t, ignored, "private")
	var choice struct{ Hash, Token string }
	if err := json.Unmarshal([]byte(must(t, c, q)), &choice); err != nil {
		t.Fatal(err)
	}
	q.Strategy, q.Hash, q.Token, q.Confirm = "rebase", choice.Hash, choice.Token, true
	reject(t, c, q)
	if data, err := os.ReadFile(ignored); err != nil || string(data) != "private" {
		t.Fatal("игнорируемый файл был затронут промежуточным коммитом")
	}
	if run(t, q.Root, "rev-parse", "HEAD") != q.Head {
		t.Fatal("HEAD изменился")
	}
	q.Strategy = "merge"
	must(t, c, q)
	if data, err := os.ReadFile(ignored); err != nil || string(data) != "private" {
		t.Fatal("игнорируемый файл не сохранён")
	}
}

func TestPullUnrelated(t *testing.T) {
	c, q, other := pullRepo(t, "local.txt")
	run(t, other, "switch", "--orphan", "unrelated")
	run(t, other, "commit", "--allow-empty", "-m", "независимая история")
	run(t, other, "push", "origin", "unrelated")
	q.Name = "unrelated"
	if _, err := c.GitRun(q); err == nil || !strings.Contains(err.Error(), "общего предка") {
		t.Fatalf("неожиданный результат %v", err)
	}
	if run(t, q.Root, "rev-parse", "HEAD") != q.Head {
		t.Fatal("HEAD изменился")
	}
}
