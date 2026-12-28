package files

import (
	"bufio"
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"unicode/utf8"

	"stroka/internal/domain"
)

var errBinary = errors.New("файл не является текстом UTF-8")

// В отличие от дерева, поиск проходит и по свёрнутым веткам. Метаданные
// Git не должны попасть под массовую замену даже в подключённой папке.
func searchExcluded(rel, name string, plain bool) bool {
	return name == ".git" || domain.CodeIndexPath(rel) || clientConfigPath(rel) || (!plain && (rel == "Корзина" || workspaceInternal(name)))
}

// В профилях подключений могут быть открытые пароли. Не показываем их
// в результатах поиска и не изменяем при массовой замене.
func clientConfigPath(rel string) bool {
	for _, dir := range []string{".stroka/.db", ".stroka/.kafka", ".stroka/.k8s"} {
		if rel == dir || strings.HasPrefix(rel, dir+"/") {
			return true
		}
	}
	return false
}

func (w *Workspace) Search(ctx context.Context, space domain.WorkspaceEntry, phrase string, tabs map[string]int, found func(domain.WorkspaceMatch)) (domain.WorkspaceSearchResult, error) {
	result := domain.WorkspaceSearchResult{Files: []domain.WorkspaceMatch{}}
	dir, err := openWorkspaceRoot(space.Root)
	if err != nil {
		return result, err
	}
	defer dir.Close()
	needle := []byte(phrase)
	buf := searchBuffer(needle)
	err = fs.WalkDir(dir.FS(), ".", func(rel string, entry fs.DirEntry, walkErr error) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		if walkErr != nil {
			if rel == "." {
				return walkErr
			}
			result.Skipped++
			return nil
		}
		name := entry.Name()
		if searchExcluded(rel, name, space.Plain) || !utf8.ValidString(name) || strings.Contains(name, "\\") {
			if entry.IsDir() {
				return fs.SkipDir
			}
			return nil
		}
		if !entry.Type().IsRegular() {
			return nil
		}
		local := filepath.FromSlash(rel)
		// Из WebView приходят лишь счётчики открытых вкладок. Их ключи никогда
		// не используются как пути при обращении к диску.
		count, open := tabs[filepath.Join(space.Root, local)]
		match := domain.WorkspaceMatch{Path: rel, Count: count}
		if !open {
			f, err := openRegularFile(dir, local, os.O_RDONLY)
			if err != nil {
				result.Skipped++
				return nil
			}
			sum := sha256.New()
			match, err = scanText(ctx, io.TeeReader(f, sum), buf, needle, nil, nil)
			f.Close()
			if err != nil {
				if !errors.Is(err, errBinary) {
					result.Skipped++
				}
				return ctx.Err()
			}
			if match.Count > 0 {
				match.Path = rel
				match.Digest = hex.EncodeToString(sum.Sum(nil))
			}
		}
		if match.Count > 0 {
			result.Files = append(result.Files, match)
			if found != nil {
				found(match)
			}
		}
		return nil
	})
	return result, err
}

func openRegularFile(dir *os.Root, name string, flags int) (*os.File, error) {
	info, err := dir.Lstat(name)
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() {
		return nil, errors.New("выберите обычный файл")
	}
	f, err := dir.OpenFile(name, flags|copyOpenFlags, 0)
	if err != nil {
		return nil, err
	}
	if actual, err := f.Stat(); err != nil || !os.SameFile(info, actual) {
		f.Close()
		return nil, errors.New("файл изменился при открытии")
	}
	return f, nil
}

func searchBuffer(needle []byte) []byte { return make([]byte, max(64<<10, 2*len(needle)+utf8.UTFMax)) }

// Один проход для подсчёта и для замены. В конце блока сохраняем возможное
// начало фразы и неполный символ UTF-8. Совпадения не пересекаются. Даже
// после первого совпадения проверяем, что весь файл текстовый.
func scanText(ctx context.Context, r io.Reader, buf, needle, replacement []byte, out *bufio.Writer) (domain.WorkspaceMatch, error) {
	match := domain.WorkspaceMatch{Line: 1}
	if len(needle) == 0 {
		return domain.WorkspaceMatch{}, errors.New("укажите фразу для поиска")
	}
	carry := 0
	for {
		if err := ctx.Err(); err != nil {
			return domain.WorkspaceMatch{}, err
		}
		n, err := io.ReadFull(r, buf[carry:])
		if err != nil && err != io.EOF && err != io.ErrUnexpectedEOF {
			return domain.WorkspaceMatch{}, err
		}
		data := buf[:carry+n]
		end := len(data)
		if err == nil {
			end -= max(len(needle)-1, utf8.UTFMax-1)
			for end > 0 && !utf8.RuneStart(data[end]) {
				end--
			}
			if end == 0 {
				return domain.WorkspaceMatch{}, errBinary
			}
		}
		if bytes.IndexByte(data, 0) >= 0 {
			return domain.WorkspaceMatch{}, errBinary
		}
		pos := 0
		for pos < end {
			next := bytes.Index(data[pos:], needle)
			if next < 0 || pos+next >= end {
				break
			}
			if out != nil {
				if _, e := out.Write(data[pos : pos+next]); e != nil {
					return domain.WorkspaceMatch{}, e
				}
				if _, e := out.Write(replacement); e != nil {
					return domain.WorkspaceMatch{}, e
				}
			}
			if match.Count == 0 {
				match.Offset += int64(pos + next)
				match.Line += bytes.Count(data[:pos+next], []byte{'\n'})
			}
			match.Count++
			pos += next + len(needle)
		}
		end = max(end, pos)
		if !utf8.Valid(data[:end]) {
			return domain.WorkspaceMatch{}, errBinary
		}
		if out != nil {
			if _, e := out.Write(data[pos:end]); e != nil {
				return domain.WorkspaceMatch{}, e
			}
		}
		if err != nil {
			return match, nil
		}
		if match.Count == 0 {
			match.Offset += int64(end)
			match.Line += bytes.Count(data[:end], []byte{'\n'})
		}
		carry = copy(buf, data[end:])
	}
}

// При раскрытии результата читаем только окружение первого совпадения.
// Смещение в байтах из поиска не требует перехода от начала большого файла.
func (w *Workspace) SearchContext(root, rel, phrase string, offset int64) (string, error) {
	local, err := entryPath(root, rel, w.isPlain(root))
	if err != nil {
		return "", err
	}
	for part := range strings.SplitSeq(rel, "/") {
		if part == ".git" || clientConfigPath(rel) {
			return "", errors.New("служебный путь защищён")
		}
	}
	dir, err := openWorkspaceRoot(root)
	if err != nil {
		return "", err
	}
	defer dir.Close()
	file, err := openRegularFile(dir, local, os.O_RDONLY)
	if err != nil {
		return "", err
	}
	defer file.Close()
	const side = 8192
	prefix := int(min(offset, side))
	data := make([]byte, prefix+len(phrase)+side)
	n, err := file.ReadAt(data, offset-int64(prefix))
	if err != nil && err != io.EOF {
		return "", err
	}
	data = data[:n]
	if n < prefix+len(phrase) || string(data[prefix:prefix+len(phrase)]) != phrase {
		return "", errors.New("файл изменился, повторите поиск")
	}
	// Границы окна могут разрезать многобайтный символ.
	for len(data) > 0 && !utf8.RuneStart(data[0]) {
		data = data[1:]
	}
	if _, size := utf8.DecodeLastRune(data); size == 1 && len(data) > 0 && data[len(data)-1] >= utf8.RuneSelf {
		start := len(data) - 1
		for start > 0 && !utf8.RuneStart(data[start]) {
			start--
		}
		if !utf8.FullRune(data[start:]) {
			data = data[:start]
		}
	}
	if !utf8.Valid(data) || bytes.IndexByte(data, 0) >= 0 {
		return "", errBinary
	}
	return string(data), nil
}

// Запись только выбранного закрытого файла. Сравнение снимка с источником
// защищает правки, сделанные между показом списка и подтверждением.
func (w *Workspace) Replace(root string, match domain.WorkspaceMatch, phrase, replacement string) error {
	plain := w.isPlain(root)
	local, err := entryPath(root, match.Path, plain)
	if err != nil {
		return err
	}
	for part := range strings.SplitSeq(match.Path, "/") {
		if searchExcluded(match.Path, part, plain) {
			return errors.New("служебный путь защищён")
		}
	}
	switch strings.ToLower(filepath.Ext(local)) {
	case ".stroka", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".ico":
		return errors.New("замена доступна только в текстовых документах")
	}
	base, err := openWorkspaceRoot(root)
	if err != nil {
		return err
	}
	defer base.Close()
	dir, err := base.OpenRoot(filepath.Dir(local))
	if err != nil {
		return err
	}
	defer dir.Close()
	name := filepath.Base(local)
	f, err := openRegularFile(dir, name, os.O_RDWR)
	if err != nil {
		return err
	}
	defer f.Close()
	original, err := f.Stat()
	if err != nil {
		return err
	}
	if original.Mode().Perm()&0222 == 0 {
		return errors.New("файл доступен только для чтения")
	}
	tmp := ".stroka-" + rand.Text()
	dest, err := dir.OpenFile(tmp, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	defer dir.Remove(tmp)
	defer dest.Close()
	hash := sha256.New()
	writer := bufio.NewWriter(dest)
	needle := []byte(phrase)
	actual, err := scanText(context.Background(), io.TeeReader(f, hash), searchBuffer(needle), needle, []byte(replacement), writer)
	if err != nil {
		return err
	}
	if actual.Count != match.Count || hex.EncodeToString(hash.Sum(nil)) != match.Digest {
		return errors.New("файл изменился после поиска")
	}
	if err = writer.Flush(); err != nil {
		return err
	}
	if err = dest.Chmod(original.Mode().Perm()); err != nil {
		return err
	}
	if err = dest.Sync(); err != nil {
		return err
	}
	if err = dest.Close(); err != nil {
		return err
	}
	current, err := dir.Lstat(name)
	if err != nil || !os.SameFile(original, current) || current.Size() != original.Size() || !current.ModTime().Equal(original.ModTime()) || current.Mode() != original.Mode() {
		return errors.New("файл изменился во время замены")
	}
	return dir.Rename(tmp, name)
}
