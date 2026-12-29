package gitcli

import (
	"bufio"
	"context"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
)

// --no-index проверяет действие правил и для отслеживаемых файлов.
// Префикс ./ сохраняет буквальные имена с двоеточием в начале.
func ignoredFiles(ctx context.Context, root string, names []string) (map[string]bool, error) {
	input := "./" + strings.Join(names, "\x00./") + "\x00"
	raw, err := runGit(ctx, root, input, "", "check-ignore", "--no-index", "-z", "--stdin")
	if err != nil && !exitCode(err, 1) {
		return nil, err
	}
	ignored := make(map[string]bool)
	for name := range strings.SplitSeq(raw, "\x00") {
		if name != "" {
			ignored[strings.TrimPrefix(name, "./")] = true
		}
	}
	return ignored, nil
}

// В корневом .gitignore начальный слеш привязывает правило к точному пути.
// Все имена проверяем до открытия файла, чтобы не записать часть выделения.
func appendIgnoreFiles(ctx context.Context, root string, rels []string) (int, error) {
	ignored, err := ignoredFiles(ctx, root, rels)
	if err != nil {
		return 0, err
	}
	escape := strings.NewReplacer("\\", "\\\\", "*", "\\*", "?", "\\?", "[", "\\[", "]", "\\]", " ", "\\ ")
	var rules []string
	pending := make(map[string]bool, len(rels))
	for _, rel := range rels {
		if ignored[rel] {
			continue
		}
		if strings.ContainsAny(rel, "\r\n") {
			return 0, errors.New("имя с переводом строки нельзя добавить в .gitignore")
		}
		rule := "/" + escape.Replace(rel)
		if !pending[rule] {
			pending[rule] = true
			rules = append(rules, rule)
		}
	}
	if len(rules) == 0 {
		return 0, nil
	}
	name := filepath.Join(root, ".gitignore")
	flags := os.O_RDWR | os.O_APPEND
	before, err := os.Lstat(name)
	if os.IsNotExist(err) {
		flags |= os.O_CREATE | os.O_EXCL
	} else if err != nil {
		return 0, err
	} else if !before.Mode().IsRegular() {
		return 0, errors.New(".gitignore должен быть обычным файлом")
	}
	f, err := os.OpenFile(name, flags, 0600)
	if err != nil {
		return 0, err
	}
	defer f.Close()
	if before != nil {
		actual, err := f.Stat()
		if err != nil || !os.SameFile(before, actual) {
			return 0, errors.New(".gitignore изменился, повторите действие")
		}
	}
	// Сохраняем исходные байты, стиль перевода строк и последний комментарий
	// без перевода строки. Все новые правила дописываем одним вызовом WriteString.
	reader := bufio.NewReader(f)
	eol, prefix := "\n", ""
	for {
		line, err := reader.ReadString('\n')
		if err != nil && err != io.EOF {
			return 0, err
		}
		// Не дублируем точное правило, даже если ниже есть исключение с !.
		delete(pending, strings.TrimSuffix(strings.TrimSuffix(line, "\n"), "\r"))
		if strings.HasSuffix(line, "\r\n") {
			eol = "\r\n"
		}
		if err == io.EOF {
			if line != "" {
				prefix = eol
			}
			break
		}
	}
	if len(pending) == 0 {
		return 0, nil
	}
	var data strings.Builder
	data.WriteString(prefix)
	for _, rule := range rules {
		if pending[rule] {
			data.WriteString(rule)
			data.WriteString(eol)
		}
	}
	if _, err := f.WriteString(data.String()); err != nil {
		return 0, err
	}
	return len(pending), f.Sync()
}
