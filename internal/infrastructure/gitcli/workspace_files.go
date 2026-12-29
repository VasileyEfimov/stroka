package gitcli

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"

	"stroka/internal/domain"
)

// Индексы в исходном выделении нужны меню, а Git принимает имена от корня
// конкретного репозитория. Оба списка идут в порядке первого появления.
type workspaceSelection struct {
	root  string
	names []string
	ids   []int
}

func workspaceSelections(ctx context.Context, paths []string, expected string) ([]*workspaceSelection, error) {
	var groups []*workspaceSelection
	byRoot := make(map[string]*workspaceSelection)
	roots := make(map[string]string)
	dirs := make(map[string]string)
	seen := make(map[string]bool)
	for id, path := range paths {
		if !filepath.IsAbs(path) || filepath.Clean(path) != path {
			return nil, errors.New("нужен абсолютный путь файла")
		}
		if seen[path] {
			continue
		}
		seen[path] = true
		info, err := os.Lstat(path)
		if err != nil {
			return nil, err
		}
		if !info.Mode().IsRegular() {
			return nil, errors.New("выберите обычный файл")
		}
		dir := filepath.Dir(path)
		root, ok := dirs[dir]
		if !ok {
			actual, err := filepath.EvalSymlinks(dir)
			if err != nil || actual != dir {
				return nil, errors.New("путь изменился или содержит ссылку")
			}
			root, err = cachedRepositoryRoot(ctx, dir, roots)
			if err != nil {
				return nil, err
			}
			dirs[dir] = root
		}
		if expected != "" && root != expected {
			return nil, errors.New("репозиторий изменился, откройте меню заново")
		}
		if root == "" {
			continue
		}
		rel, err := filepath.Rel(root, path)
		if err != nil || !filepath.IsLocal(rel) {
			return nil, errors.New("путь вне репозитория Git")
		}
		rel = filepath.ToSlash(rel)
		for part := range strings.SplitSeq(rel, "/") {
			if strings.EqualFold(part, ".git") {
				return nil, errors.New("выберите файл рабочего дерева Git")
			}
		}
		group := byRoot[root]
		if group == nil {
			group = &workspaceSelection{root: root}
			byRoot[root] = group
			groups = append(groups, group)
		}
		group.names = append(group.names, rel)
		group.ids = append(group.ids, id)
	}
	return groups, nil
}

// ls-files и diff не читают pathspec из stdin. Укладываемся в ограничение
// командной строки Windows даже с кавычками. Обе команды завершают записи NUL.
func (s *workspaceSelection) readPaths(ctx context.Context, args ...string) (string, error) {
	var result strings.Builder
	for names := s.names; len(names) != 0; {
		n, size := 0, 0
		for n < len(names) && size+len(names[n])+3 <= 24<<10 {
			size += len(names[n]) + 3
			n++
		}
		if n == 0 {
			return "", errors.New("слишком длинный путь для Git")
		}
		raw, err := runGit(ctx, s.root, "", "", append(args, names[:n]...)...)
		if err != nil {
			return "", err
		}
		result.WriteString(raw)
		names = names[n:]
	}
	return result.String(), nil
}

// Статус индекса имеет приоритет. Например, после git rm --cached путь
// одновременно удалён из индекса и виден ls-files как неотслеживаемый.
// Повторное добавление такого файла отменило бы подготовленное удаление.
func (s *workspaceSelection) statuses(ctx context.Context, action string) (map[string]string, error) {
	status := make(map[string]string, len(s.names))
	diff := func(cached bool) error {
		args := []string{"diff", "--no-ext-diff", "--no-textconv", "--no-renames", "--name-status", "-z"}
		if cached {
			args = append(args, "--cached")
		}
		raw, err := s.readPaths(ctx, append(args, "--")...)
		if err != nil {
			return err
		}
		for raw != "" {
			code, rest, ok := strings.Cut(raw, "\x00")
			name, tail, found := strings.Cut(rest, "\x00")
			if !ok || !found || name == "" {
				return errors.New("не удалось прочитать статус файла Git")
			}
			if status[name] == "" && (cached || code == "M" || code == "T") {
				status[name] = code
			}
			raw = tail
		}
		return nil
	}
	if err := diff(true); err != nil {
		return nil, err
	}
	// Для меню не запускаем настроенные проектом clean/process-фильтры.
	if action == "" && backgroundStatusAllowed(ctx, s.root) {
		if err := diff(false); err != nil {
			return nil, err
		}
	}
	if action != "unstageNew" {
		raw, err := s.readPaths(ctx, "ls-files", "--others", "--exclude-standard", "-z", "--")
		if err != nil {
			return nil, err
		}
		for name := range strings.SplitSeq(raw, "\x00") {
			if name != "" && status[name] == "" {
				status[name] = "?"
			}
		}
	}
	return status, nil
}

func (Local) WorkspaceFiles(ctx context.Context, paths []string) ([]domain.GitWorkspaceGroup, error) {
	selections, err := workspaceSelections(ctx, paths, "")
	if err != nil {
		return nil, err
	}
	groups := make([]domain.GitWorkspaceGroup, 0, len(selections))
	for _, s := range selections {
		status, err := s.statuses(ctx, "")
		if err != nil {
			return nil, err
		}
		ignored, err := ignoredFiles(ctx, s.root, s.names)
		if err != nil {
			return nil, err
		}
		group := domain.GitWorkspaceGroup{Root: s.root}
		for i, name := range s.names {
			id := s.ids[i]
			switch status[name] {
			case "?":
				group.Untracked = append(group.Untracked, id)
			case "A":
				group.Added = append(group.Added, id)
			case "M", "T":
				group.Modified = append(group.Modified, id)
			}
			if !ignored[name] {
				group.Ignore = append(group.Ignore, id)
			}
		}
		groups = append(groups, group)
	}
	return groups, nil
}

func (Local) RunWorkspaceFiles(ctx context.Context, paths []string, repo, action string) (int, error) {
	if repo == "" {
		return 0, errors.New("каталог не входит в рабочее дерево Git")
	}
	if action != "add" && action != "unstageNew" && action != "ignore" {
		return 0, errors.New("недопустимая операция Git в пространстве")
	}
	selections, err := workspaceSelections(ctx, paths, repo)
	if err != nil || len(selections) == 0 {
		return 0, err
	}
	s := selections[0]
	if action == "ignore" {
		return appendIgnoreFiles(ctx, repo, s.names)
	}
	status, err := s.statuses(ctx, action)
	if err != nil {
		return 0, err
	}
	var selected []string
	for _, name := range s.names {
		if action == "add" && status[name] == "?" || action == "unstageNew" && status[name] == "A" {
			selected = append(selected, name)
		}
	}
	if len(selected) == 0 {
		return 0, nil
	}
	input := strings.Join(selected, "\x00") + "\x00"
	if action == "add" {
		_, err = runGit(ctx, repo, input, "", "add", "--pathspec-from-file=-", "--pathspec-file-nul")
	} else {
		// Без -f Git защищает индекс, если новая версия на диске уже другая.
		_, err = runGit(ctx, repo, input, "", "rm", "--cached", "--quiet", "--pathspec-from-file=-", "--pathspec-file-nul")
	}
	if err != nil {
		return 0, err
	}
	return len(selected), nil
}
