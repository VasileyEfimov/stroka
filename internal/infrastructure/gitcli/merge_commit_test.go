package gitcli_test

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"stroka/internal/adapter/desktop"
	"stroka/internal/domain"
)

func conflictedPull(t *testing.T) (*desktop.Commands, domain.GitRequest) {
	t.Helper()
	c, q, _ := pullRepo(t, "a.txt")
	q = pullChoice(t, c, q)
	q.Strategy = "merge"
	reject(t, c, q)
	if run(t, q.Root, "rev-parse", "MERGE_HEAD") != q.Hash {
		t.Fatal("нет незавершённого слияния")
	}
	return c, q
}

func TestCommitAfterMerge(t *testing.T) {
	c, pull := conflictedPull(t)
	put(t, pull.File, "согласовано")
	run(t, pull.Root, "add", "a.txt")
	put(t, pull.File, "сверху")
	put(t, filepath.Join(pull.Root, "untracked"), "отдельный файл")
	q := request(t, c, pull.File, "commit", "")
	q.Paths = []string{"a.txt"}
	merge := info(t, c, q.File).Merge
	if merge == nil || merge.Token == "" {
		t.Fatal("не обнаружено слияние")
	}
	q.Token = merge.Token
	q.Confirm = true
	q.Action = "diff"
	if diff := must(t, c, q); !strings.Contains(diff, "+согласовано") || strings.Contains(diff, "+сверху") {
		t.Fatal(diff)
	}
	q.Action = "commit"
	q.Message = "Завершить слияние\n\nРазрешён конфликт"
	must(t, c, q)
	if run(t, q.Root, "log", "-1", "--format=%P") != pull.Head+" "+pull.Hash || run(t, q.Root, "log", "-1", "--format=%B") != q.Message {
		t.Fatal("родители или сообщение коммита слияния изменились")
	}
	if run(t, q.Root, "show", "HEAD:a.txt") != "согласовано" || run(t, q.Root, "status", "--porcelain") != "M a.txt\n?? untracked" {
		t.Fatal("в коммит попали неподготовленные правки")
	}
	data, err := os.ReadFile(q.File)
	if err != nil || !strings.Contains(string(data), "сверху") {
		t.Fatal("потеряны изменения на диске")
	}
}

func TestMergeCommitConflicts(t *testing.T) {
	c, pull := conflictedPull(t)
	q := request(t, c, pull.File, "commit", "")
	merge := info(t, c, q.File).Merge
	if merge == nil || len(merge.Changes) != 1 || merge.Changes[0].Status != "U" || merge.Changes[0].Path != "a.txt" {
		t.Fatalf("ожидался конфликт: %+v", merge)
	}
	q.Paths = []string{"a.txt"}
	q.Token, q.Confirm, q.Message = merge.Token, true, "конфликт"
	q.Action = "diff"
	if diff := must(t, c, q); !strings.Contains(diff, "a.txt") {
		t.Fatalf("нет предпросмотра конфликта %s", diff)
	}
	q.Action = "commit"
	before := run(t, q.Root, "ls-files", "-u")
	if _, err := c.GitRun(q); err == nil || !strings.Contains(err.Error(), "конфликт") || !strings.Contains(err.Error(), "git add") {
		t.Fatalf("нет подсказки: %v", err)
	}
	if before == "" || before != run(t, q.Root, "ls-files", "-u") || run(t, q.Root, "rev-parse", "HEAD") != pull.Head {
		t.Fatal("конфликт отмечен решённым без подтверждения")
	}
	// Для завершения слияния нужны два родителя даже при том же дереве.
	put(t, q.File, "local")
	run(t, q.Root, "add", "a.txt")
	reject(t, c, q)
	merge = info(t, c, q.File).Merge
	if merge == nil || len(merge.Changes) != 0 {
		t.Fatal("ожидался индекс без отличий от HEAD")
	}
	q.Token, q.Paths = merge.Token, nil
	must(t, c, q)
	if run(t, q.Root, "log", "-1", "--format=%P") != pull.Head+" "+pull.Hash || info(t, c, q.File).Merge != nil {
		t.Fatal("пустое слияние не завершено")
	}
}

func TestMergeCommitChangedIndex(t *testing.T) {
	c, pull := conflictedPull(t)
	q := request(t, c, pull.File, "commit", "")
	put(t, q.File, "решение")
	put(t, filepath.Join(q.Root, "b.txt"), "дополнение")
	put(t, filepath.Join(q.Root, "other.txt"), "вне индекса")
	run(t, q.Root, "add", "a.txt", "b.txt")
	merge := info(t, c, q.File).Merge
	if merge == nil || len(merge.Changes) != 2 {
		t.Fatalf("индекс: %+v", merge)
	}
	// Старая обычная форма не должна превратиться в коммит всего индекса
	// или выполнить intent-to-add перед отказом Git.
	q.Message = "проверка"
	q.Paths = []string{"other.txt"}
	reject(t, c, q)
	if run(t, q.Root, "ls-files", "other.txt") != "" {
		t.Fatal("посторонний файл добавлен в индекс")
	}
	q.Paths = []string{"a.txt", "b.txt"}
	q.Token = merge.Token
	reject(t, c, q)
	q.Confirm = true
	q.Paths = q.Paths[:1]
	reject(t, c, q)
	q.Paths = append(q.Paths, "b.txt")
	put(t, q.File, "другой вариант")
	run(t, q.Root, "add", "a.txt")
	reject(t, c, q)
	q.Action = "diff"
	q.Paths = q.Paths[:1]
	reject(t, c, q)
	if run(t, q.Root, "rev-parse", "HEAD") != pull.Head || run(t, q.Root, "show", ":a.txt") != "другой вариант" {
		t.Fatal("изменились HEAD или индекс")
	}
	q.Action = "commit"
	q.Paths = append(q.Paths, "b.txt")
	q.Token = info(t, c, q.File).Merge.Token
	run(t, q.Root, "merge", "--abort")
	put(t, q.File, "обычная правка")
	put(t, filepath.Join(q.Root, "b.txt"), "тоже изменён")
	reject(t, c, q)
	if run(t, q.Root, "rev-parse", "HEAD") != pull.Head {
		t.Fatal("после отмены слияния выполнился обычный коммит")
	}
}

func TestMergeCommitWorktree(t *testing.T) {
	root, c := repo(t)
	run(t, root, "add", "a.txt")
	run(t, root, "commit", "-m", "база")
	dir := filepath.Join(t.TempDir(), "copy")
	run(t, root, "worktree", "add", "-b", "copy", dir)
	name := "вложено [1].txt"
	run(t, root, "mv", "a.txt", name)
	run(t, root, "commit", "-m", "переименование")
	run(t, dir, "merge", "--no-ff", "--no-commit", "main")
	file := filepath.Join(dir, name)
	if info(t, c, filepath.Join(root, name)).Merge != nil {
		t.Fatal("состояние попало в другое рабочее дерево")
	}
	reduced, err := c.GitInfo(file, false)
	if err != nil || reduced.Merge != nil {
		t.Fatal("фоновый запрос не должен читать индекс слияния")
	}
	q := request(t, c, file, "commit", "")
	merge := info(t, c, file).Merge
	if merge == nil || len(merge.Changes) != 2 {
		t.Fatalf("нет индекса в linked worktree: %+v", merge)
	}
	for _, change := range merge.Changes {
		q.Paths = append(q.Paths, change.Path)
	}
	q.Token, q.Confirm, q.Message = merge.Token, true, "из рабочего дерева"
	must(t, c, q)
	if run(t, dir, "log", "-1", "--format=%P") != q.Head+" "+run(t, root, "rev-parse", "HEAD") || run(t, dir, "status", "--porcelain") != "" {
		t.Fatal("слияние в linked worktree не завершено")
	}
}

func TestAbortMergeGuard(t *testing.T) {
	c, pull := conflictedPull(t)
	active := func() bool {
		snap, err := c.GitSnapshot(pull.Root)
		if err != nil {
			t.Fatal(err)
		}
		return snap.Info.CanAbortMerge
	}
	if !active() {
		t.Fatal("нет кнопки при конфликте")
	}
	q := request(t, c, pull.File, "abortPreview", "")
	q.Token = info(t, c, q.File).Merge.Token
	preview := must(t, c, q)
	abort := q
	abort.Action = "abortMerge"
	abort.Token = preview
	reject(t, c, abort)
	abort.Confirm = true
	put(t, pull.File, "решение из другой программы")
	reject(t, c, abort)
	abort.Token = must(t, c, q)
	must(t, c, abort)
	if active() || run(t, q.Root, "rev-parse", "HEAD") != pull.Head || run(t, q.Root, "status", "--porcelain") != "" {
		t.Fatal("слияние не отменено")
	}
	reject(t, c, abort)
}

func TestAbortUnavailableAfterResolution(t *testing.T) {
	c, pull := conflictedPull(t)
	q := request(t, c, pull.File, "abortPreview", "")
	q.Token = info(t, c, q.File).Merge.Token
	q.Token = must(t, c, q)
	put(t, q.File, "готово")
	run(t, q.Root, "add", "a.txt")
	snap, err := c.GitSnapshot(q.Root)
	if err != nil || snap.Info.CanAbortMerge || info(t, c, q.File).CanAbortMerge {
		t.Fatal(snap, err)
	}
	q.Action = "abortMerge"
	q.Confirm = true
	reject(t, c, q)
}
