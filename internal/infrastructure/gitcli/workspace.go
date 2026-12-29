package gitcli

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"

	"stroka/internal/domain"
)

// Проверяем один каталог по запросу меню, без обхода дерева и чтения
// статусов файлов. Git сам учитывает родительский репозиторий и worktree.
func directoryAction(ctx context.Context, dir string) (string, error) {
	if !filepath.IsAbs(dir) {
		return "", errors.New("нужен абсолютный путь каталога")
	}
	actual, err := filepath.EvalSymlinks(dir)
	if err != nil {
		return "", err
	}
	if actual != filepath.Clean(dir) {
		return "", errors.New("путь изменился или содержит ссылку")
	}
	inside, err := runGit(ctx, dir, "", "", "rev-parse", "--is-inside-work-tree")
	if err == nil {
		if strings.TrimSpace(inside) == "true" {
			return "add", nil
		}
		// Внутри служебного каталога или bare-репозитория нет рабочего дерева.
		return "", nil
	}
	if !exitCode(err, 128) {
		return "", err
	}
	// Код 128 возможен и при ошибке доступа или повреждении .git.
	// Исключаем повторную инициализацию. Пустая .git у родителя сама
	// по себе не означает репозиторий, как и при проверке открытого файла.
	for path := dir; ; path = filepath.Dir(path) {
		marker := filepath.Join(path, ".git")
		entry, statErr := os.Lstat(marker)
		if statErr == nil {
			if path == dir || !entry.IsDir() {
				return "", err
			}
			if _, e := os.Lstat(filepath.Join(marker, "HEAD")); !os.IsNotExist(e) {
				return "", err
			}
		} else if !os.IsNotExist(statErr) {
			return "", statErr
		}
		if filepath.Dir(path) == path {
			return "init", nil
		}
	}
}

// Проверку повторяем перед записью. Корень берём из Git, путь из
// проверенного узла пространства. Меню не задаёт путь для записи.
func workspaceTarget(ctx context.Context, path string, directory bool) (domain.GitWorkspaceMenu, string, error) {
	var menu domain.GitWorkspaceMenu
	dir := path
	if !directory {
		dir = filepath.Dir(path)
	}
	action, err := directoryAction(ctx, dir)
	if err != nil || action != "add" {
		menu.Init = directory && action == "init"
		return menu, "", err
	}
	root, err := git(ctx, dir, "rev-parse", "--show-toplevel")
	if err != nil {
		return menu, "", err
	}
	root = filepath.Clean(root)
	rel, err := filepath.Rel(root, path)
	if err != nil || !filepath.IsLocal(rel) {
		return menu, "", errors.New("путь вне репозитория Git")
	}
	menu.Root = root
	return menu, filepath.ToSlash(rel), nil
}

// Сравнение индекса с HEAD работает и до первого коммита. Git отдаёт
// только новые пути в выбранной ветке дерева, без чтения содержимого файлов.
func stagedNew(ctx context.Context, root, rel string) (string, error) {
	return runGit(ctx, root, "", "", "diff", "--cached", "--no-ext-diff", "--no-textconv", "--no-renames", "--diff-filter=A", "--name-only", "-z", "--", rel)
}

// Цвет в дереве может ещё не обновиться после внешнего git add.
// Проверяем только выбранный файл с учётом всех правил игнорирования.
func untrackedFile(ctx context.Context, root, rel string) (bool, error) {
	paths, err := runGit(ctx, root, "", "", "ls-files", "--others", "--exclude-standard", "-z", "--", rel)
	return paths == rel+"\x00", err
}

func (Local) WorkspaceMenu(ctx context.Context, path string, directory bool) (domain.GitWorkspaceMenu, error) {
	menu, rel, err := workspaceTarget(ctx, path, directory)
	if err != nil || menu.Root == "" {
		return menu, err
	}
	if !directory {
		menu.Untracked, err = untrackedFile(ctx, menu.Root, rel)
		if err != nil || menu.Untracked {
			return menu, err
		}
	}
	paths, err := stagedNew(ctx, menu.Root, rel)
	menu.Added = paths != ""
	return menu, err
}

func (Local) RunWorkspace(ctx context.Context, path string, directory bool, repo, action string) error {
	menu, rel, err := workspaceTarget(ctx, path, directory)
	if err != nil {
		return err
	}
	if menu.Root != repo {
		return errors.New("репозиторий изменился, откройте меню заново")
	}
	if menu.Init && action == "init" {
		_, err = runGit(ctx, path, "", "", "init", "--quiet")
		return err
	}
	if repo == "" {
		return errors.New("каталог не входит в рабочее дерево Git")
	}
	switch action {
	case "add":
		if !directory {
			untracked, e := untrackedFile(ctx, repo, rel)
			if e != nil {
				return e
			}
			if !untracked {
				return errors.New("файл уже отслеживается или игнорируется Git, откройте меню заново")
			}
		}
		_, err = runGit(ctx, repo, "", "", "add", "--", rel)
	case "unstageNew":
		paths, e := stagedNew(ctx, repo, rel)
		if e != nil {
			return e
		}
		if paths == "" {
			return errors.New("новых файлов в индексе уже нет")
		}
		// Только индекс. Без -f Git защищает версию, которой уже нет на диске.
		_, err = runGit(ctx, repo, paths, "", "rm", "--cached", "--quiet", "--pathspec-from-file=-", "--pathspec-file-nul")
	case "ignore":
		if directory {
			return errors.New("выберите файл для .gitignore")
		}
		_, err = appendIgnoreFiles(ctx, repo, []string{rel})
	default:
		return errors.New("недопустимая операция Git в пространстве")
	}
	return err
}
