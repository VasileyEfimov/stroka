package gitcli

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"unicode/utf8"

	"stroka/internal/domain"
)

var staleMerge = errors.New("слияние или индекс изменились, откройте Commit заново")

// MERGE_HEAD относится к текущему рабочему дереву. В linked worktree
// .git является файлом, а в самом MERGE_HEAD может быть несколько родителей.
func mergeSnapshot(ctx context.Context, root string) (*domain.GitMerge, error) {
	dir, err := git(ctx, root, "rev-parse", "--absolute-git-dir")
	if err != nil {
		return nil, err
	}
	name := filepath.Join(dir, "MERGE_HEAD")
	stat, err := os.Lstat(name)
	if os.IsNotExist(err) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if !stat.Mode().IsRegular() || stat.Size() == 0 || stat.Size() > 65536 {
		return nil, errors.New("некорректный MERGE_HEAD, проверьте git status")
	}
	parents, err := os.ReadFile(name)
	if err != nil {
		return nil, err
	}

	// Один снимок даёт и список файлов, и полные хеши, и режимы файлов.
	// Изменения рабочего дерева сверх индекса в него не попадают.
	raw, err := run(ctx, root, "", "diff", "--cached", "--raw", "--no-abbrev", "--no-renames",
		"--no-ext-diff", "--no-textconv", "--ignore-submodules=none", "--ita-invisible-in-index", "-z", "HEAD", "--")
	if err != nil {
		return nil, err
	}
	sum := sha256.New()
	sum.Write(parents)
	sum.Write([]byte{0})
	sum.Write([]byte(raw))
	merge := &domain.GitMerge{Token: fmt.Sprintf("%x", sum.Sum(nil))}
	// При --no-renames каждая запись содержит заголовок со статусом
	// в конце и один буквальный путь. Обе части завершаются NUL.
	for raw != "" {
		header, rest, ok := strings.Cut(raw, "\x00")
		path, next, terminated := strings.Cut(rest, "\x00")
		if !ok || !terminated || len(header) < 2 || header[len(header)-2] != ' ' || !filepath.IsLocal(path) || !utf8.ValidString(path) {
			return nil, errors.New("не удалось прочитать список файлов слияния")
		}
		merge.Changes = append(merge.Changes, domain.GitChange{Path: path, Status: header[len(header)-1:]})
		raw = next
	}
	return merge, nil
}

func finishMerge(ctx context.Context, q domain.GitRequest, merge *domain.GitMerge) (string, error) {
	if merge == nil || q.Token != merge.Token {
		return "", staleMerge
	}
	if q.Action == "diff" {
		if len(q.Paths) != 1 {
			return "", errors.New("выберите один файл")
		}
		for _, change := range merge.Changes {
			if change.Path != q.Paths[0] {
				continue
			}
			args := []string{"diff", "--no-color", "--no-ext-diff", "--no-textconv", "--stat", "--patch", "--ignore-submodules=none"}
			if change.Status == "U" {
				args = append(args, "--cc")
			} else {
				args = append(args, "--cached", "HEAD")
			}
			return git(ctx, q.Root, append(args, "--", change.Path)...)
		}
		return "", staleMerge
	}
	for i, change := range merge.Changes {
		if change.Status == "U" {
			return "", fmt.Errorf("не разрешён конфликт в %q, исправьте файл и добавьте результат в индекс через git add", change.Path)
		}
		if i >= len(q.Paths) || q.Paths[i] != change.Path {
			return "", staleMerge
		}
	}
	if !q.Confirm || len(q.Paths) != len(merge.Changes) {
		return "", staleMerge
	}
	// Во время слияния Git запрещает даже полный список путей.
	// Коммитим ровно подготовленный индекс, без add и без --only.
	return git(ctx, q.Root, "commit", "-m", q.Message)
}

func unresolved(merge *domain.GitMerge) bool {
	if merge != nil {
		for _, c := range merge.Changes {
			if c.Status == "U" {
				return true
			}
		}
	}
	return false
}

// Обычный снимок не должен подсчитывать изменения второй раз. Без
// MERGE_HEAD нет прерываемого merge даже при конфликте rebase/cherry-pick.
func mergeConflict(ctx context.Context, root string) bool {
	dir := filepath.Join(root, ".git")
	if fi, err := os.Lstat(dir); err == nil && fi.Mode().IsRegular() {
		var err error
		dir, err = git(ctx, root, "rev-parse", "--absolute-git-dir")
		if err != nil {
			return false
		}
	}
	if fi, err := os.Lstat(filepath.Join(dir, "MERGE_HEAD")); err != nil || !fi.Mode().IsRegular() || fi.Size() == 0 {
		return false
	}
	raw, err := runGit(ctx, root, "", "", "ls-files", "-u", "-z")
	return err == nil && raw != ""
}

// До подтверждения и непосредственно перед отменой сверяем не только
// MERGE_HEAD и индекс, но и текст правок, внесённых поверх конфликта.
func abortMerge(ctx context.Context, q domain.GitRequest) (string, error) {
	merge, err := mergeSnapshot(ctx, q.Root)
	if err != nil {
		return "", err
	}
	stale := errors.New("слияние, индекс или файлы изменились, откройте Abort Merge заново")
	if !unresolved(merge) {
		return "", stale
	}
	stages, err := runGit(ctx, q.Root, "", "", "ls-files", "--stage", "--unmerged", "-z")
	if err != nil {
		return "", err
	}
	sum := sha256.New()
	sum.Write([]byte(merge.Token))
	sum.Write([]byte(stages))
	// Большой патч нужен только для сверки. Передаём его прямо в хеш,
	// не удерживая содержимое файлов ни в Go, ни в консоли.
	_, err = runGitOutput(ctx, q.Root, "", "", sum, "diff", "--binary", "--no-color", "--no-ext-diff", "--no-textconv", "--no-renames", "--full-index", "HEAD", "--")
	if err != nil {
		return "", err
	}
	token := fmt.Sprintf("%x", sum.Sum(nil))
	if q.Action == "abortPreview" && q.Token == merge.Token {
		return token, nil
	}
	if q.Action != "abortMerge" || !q.Confirm || q.Token != token {
		return "", stale
	}
	return git(ctx, q.Root, "merge", "--abort")
}
