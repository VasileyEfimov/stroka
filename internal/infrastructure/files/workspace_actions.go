package files

import (
	"crypto/rand"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"

	"stroka/internal/domain"
)

// Пустой путь обозначает корень только при выборе родителя. Отвергаем
// ненормализованные пути до Join, пока видны попытки подменить назначение.
func entryPath(root, rel string, plain bool) (string, error) {
	if rel == "" {
		return ".", nil
	}
	if rel == "." || !fs.ValidPath(rel) || strings.ContainsAny(rel, "\\\x00") || !filepath.IsLocal(rel) {
		return "", errors.New("недопустимый путь в пространстве")
	}
	if !plain {
		if reservedWorkspacePath(rel) {
			return "", errors.New("служебный путь защищён")
		}
		for part := range strings.SplitSeq(rel, "/") {
			if workspaceInternal(part) {
				return "", errors.New("служебный путь защищён")
			}
		}
	}
	if _, err := workspacePath(root, rel); err != nil {
		return "", err
	}
	return filepath.FromSlash(rel), nil
}

// Родитель .stroka доступен для профилей. Проверяем путь вместе с именем
// нового объекта, даже когда индексатор ещё не создавал свой каталог.
func protectedEntryTarget(target string, plain bool) bool {
	return domain.CodeIndexPath(filepath.ToSlash(target)) || !plain && (target == "Корзина" || target == "Общее")
}

// Сверяем каталог с открытым дескриптором и далее работаем относительно
// него. Подмена родителя внешней ссылкой не должна перенаправить операции.
func openWorkspaceRoot(root string) (*os.Root, error) {
	if _, err := workspacePath(root, ""); err != nil {
		return nil, err
	}
	expected, err := os.Lstat(root)
	if err != nil {
		return nil, err
	}
	dir, err := os.OpenRoot(root)
	if err != nil {
		return nil, err
	}
	actual, err := dir.Stat(".")
	if err != nil || !os.SameFile(actual, expected) {
		dir.Close()
		return nil, errors.New("корень пространства изменился")
	}
	return dir, nil
}

func (w *Workspace) changeEntry(root, action, rel, name string) (domain.Workspace, error) {
	var empty domain.Workspace
	plain := w.isPlain(root)
	dir, err := openWorkspaceRoot(root)
	if err != nil {
		return empty, err
	}
	defer dir.Close()
	src, err := entryPath(root, rel, plain)
	if err != nil {
		return empty, err
	}
	info, err := dir.Lstat(src)
	if err != nil {
		return empty, err
	}
	if !info.IsDir() && !info.Mode().IsRegular() {
		return empty, errors.New("нужен обычный файл или каталог без ссылки")
	}
	validate := validPlainName
	if !plain {
		validate = validWorkspaceName
	}
	var target string
	switch action {
	case "file", "directory", "md", "puml", "stroka":
		if !info.IsDir() {
			return empty, errors.New("для создания нужен каталог")
		}
		if err = validate(name); err != nil {
			return empty, err
		}
		if action != "directory" && action != "file" && !strings.HasSuffix(strings.ToLower(name), "."+action) {
			name += "." + action
		}
		target = filepath.Join(src, name)
		if protectedEntryTarget(target, plain) {
			return empty, errors.New("служебный каталог защищён")
		}
		if action == "directory" {
			err = dir.Mkdir(target, 0700)
		} else {
			var file *os.File
			file, err = dir.OpenFile(target, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
			if err == nil {
				err = file.Close()
			}
		}
	case "copy", "move", "rename":
		if src == "." || (!plain && rel == "Общее") {
			return empty, errors.New("защищённый каталог")
		}
		if action == "rename" {
			if err = validate(name); err != nil {
				return empty, err
			}
			target = filepath.Join(filepath.Dir(src), name)
		} else {
			parent, e := entryPath(root, name, plain)
			if e != nil {
				return empty, e
			}
			parentInfo, e := dir.Lstat(parent)
			if e != nil || !parentInfo.IsDir() {
				return empty, errors.New("каталог назначения не найден")
			}
			target = filepath.Join(parent, filepath.Base(src))
		}
		if strings.HasPrefix(target, src+string(filepath.Separator)) {
			return empty, errors.New("нельзя помещать каталог внутрь себя")
		}
		if protectedEntryTarget(target, plain) {
			return empty, errors.New("служебный каталог защищён")
		}
		if action == "copy" {
			target, err = copyEntry(dir, src, target, info)
		} else if target == src {
			return empty, errors.New("путь не изменился")
		} else {
			err = renameEntry(dir, src, dir, target)
		}
	case "trash", "delete":
		if src == "." {
			return empty, errors.New("нельзя удалить корень пространства")
		}
		if action == "trash" {
			if e := trashEntry(dir, src); e != nil {
				return empty, fmt.Errorf("TRASH_UNAVAILABLE: %w", e)
			}
		} else if info.IsDir() {
			// Отдельная команда только после подтверждения окончательного удаления.
			err = dir.RemoveAll(src)
		} else {
			err = dir.Remove(src)
		}
	default:
		return empty, errors.New("неизвестная операция пространства")
	}
	if errors.Is(err, os.ErrExist) {
		return empty, errors.New("CONFLICT: имя уже занято")
	}
	if err != nil {
		return empty, err
	}
	if plain {
		if action == "move" || action == "rename" || target == "" {
			w.relocateExpanded(rel, filepath.ToSlash(target))
		}
		if target != "" {
			w.expandParents(filepath.ToSlash(filepath.Dir(target)))
		}
	}
	return w.afterChange(root)
}

// Сначала полностью собираем копию во временной папке на том же разделе.
// До успешного переименования ни файл, ни часть дерева не видны под целевым именем.
func copyEntry(root *os.Root, src, target string, info os.FileInfo) (string, error) {
	if src != target {
		if _, err := root.Lstat(target); !errors.Is(err, os.ErrNotExist) {
			if err == nil {
				err = os.ErrExist
			}
			return "", err
		}
	}
	parent, err := root.OpenRoot(filepath.Dir(target))
	if err != nil {
		return "", err
	}
	defer parent.Close()
	destination, err := parent.Stat(".")
	if err != nil {
		return "", err
	}
	stage := ".stroka-copy-" + rand.Text()
	if err := parent.Mkdir(stage, 0700); err != nil {
		return "", err
	}
	defer parent.RemoveAll(stage)
	tmp := filepath.Join(stage, "entry")
	count := 0
	var copyNode func(string, string, int) error
	copyNode = func(from, to string, depth int) error {
		count++
		if depth > 128 || count > 100000 {
			return errors.New("дерево копии превышает 128 уровней или 100000 объектов")
		}
		before, err := root.Lstat(from)
		if err != nil {
			return err
		}
		// В том числе на файловых системах, где разные написания пути
		// могут указывать на один каталог.
		if os.SameFile(before, destination) {
			return errors.New("нельзя поместить копию внутрь исходного каталога")
		}
		if !before.IsDir() && !before.Mode().IsRegular() {
			return fmt.Errorf("нельзя скопировать ссылку или специальный файл %q", from)
		}
		in, err := root.OpenFile(from, os.O_RDONLY|copyOpenFlags, 0)
		if err != nil {
			return err
		}
		defer in.Close()
		if opened, err := in.Stat(); err != nil || !os.SameFile(opened, before) {
			return errors.New("исходный объект изменился")
		}
		if before.IsDir() {
			if err := parent.Mkdir(to, 0700); err != nil {
				return err
			}
			for {
				names, err := in.Readdirnames(128)
				if err == io.EOF {
					break
				}
				if err != nil {
					return err
				}
				for _, name := range names {
					child := filepath.Join(from, name)
					if domain.CodeIndexPath(filepath.ToSlash(child)) {
						continue
					}
					if err := copyNode(child, filepath.Join(to, name), depth+1); err != nil {
						return err
					}
				}
			}
		} else if err := copyEntryFile(in, parent, to, before); err != nil {
			return err
		}
		after, err := root.Lstat(from)
		if err != nil || !os.SameFile(before, after) || before.Size() != after.Size() || !before.ModTime().Equal(after.ModTime()) {
			return fmt.Errorf("исходный объект %q изменился во время копирования", from)
		}
		return nil
	}
	if err := copyNode(src, tmp, 0); err != nil {
		return "", err
	}
	if src != target {
		return target, renameEntry(parent, tmp, parent, filepath.Base(target))
	}
	base := filepath.Base(src)
	ext := filepath.Ext(base)
	if info.IsDir() || base == ext {
		ext = ""
	}
	for i := 1; i <= 100000; i++ {
		suffix := " — копия"
		if i > 1 {
			suffix += fmt.Sprintf(" (%d)", i)
		}
		name := strings.TrimSuffix(base, ext) + suffix + ext
		if err := renameEntry(parent, tmp, parent, name); !errors.Is(err, os.ErrExist) {
			return filepath.Join(filepath.Dir(src), name), err
		}
	}
	return "", errors.New("не удалось подобрать имя копии")
}

func copyEntryFile(in *os.File, dst *os.Root, to string, info os.FileInfo) error {
	out, err := dst.OpenFile(to, os.O_WRONLY|os.O_CREATE|os.O_EXCL, info.Mode().Perm())
	if err != nil {
		return err
	}
	// Рост исходника не должен превращать копирование в бесконечную запись.
	n, err := io.Copy(out, io.LimitReader(in, info.Size()+1))
	if err == nil && n != info.Size() {
		err = errors.New("размер файла изменился во время копирования")
	}
	if err == nil {
		err = out.Sync()
	}
	closeErr := out.Close()
	if err != nil {
		return err
	}
	return closeErr
}
