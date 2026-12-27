package gitcli

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path"
	"path/filepath"
	"strings"

	"stroka/internal/domain"
)

// Обычный Pull возвращает пустую строку. Только при расхождении GitRun
// возвращает JSON с данными для выбора. Вывод Git в этот ответ не попадает.
type pullChoice struct {
	Hash   string `json:"hash"`
	Token  string `json:"token"`
	Ahead  int    `json:"ahead"`
	Behind int    `json:"behind"`
}

var stalePull = errors.New("ветка или полученный коммит изменились, откройте Pull заново")

func (l Local) pull(ctx context.Context, q domain.GitRequest) (string, error) {
	cmd := func(args ...string) (string, error) { return git(ctx, q.Root, args...) }
	if q.Strategy == "" {
		if q.Confirm || q.Token != "" || q.Hash != "" {
			return "", errors.New("укажите Merge или Rebase")
		}
		if _, err := cmd("fetch", "--progress", "--no-recurse-submodules", "--", q.Remote, "refs/heads/"+q.Name); err != nil {
			return "", err
		}
	} else if !q.Confirm || q.Head == "" || (q.Strategy != "merge" && q.Strategy != "rebase") {
		return "", errors.New("подтвердите Merge или Rebase")
	}

	// Привязываем выбор к снимку обеих веток. Пока открыто окно, другой
	// процесс может сделать fetch. Само объединение всегда идёт по полному хешу.
	hash, err := cmd("rev-parse", "--verify", "FETCH_HEAD^{commit}")
	if err != nil {
		return "", err
	}
	token := fmt.Sprintf("%x", sha256.Sum256([]byte(strings.Join([]string{q.Root, q.Branch, q.Head, q.Remote, q.Name, hash}, "\x00"))))
	if q.Strategy != "" && (q.Hash != hash || q.Token != token) {
		return "", stalePull
	}
	current, err := l.Inspect(ctx, q.File, false)
	if err != nil {
		return "", err
	}
	if current.Root != q.Root || current.Head != q.Head || current.Branch != q.Branch {
		return "", stalePull
	}

	dir, err := cmd("rev-parse", "--absolute-git-dir")
	if err != nil {
		return "", err
	}
	if state := pullInProgress(dir); state != "" {
		return "", errors.New(state)
	}

	// Сравниваем историю, а не текст ошибки, зависящий от языка и версии Git.
	if q.Head != "" {
		base, err := cmd("merge-base", q.Head, hash)
		if exitCode(err, 1) {
			return "", errors.New("у веток нет доступного общего предка, проверьте выбранную ветку и глубину клонирования")
		}
		if err != nil {
			return "", err
		}
		if q.Strategy != "" && (base == q.Head || base == hash) {
			return "", stalePull
		}
		if base == hash {
			return "", nil
		}
		if base != q.Head && q.Strategy == "" {
			counts, err := cmd("rev-list", "--left-right", "--count", q.Head+"..."+hash, "--")
			if err != nil {
				return "", err
			}
			choice := pullChoice{Hash: hash, Token: token}
			if _, err := fmt.Sscan(counts, &choice.Ahead, &choice.Behind); err != nil {
				return "", err
			}
			data, err := json.Marshal(choice)
			return string(data), err
		}
	}
	if q.Strategy != "" {
		status, err := cmd("status", "--porcelain=v1", "--untracked-files=no")
		if err != nil {
			return "", err
		}
		if status != "" {
			return "", errors.New("есть незакоммиченные правки отслеживаемых файлов. Создайте коммит или уберите правки в stash и повторите Pull")
		}
	}
	if err := checkIncomingFiles(ctx, q, hash); err != nil {
		return "", err
	}
	switch q.Strategy {
	case "merge":
		_, err = cmd("merge", "--no-edit", "--no-ff", "--no-squash", "--commit", "--no-autostash", "--no-overwrite-ignore", "--", hash)
	case "rebase":
		// Не переносим указатели соседних веток и не прячем рабочие правки автоматически.
		_, err = cmd("-c", "rebase.updateRefs=false", "rebase", "--no-autostash", "--no-fork-point", hash)
	default:
		_, err = cmd("merge", "--ff-only", "--no-overwrite-ignore", "--", hash)
	}
	if err != nil {
		if state := pullInProgress(dir); state != "" {
			return "", fmt.Errorf("%s\n%w", state, err)
		}
	}
	return "", err
}

// Для linked worktree служебные файлы находятся вне рабочего дерева.
func pullInProgress(dir string) string {
	has := func(name string) bool { _, err := os.Stat(filepath.Join(dir, name)); return err == nil }
	switch {
	case has("rebase-apply/applying"):
		return "Сначала завершите применение патчей. Проверьте git status."
	case has("rebase-merge") || has("rebase-apply"):
		return "Rebase не завершён. Проверьте git status, разрешите конфликты и добавьте исправленные файлы в индекс. Затем выполните git rebase --continue или отмените через git rebase --abort."
	case has("MERGE_HEAD"):
		return "Merge не завершён. Проверьте git status, разрешите конфликты и добавьте исправленные файлы в индекс. Затем откройте Commit в Stroka или выполните git merge --continue. Для отмены используйте git merge --abort."
	case has("CHERRY_PICK_HEAD") || has("REVERT_HEAD") || has("sequencer"):
		return "Сначала завершите текущую операцию Git. Проверьте git status."
	}
	return ""
}

// При слиянии и Rebase Git может перезаписать игнорируемый файл.
// Учитываем и пути из .gitignore, но сворачиваем целиком неотслеживаемые
// каталоги. Большой каталог зависимостей тогда занимает одну запись.
func checkIncomingFiles(ctx context.Context, q domain.GitRequest, hash string) error {
	data, err := run(ctx, q.Root, "", "ls-files", "--others", "--directory", "-z")
	if err != nil || data == "" {
		return err
	}
	untracked := make(map[string]bool)
	for name := range strings.SplitSeq(data, "\x00") {
		untracked[name] = true
	}
	args := []string{"diff", "--no-ext-diff", "--no-textconv", "--no-renames", "--name-only", "--diff-filter=A", "-z", q.Head, hash, "--"}
	if q.Head == "" {
		args = []string{"ls-tree", "-r", "--name-only", "-z", hash}
	}
	names, err := run(ctx, q.Root, "", args...)
	if err != nil {
		return err
	}
	if q.Strategy == "rebase" {
		// В промежуточных коммитах могут создаваться файлы, которых уже нет
		// ни в HEAD, ни на сервере. Rebase воспроизводит эти коммиты по очереди.
		local, err := run(ctx, q.Root, "", "log", "--format=", "--no-ext-diff", "--no-textconv", "--no-renames", "--name-only", "--diff-filter=A", "-z", hash+".."+q.Head, "--")
		if err != nil {
			return err
		}
		names += local
	}
	for name := range strings.SplitSeq(names, "\x00") {
		if name == "" {
			continue
		}
		if !filepath.IsLocal(name) {
			return errors.New("недопустимый путь в полученном коммите")
		}
		conflict := untracked[name] || untracked[name+"/"]
		// Путь может лежать внутри свёрнутого каталога или за локальным
		// файлом, который Git заменил бы каталогом.
		for dir := path.Dir(name); !conflict && dir != "."; dir = path.Dir(dir) {
			if untracked[dir] {
				conflict = true
				break
			}
			if untracked[dir+"/"] {
				_, err := os.Lstat(filepath.Join(q.Root, name))
				conflict = !os.IsNotExist(err)
				break
			}
		}
		if conflict {
			return fmt.Errorf("Pull может перезаписать локальный путь %q. Сохраните его отдельно и повторите Pull", name)
		}
	}
	return nil
}
