package gitcli

import (
	"bufio"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
)

// В корневом .gitignore начальный слеш привязывает правило к точному пути.
// Имена с переводом строки нельзя представить одной строкой правила.
func appendIgnore(root, rel string) error {
	if strings.ContainsAny(rel, "\r\n") {
		return errors.New("имя с переводом строки нельзя добавить в .gitignore")
	}
	escape := strings.NewReplacer("\\", "\\\\", "*", "\\*", "?", "\\?", "[", "\\[", "]", "\\]", " ", "\\ ")
	rule := "/" + escape.Replace(rel)
	name := filepath.Join(root, ".gitignore")
	flags := os.O_RDWR | os.O_APPEND
	before, err := os.Lstat(name)
	if os.IsNotExist(err) {
		flags |= os.O_CREATE | os.O_EXCL
	} else if err != nil {
		return err
	} else if !before.Mode().IsRegular() {
		return errors.New(".gitignore должен быть обычным файлом")
	}
	f, err := os.OpenFile(name, flags, 0600)
	if err != nil {
		return err
	}
	defer f.Close()
	if before != nil {
		actual, err := f.Stat()
		if err != nil || !os.SameFile(before, actual) {
			return errors.New(".gitignore изменился, повторите действие")
		}
	}
	// Сохраняем исходные байты, стиль перевода строк и последний комментарий
	// без перевода строки. Одно правило дописываем одним вызовом WriteString.
	reader := bufio.NewReader(f)
	eol, prefix := "\n", ""
	for {
		line, err := reader.ReadString('\n')
		if err != nil && err != io.EOF {
			return err
		}
		if strings.TrimSuffix(strings.TrimSuffix(line, "\n"), "\r") == rule {
			return nil
		}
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
	if _, err := f.WriteString(prefix + rule + eol); err != nil {
		return err
	}
	return f.Sync()
}
