package gitcli

import (
	"context"
	"errors"
	"os"
	"path"
	"path/filepath"
	"slices"
	"sort"
	"strconv"
	"strings"
	"unicode/utf8"

	"stroka/internal/domain"
)

type Local struct{}

func backgroundStatusAllowed(ctx context.Context, root string) bool {
	// Фоновые запросы не должны запускать фильтры из конфигурации проекта.
	_, err := git(ctx, root, "config", "--local", "--includes", "--name-only", "--get-regexp", `^filter\..*\.(process|clean)$`)
	return exitCode(err, 1)
}

func (Local) Dirty(ctx context.Context, root string) bool {
	if !backgroundStatusAllowed(ctx, root) {
		return false
	}
	output, err := git(ctx, root, "status", "--porcelain=v1", "--untracked-files=normal", "--ignore-submodules=all")
	return err == nil && output != ""
}

func (Local) Inspect(ctx context.Context, file string, full bool) (domain.GitInfo, error) {
	var info domain.GitInfo
	if !filepath.IsAbs(file) {
		return info, nil
	}
	dir := filepath.Dir(file)
	root, err := repositoryRoot(ctx, dir)
	if err != nil || root == "" {
		return info, err
	}
	info.Root = filepath.Clean(root)
	info.Name = filepath.Base(info.Root)
	// У удалённого файла мог исчезнуть и родительский каталог.
	// Проверенный корень существует в обоих случаях.
	ref, err := git(ctx, info.Root, "symbolic-ref", "--quiet", "HEAD")
	if err != nil && !exitCode(err, 1) {
		return info, err
	}
	info.Branch = strings.TrimPrefix(ref, "refs/heads/")
	info.Head, err = git(ctx, info.Root, "rev-parse", "--verify", "--quiet", "HEAD")
	if err != nil && !(info.Branch != "" && exitCode(err, 1)) {
		return info, err
	}
	if full {
		info.Merge, err = mergeSnapshot(ctx, info.Root)
		if err != nil {
			return info, err
		}
		if info.Merge == nil {
			// При Rebase и cherry-pick MERGE_HEAD отсутствует.
			raw, err := runGit(ctx, info.Root, "", "", "ls-files", "-u", "-z")
			if err != nil {
				return info, err
			}
			for record := range strings.SplitSeq(raw, "\x00") {
				_, name, ok := strings.Cut(record, "\t")
				if ok && filepath.IsLocal(name) && utf8.ValidString(name) {
					info.Conflicts = append(info.Conflicts, name)
				}
			}
			info.Conflicts = slices.Compact(info.Conflicts)
		}
		info.CanAbortMerge = unresolved(info.Merge)
		return info, loadRefs(ctx, &info)
	}
	info.CanAbortMerge = mergeConflict(ctx, info.Root)
	return info, nil
}

func repositoryRoot(ctx context.Context, dir string) (string, error) {
	return cachedRepositoryRoot(ctx, dir, nil)
}

// В пределах одного выделения соседние каталоги с общим .git требуют
// только одного rev-parse. Вложенный репозиторий получит собственный ключ.
func cachedRepositoryRoot(ctx context.Context, dir string, roots map[string]string) (string, error) {
	// Не запускаем Git на каждой вкладке вне рабочего дерева. В linked worktree
	// и подмодулях .git является обычным файлом, а не каталогом.
	for {
		marker := filepath.Join(dir, ".git")
		entry, err := os.Lstat(marker)
		if err == nil {
			// Пустая папка .git сама по себе не является репозиторием.
			if entry.IsDir() {
				if _, err := os.Stat(filepath.Join(marker, "HEAD")); err != nil {
					return "", nil
				}
			} else if !entry.Mode().IsRegular() {
				return "", nil
			}
			break
		}
		if !os.IsNotExist(err) || filepath.Dir(dir) == dir {
			return "", nil
		}
		dir = filepath.Dir(dir)
	}
	if root, ok := roots[dir]; ok {
		return root, nil
	}
	root, err := git(ctx, dir, "rev-parse", "--show-toplevel")
	if err != nil {
		return "", err
	}
	root = filepath.Clean(root)
	if roots != nil {
		roots[dir] = root
	}
	return root, nil
}

// Весь репозиторий проверяется единожды. Для индикатора учитываем и
// неотслеживаемые вложенные деревья, и скрытые за !! удаления из индекса.
func (Local) BackgroundStatus(ctx context.Context, root string) ([]domain.GitChange, bool, error) {
	if !backgroundStatusAllowed(ctx, root) {
		return nil, false, nil
	}
	data, err := run(ctx, root, "", "status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all", "--ignored=matching", "--ignore-submodules=all", "--", ".")
	if err != nil {
		return nil, false, err
	}
	changes, err := parseChanges(root, data)
	for row := range strings.SplitSeq(data, "\x00") {
		if row != "" && !strings.HasPrefix(row, "!! ") {
			return changes, true, err
		}
	}
	return changes, false, err
}

// WorkspaceStatus ограничен выбранной папкой. Porcelain отдаёт пути от корня
// репозитория даже при запуске в подкаталоге. Возвращаем пути от пространства.
func (Local) WorkspaceStatus(ctx context.Context, dir string) ([]domain.GitChange, error) {
	if !filepath.IsAbs(dir) {
		return nil, nil
	}
	dir = filepath.Clean(dir)
	root, err := repositoryRoot(ctx, dir)
	if err != nil || root == "" || !backgroundStatusAllowed(ctx, root) {
		return nil, err
	}
	prefix, err := filepath.Rel(root, dir)
	if err != nil || !filepath.IsLocal(prefix) {
		return nil, err
	}
	if prefix == "." {
		prefix = ""
	} else {
		prefix = filepath.ToSlash(prefix) + "/"
	}
	// Целиком игнорируемые каталоги Git возвращает как «каталог/».
	// При фоновом обновлении не перечисляем всё содержимое node_modules и сборок.
	data, err := run(ctx, dir, "", "status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all", "--ignored=matching", "--ignore-submodules=all", "--", ".")
	if err != nil {
		return nil, err
	}
	changes, err := parseChanges(root, data)
	if err != nil {
		return nil, err
	}
	visible := changes[:0]
	for _, change := range changes {
		path, ok := strings.CutPrefix(change.Path, prefix)
		if change.Status == "!!" && strings.HasSuffix(change.Path, "/") && strings.HasPrefix(prefix, change.Path) {
			// Пространство открыто внутри исключённого каталога репозитория.
			change.Path = "./"
			visible = append(visible, change)
		} else if ok && path != "" && (change.Status == "!!" || !strings.HasSuffix(path, "/")) {
			change.Path = path
			visible = append(visible, change)
		}
	}
	return visible, nil
}

func loadRefs(ctx context.Context, info *domain.GitInfo) error {
	names, err := git(ctx, info.Root, "remote")
	if err != nil {
		return err
	}
	if names != "" {
		info.Remotes = strings.Split(names, "\n")
	}
	// NUL разделяет поля даже для тем с табуляцией и кавычками. Символьный
	// origin/HEAD не является отдельной веткой. Для аннотированного тега
	// показываем сведения о коммите, на который он указывает.
	const format = "%(refname)%00%(objectname)%00%(committerdate:unix)%00%(authorname)%00%(subject)%00%(symref)%00%(upstream)%00%(*objectname)%00%(*committerdate:unix)%00%(*authorname)%00%(*subject)"
	data, err := git(ctx, info.Root, "for-each-ref", "--format="+format, "refs/heads/", "refs/remotes/", "refs/tags/")
	if err != nil {
		return err
	}
	for _, line := range strings.Split(data, "\n") {
		f := strings.Split(line, "\x00")
		if len(f) != 11 || f[5] != "" || !utf8.ValidString(f[0]) {
			continue
		}
		parts := strings.SplitN(f[0], "/", 3)
		if len(parts) != 3 {
			continue
		}
		r := domain.GitRef{ID: f[0], Name: parts[2], Kind: parts[1], Upstream: f[6]}
		if r.Kind == "remotes" {
			for _, name := range info.Remotes {
				if strings.HasPrefix(r.Name, name+"/") && len(name) > len(r.Remote) {
					r.Remote = name
				}
			}
		}
		if f[7] != "" {
			f = f[7:]
		} else {
			f = f[1:]
		}
		r.Hash = f[0]
		r.Time, _ = strconv.ParseInt(f[1], 10, 64)
		r.Author, r.Subject = f[2], f[3]
		info.Refs = append(info.Refs, r)
	}
	sort.Slice(info.Refs, func(i, j int) bool {
		a, b := info.Refs[i], info.Refs[j]
		if a.Time != b.Time {
			return a.Time > b.Time
		}
		return a.ID < b.ID
	})
	return nil
}

func changesForAction(ctx context.Context, root string) ([]domain.GitChange, error) {
	// Без распознавания переименований обе стороны доступны для явного выбора.
	data, err := run(ctx, root, "", "status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all", "--ignored=matching")
	if err != nil {
		return nil, err
	}
	return parseChanges(root, data)
}

func parseChanges(root, data string) ([]domain.GitChange, error) {
	var changes []domain.GitChange
	var stagedDeletion, ignored bool
	for _, row := range strings.Split(data, "\x00") {
		if row == "" {
			continue
		}
		if len(row) < 4 || !utf8.ValidString(row) {
			return nil, errors.New("не удалось прочитать имя файла Git в UTF-8")
		}
		changes = append(changes, domain.GitChange{Status: row[:2], Path: row[3:]})
		stagedDeletion = stagedDeletion || row[:2] == "D "
		ignored = ignored || row[:2] == "!!"
	}
	if stagedDeletion && ignored {
		// После git rm --cached один и тот же путь может быть удалением
		// в индексе и игнорируемым файлом на диске. commit --only вернул бы
		// его в индекс. При исключении всей папки различаем оставшиеся
		// на диске файлы и настоящие удаления внутри неё.
		excluded := make(map[string]bool)
		for _, change := range changes {
			if change.Status == "!!" {
				excluded[change.Path] = true
			}
		}
		changes = slices.DeleteFunc(changes, func(c domain.GitChange) bool {
			if c.Status != "D " {
				return false
			}
			if excluded[c.Path] {
				return true
			}
			for dir := path.Dir(c.Path); dir != "." && dir != "/"; dir = path.Dir(dir) {
				if excluded[dir+"/"] {
					_, err := os.Lstat(filepath.Join(root, c.Path))
					return !os.IsNotExist(err)
				}
			}
			return false
		})
	}
	return changes, nil
}
