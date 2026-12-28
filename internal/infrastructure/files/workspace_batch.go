package files

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"stroka/internal/domain"
)

// Batch выполняет действия в порядке выделения. При ошибке после первого
// изменения отдаём и число завершённых операций, и актуальное дерево. Иначе
// клиент потерял бы перемещённые вкладки или повторно удалил бы файлы.
func (w *Workspace) Batch(root, action string, paths []string, parent string) (domain.WorkspaceBatchResult, error) {
	var result domain.WorkspaceBatchResult
	if len(paths) == 0 {
		return result, errors.New("выберите файл пространства")
	}
	plain := w.isPlain(root)
	switch action {
	case "import", "move", "copy":
		if _, err := w.DirectoryPath(root, parent); err != nil {
			return result, err
		}
	case "trash", "purge", "delete":
		if parent != "" || action == "delete" && !plain || action == "purge" && plain {
			return result, errors.New("недопустимое назначение")
		}
	default:
		return result, errors.New("неизвестная операция пространства")
	}
	dir, err := openWorkspaceRoot(root)
	if err != nil {
		return result, err
	}
	defer dir.Close()

	// При внешнем копировании коллизия оставляет исходники на месте.
	// Клиент может предложить переименовать именно первый непринятый файл.
	var files []batchFile
	if action != "import" {
		files, err = prepareFiles(dir, action, paths, parent, plain)
		if err != nil {
			return result, err
		}
	}
	for i, path := range paths {
		if action == "import" {
			err = w.importFile(dir, path, parent, filepath.Base(path), false)
		} else {
			err = files[i].apply(dir, action, plain)
		}
		if err != nil {
			if result.Done == 0 {
				return result, err
			}
			result.Error = err.Error()
			break
		}
		result.Done++
	}
	if plain && parent != "" {
		w.expandParents(parent)
	}
	result.State, err = w.afterChange(root)
	return result, err
}

type batchFile struct {
	source string
	target string
	meta   string
	info   os.FileInfo
}

// Проверяем весь список до первого изменения. Конфликт возможен и между
// двумя файлами из разных папок, когда назначение пока пустое.
func prepareFiles(dir *os.Root, action string, paths []string, parent string, plain bool) ([]batchFile, error) {
	files := make([]batchFile, len(paths))
	sources := make(map[string]bool, len(paths))
	targets := make(map[string]bool)
	for i, path := range paths {
		trashed := !plain && strings.HasPrefix(path, "Корзина/")
		if trashed && action != "move" && action != "purge" || !trashed && action == "purge" {
			return nil, errors.New("недопустимый путь в пространстве")
		}
		// Внутренняя корзина допускает перенос и очистку, но её метаданные
		// и файлы настроек недоступны даже по явному пути.
		if trashed {
			for part := range strings.SplitSeq(path, "/") {
				if workspaceInternal(part) {
					return nil, errors.New("служебный путь защищён")
				}
			}
		}
		src, err := entryPath(dir.Name(), path, plain || trashed)
		if err != nil {
			return nil, err
		}
		if sources[src] || !plain && path == "Общее" {
			return nil, errors.New("недопустимый путь в пространстве")
		}
		sources[src] = true
		info, err := dir.Lstat(src)
		if err != nil {
			return nil, err
		}
		if !info.Mode().IsRegular() {
			return nil, errors.New("нужен обычный файл")
		}
		file := &files[i]
		file.source, file.info = src, info
		if trashed && strings.Count(path, "/") == 1 {
			file.meta = filepath.Join("Корзина", ".stroka-trash-"+filepath.Base(src))
		}
		if action != "move" && action != "copy" {
			continue
		}
		name := filepath.Base(src)
		if file.meta != "" {
			name = moveName(dir.Name(), path)
		}
		target := filepath.Join(parent, name)
		if protectedEntryTarget(target, plain) {
			return nil, errors.New("служебный каталог защищён")
		}
		file.target = target
		if target == src {
			continue
		}
		_, err = dir.Lstat(target)
		if targets[target] || err == nil {
			return nil, errors.New("CONFLICT: имя уже занято")
		}
		if !errors.Is(err, os.ErrNotExist) {
			return nil, err
		}
		targets[target] = true
	}
	return files, nil
}

func (f batchFile) apply(dir *os.Root, action string, plain bool) error {
	// За время обработки предыдущих файлов источник могли заменить.
	// Каталоги не обходятся и никогда не удаляются рекурсивно.
	current, err := dir.Lstat(f.source)
	if err != nil {
		return err
	}
	if !current.Mode().IsRegular() || !os.SameFile(current, f.info) {
		return errors.New("исходный объект изменился")
	}
	switch action {
	case "move":
		if f.source != f.target {
			err = renameEntry(dir, f.source, dir, f.target)
		}
	case "copy":
		_, err = copyEntry(dir, f.source, f.target, current)
	case "trash":
		if !plain {
			return trashManaged(dir.Name(), filepath.ToSlash(f.source), filepath.Join(dir.Name(), f.source))
		}
		if err = trashEntry(dir, f.source); err != nil {
			return fmt.Errorf("TRASH_UNAVAILABLE: %w", err)
		}
	case "delete", "purge":
		err = dir.Remove(f.source)
	}
	if errors.Is(err, os.ErrExist) {
		return errors.New("CONFLICT: имя уже занято")
	}
	if err == nil && f.meta != "" {
		_ = dir.Remove(f.meta)
	}
	return err
}
