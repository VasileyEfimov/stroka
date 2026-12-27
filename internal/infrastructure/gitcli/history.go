package gitcli

import (
	"context"
	"errors"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"unicode/utf8"

	"stroka/internal/domain"
)

const pageSize = 50

var invalidHistory = errors.New("не удалось разобрать историю файла Git")

// Фиксируем вершину именно той вкладки, которая запросила данные.
// Путь и хеш получаем из Git, от интерфейса принимаем только номер версии.
func (l Local) fileAtHead(ctx context.Context, file, head string) (string, string, error) {
	info, err := l.Inspect(ctx, file, false)
	if err != nil {
		return "", "", err
	}
	if info.Root == "" || head == "" || info.Head != head {
		return "", "", errors.New("репозиторий или HEAD изменился, обновите данные Git")
	}
	rel, err := filepath.Rel(info.Root, file)
	if err != nil || !filepath.IsLocal(rel) || rel == "." {
		return "", "", errors.New("недопустимый путь файла Git")
	}
	return info.Root, filepath.ToSlash(rel), nil
}

// --name-only с --follow возвращает путь на момент коммита, включая старые
// имена. NUL отделяет поля даже для путей с табуляцией и переводом строки.
func revisions(ctx context.Context, root, path, head string, offset, limit int) ([]domain.GitRevision, error) {
	if offset < 0 || offset > int(^uint(0)>>1)-limit {
		return nil, invalidHistory
	}
	// При --skip Git теряет старое имя, если переименование попало в пропуск.
	// Проходим от HEAD, отбрасываем префикс после чтения пути.
	args := []string{"-c", "log.showSignature=false", "log", "--no-ext-diff", "--no-textconv", "--follow", "--name-only", "-z", "--format=%H%x00%an%x00%at%x00%s"}
	// Для календаря читаем метаданные всей истории за один проход. Отдельные
	// страницы с --follow потребовали бы каждый раз обходить префикс заново.
	if limit > 0 {
		args = append(args, "--max-count="+strconv.Itoa(offset+limit))
	}
	data, err := runGit(ctx, root, "", "", append(args, head, "--", path)...)
	if err != nil {
		return nil, err
	}
	var entries []domain.GitRevision
	for len(data) > 0 {
		var fields [5]string
		for i := range fields {
			var ok bool
			fields[i], data, ok = strings.Cut(data, "\x00")
			if !ok {
				return nil, invalidHistory
			}
		}
		stamp, err := strconv.ParseInt(fields[2], 10, 64)
		name, ok := strings.CutPrefix(fields[4], "\n")
		if err != nil || !ok || name == "" {
			return nil, invalidHistory
		}
		if offset > 0 {
			offset--
			continue
		}
		entries = append(entries, domain.GitRevision{Hash: fields[0], Author: fields[1], Time: stamp, Subject: fields[3], Path: name})
	}
	return entries, nil
}

func (l Local) FileTimeline(ctx context.Context, file, head string) ([]domain.GitRevision, error) {
	root, path, err := l.fileAtHead(ctx, file, head)
	if err != nil {
		return nil, err
	}
	// У нового файла может быть путь уже удалённого файла из истории.
	// Не переносим на него отметки без совпадения пути в текущем дереве.
	tracked, err := runGit(ctx, root, "", "", "ls-tree", "--name-only", "-z", head, "--", path)
	if err != nil || tracked != path+"\x00" {
		return nil, err
	}
	return revisions(ctx, root, path, head, 0, 0)
}

func (l Local) FileHistory(ctx context.Context, file, head string, offset int) (domain.GitHistory, error) {
	var result domain.GitHistory
	root, path, err := l.fileAtHead(ctx, file, head)
	if err != nil {
		return result, err
	}
	entries, err := revisions(ctx, root, path, head, offset, pageSize+1)
	if err != nil {
		return result, err
	}
	result.More = len(entries) > pageSize
	result.Entries = entries[:min(len(entries), pageSize)]
	return result, nil
}

func (l Local) FileVersion(ctx context.Context, file, head string, offset int) (string, error) {
	root, path, err := l.fileAtHead(ctx, file, head)
	if err != nil {
		return "", err
	}
	entries, err := revisions(ctx, root, path, head, offset, 1)
	if err != nil {
		return "", err
	}
	if len(entries) != 1 {
		return "", errors.New("версия файла не найдена")
	}
	version := entries[0]
	text, err := runGit(ctx, root, "", "", "cat-file", "blob", version.Hash+":"+version.Path)
	if err != nil {
		return "", err
	}
	if !utf8.ValidString(text) || strings.ContainsRune(text, 0) {
		return "", errors.New("в этой версии файл не является текстом UTF-8")
	}
	return text, nil
}

func (l Local) Blame(ctx context.Context, file, head string) ([]domain.GitAttribution, error) {
	root, path, err := l.fileAtHead(ctx, file, head)
	if err != nil {
		return nil, err
	}
	data, err := runGit(ctx, root, "", "", "blame", "--incremental", "--no-textconv", head, "--", path)
	if err != nil {
		return nil, err
	}
	return parseBlame(data)
}

// В incremental нет текста файла. Git выдаёт диапазоны по мере обхода
// истории и присылает имя, время и тему только один раз для каждого хеша.
func parseBlame(data string) ([]domain.GitAttribution, error) {
	known := make(map[string]domain.GitAttribution)
	var result []domain.GitAttribution
	for data != "" {
		var header string
		header, data, _ = strings.Cut(data, "\n")
		fields := strings.Fields(header)
		if len(fields) != 4 {
			return nil, invalidHistory
		}
		item := known[fields[0]]
		item.Hash = fields[0]
		start, e1 := strconv.Atoi(fields[2])
		count, e2 := strconv.Atoi(fields[3])
		if e1 != nil || e2 != nil || start < 1 || count < 1 {
			return nil, invalidHistory
		}
		item.Start, item.Count = start, count
		for {
			if data == "" {
				return nil, invalidHistory
			}
			var line string
			line, data, _ = strings.Cut(data, "\n")
			key, value, _ := strings.Cut(line, " ")
			if key == "filename" {
				break
			}
			switch key {
			case "author":
				item.Author = value
			case "author-mail":
				item.Login, _, _ = strings.Cut(strings.Trim(value, "<>"), "@")
			case "author-time":
				stamp, err := strconv.ParseInt(value, 10, 64)
				if err != nil {
					return nil, invalidHistory
				}
				item.Time = stamp
			case "summary":
				item.Subject = value
			}
		}
		// Git не хранит отдельный логин. Если автор указан полным именем,
		// используем локальную часть почты, сам адрес в WebView не передаём.
		if item.Login == "" || len(strings.Fields(item.Author)) == 1 {
			item.Login = item.Author
		}
		known[item.Hash] = item
		result = append(result, item)
	}
	sort.Slice(result, func(i, j int) bool { return result[i].Start < result[j].Start })
	return result, nil
}
