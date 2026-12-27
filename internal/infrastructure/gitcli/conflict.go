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
	"unicode/utf8"

	"stroka/internal/domain"
	"stroka/internal/infrastructure/files"
)

const conflictLimit = 4 << 20

var staleConflict = errors.New("конфликт или файл на диске изменился, откройте его заново")

func checkConflictText(text string) error {
	if len(text) > conflictLimit {
		return errors.New("редактор конфликтов поддерживает версии размером до 4 МиБ")
	}
	if !utf8.ValidString(text) || strings.ContainsRune(text, 0) {
		return errors.New("редактор конфликтов поддерживает только текст UTF-8")
	}
	return nil
}

// Стадии 1, 2 и 3 — общий предок, текущая и входящая версии. Нельзя
// получать их из маркеров в рабочей копии: там уже могут быть правки.
func fileConflict(ctx context.Context, q domain.GitRequest) (string, error) {
	if len(q.Paths) != 1 {
		return "", errors.New("выберите один конфликтующий файл")
	}
	rel := q.Paths[0]
	if !filepath.IsLocal(rel) || path.Clean(rel) != rel || rel == "." || filepath.ToSlash(rel) != rel || !utf8.ValidString(rel) {
		return "", errors.New("недопустимый путь конфликта")
	}
	read := func(args ...string) (string, error) { return runGit(ctx, q.Root, "", "", args...) }
	raw, err := read("ls-files", "-u", "-z", "--", rel)
	if err != nil {
		return "", err
	}
	if raw == "" {
		return "", staleConflict
	}
	var ids [3]string
	for record := range strings.SplitSeq(strings.TrimSuffix(raw, "\x00"), "\x00") {
		header, name, ok := strings.Cut(record, "\t")
		fields := strings.Fields(header)
		if !ok || name != rel || len(fields) != 3 || len(fields[2]) != 1 || fields[2] < "1" || fields[2] > "3" {
			return "", staleConflict
		}
		if fields[0] != "100644" && fields[0] != "100755" {
			return "", errors.New("ссылки и подмодули нужно разрешить в Git вручную")
		}
		ids[fields[2][0]-'1'] = fields[1]
	}
	filename := filepath.Join(q.Root, filepath.FromSlash(rel))
	actual, err := filepath.EvalSymlinks(filename)
	if err != nil || actual != filename {
		return "", errors.New("рабочий файл отсутствует или путь содержит ссылку")
	}
	stat, err := os.Lstat(filename)
	if err != nil || !stat.Mode().IsRegular() || stat.Size() > conflictLimit {
		return "", errors.New("нужен обычный рабочий файл до 4 МиБ")
	}
	disk, err := os.ReadFile(filename)
	if err != nil {
		return "", err
	}
	if err = checkConflictText(string(disk)); err != nil {
		return "", err
	}
	var snapshot domain.GitConflict
	for i, dst := range []**string{&snapshot.Base, &snapshot.Left, &snapshot.Right} {
		if ids[i] == "" {
			continue
		}
		text, err := read("cat-file", "blob", ids[i])
		if err != nil {
			return "", err
		}
		if err = checkConflictText(text); err != nil {
			return "", err
		}
		*dst = &text
	}
	for _, ref := range []string{"MERGE_HEAD", "REBASE_HEAD", "CHERRY_PICK_HEAD"} {
		hash, err := read("rev-parse", "--verify", "--quiet", ref)
		if exitCode(err, 1) {
			continue
		}
		if err != nil {
			return "", err
		}
		snapshot.Incoming = strings.TrimSpace(hash)
		break
	}
	// Даже при прежнем HEAD другая программа могла разрешить конфликт,
	// поменять индекс или только отредактировать рабочий файл.
	snapshot.Disk = string(disk)
	sum := sha256.New()
	fmt.Fprintf(sum, "%s\x00%s\x00%s\x00%d\x00", q.Head, snapshot.Incoming, raw, stat.Mode())
	sum.Write(disk)
	snapshot.Token = fmt.Sprintf("%x", sum.Sum(nil))
	if q.Action == "conflict" {
		data, err := json.Marshal(snapshot)
		return string(data), err
	}
	if !q.Confirm || q.Token != snapshot.Token {
		return "", staleConflict
	}
	if q.Remove {
		if q.Result != nil || snapshot.Left != nil && snapshot.Right != nil {
			return "", errors.New("удаление файла не является стороной конфликта")
		}
		return git(ctx, q.Root, "rm", "--", rel)
	}
	if q.Result == nil {
		return "", errors.New("отсутствует результат разрешения конфликта")
	}
	text := *q.Result
	if err = checkConflictText(text); err != nil {
		return "", err
	}
	if ctx.Err() != nil {
		return "", ctx.Err()
	}
	if text != snapshot.Disk {
		if err = (files.Local{}).Write(filename, []byte(text)); err != nil {
			return "", err
		}
	}
	// При ошибке индекса оставляем сохранённый результат на диске.
	if _, err = git(ctx, q.Root, "add", "--", rel); err != nil {
		return "", fmt.Errorf("результат сохранён на диске, но не добавлен в индекс: %w", err)
	}
	return "", nil
}
