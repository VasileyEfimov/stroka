package gitcli

import (
	"context"
	"path/filepath"
	"strings"
	"unicode/utf8"

	"stroka/internal/domain"
)

// LineBase читает исходный blob из HEAD, минуя индекс, внешние diff и фильтры.
// При частичном клоне запрещаем фоновую загрузку недостающих объектов.
func (Local) LineBase(ctx context.Context, file string) (*domain.GitLineBase, error) {
	if !filepath.IsAbs(file) {
		return nil, nil
	}
	root, err := repositoryRoot(ctx, filepath.Dir(file))
	if err != nil || root == "" {
		return nil, err
	}
	rel, err := filepath.Rel(root, file)
	if err != nil || !filepath.IsLocal(rel) {
		return nil, err
	}
	path := filepath.ToSlash(rel)
	read := func(args ...string) (string, error) { return runGit(ctx, root, "", "", args...) }
	head, err := read("rev-parse", "--verify", "--quiet", "HEAD")
	if err != nil && !exitCode(err, 1) {
		return nil, err
	}
	if err == nil {
		record, err := read("ls-tree", "-z", strings.TrimSpace(head), "--", path)
		if err != nil {
			return nil, err
		}
		if record != "" {
			header, name, ok := strings.Cut(record, "\t")
			fields := strings.Fields(header)
			if !ok || name != path+"\x00" || len(fields) != 3 || fields[1] != "blob" || fields[0] == "120000" {
				return nil, nil
			}
			// runGit сохраняет завершающий перевод строки, значимый для сравнения.
			text, err := read("cat-file", "blob", fields[2])
			if err != nil || !utf8.ValidString(text) || strings.ContainsRune(text, 0) {
				return nil, err
			}
			return &domain.GitLineBase{Text: text, InHead: true}, nil
		}
	}
	// Пустая база нужна только файлу в индексе без версии в HEAD.
	// Для неотслеживаемого файла сравнение строк не запускаем.
	files, err := read("ls-files", "-z", "--cached", "--", path)
	if err != nil || files == "" {
		return nil, err
	}
	return &domain.GitLineBase{}, nil
}
