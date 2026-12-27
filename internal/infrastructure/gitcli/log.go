package gitcli

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"

	"stroka/internal/domain"
)

const logPageSize = 100

var fullID = regexp.MustCompile("^[0-9a-f]{40}([0-9a-f]{24})?$")
var shortID = regexp.MustCompile("^[0-9a-fA-F]{4,64}$")
var badLog = errors.New("не удалось разобрать историю Git")

func logPath(path string) bool {
	return filepath.IsLocal(path) && !strings.ContainsRune(path, 0) && utf8.ValidString(path)
}

// Снимок ссылок удерживает границы страниц даже при внешнем fetch.
// Для выбранной ветки передаём только проверенный идентификатор объекта.
func (Local) Log(ctx context.Context, info domain.GitInfo, q domain.GitLogQuery) (domain.GitLogPage, error) {
	page := domain.GitLogPage{Head: info.Head, Branch: info.Branch}
	if q.Offset < 0 || q.Offset > 2147483647 || len(q.Text) > 4096 || len(q.Author) > 512 || q.Path != "" && !logPath(q.Path) || strings.ContainsAny(q.Text+q.Author, "\x00\r\n") {
		return page, errors.New("недопустимые параметры поиска Git")
	}
	if err := loadRefs(ctx, &info); err != nil {
		return page, err
	}
	version := sha256.New()
	fmt.Fprintf(version, "%s\x00%s\x00", info.Branch, info.Head)
	var tip, upstream string
	for _, ref := range info.Refs {
		fmt.Fprintf(version, "%s\x00%s\x00", ref.ID, ref.Hash)
		if ref.ID == q.Ref {
			tip = ref.Hash
		}
		if ref.ID == "refs/heads/"+info.Branch {
			upstream = ref.Upstream
		}
	}
	page.Version = fmt.Sprintf("%x", version.Sum(nil))
	if q.Offset > 0 && q.Version != page.Version {
		return page, errors.New("ветки изменились, обновите журнал Git")
	}
	if q.Offset == 0 {
		page.Refs = info.Refs
		for _, ref := range info.Refs {
			if upstream == ref.ID && info.Head != "" {
				raw, err := runGit(ctx, info.Root, "", "", "rev-list", "--count", "--left-right", info.Head+"..."+ref.Hash, "--")
				if err == nil {
					fmt.Sscan(raw, &page.Ahead, &page.Behind)
				}
				break
			}
		}
	}
	if q.Ref == "HEAD" {
		tip = info.Head
	}
	if q.Ref != "" && tip == "" && q.Ref != "HEAD" {
		return page, errors.New("ветка или тег больше не существует")
	}
	if info.Head == "" && (len(info.Refs) == 0 || q.Ref == "HEAD") {
		return page, nil
	}
	args := []string{"-c", "log.showSignature=false", "log", "--no-color", "--no-notes", "--no-patch", "--no-textconv", "--no-ext-diff", "--topo-order", "-z",
		"--format=%H%x00%P%x00%an%x00%ae%x00%ct%x00%s", "--max-count=" + strconv.Itoa(logPageSize+1), "--skip=" + strconv.Itoa(q.Offset)}
	if !q.MatchCase {
		args = append(args, "--regexp-ignore-case")
	}
	if q.Regex {
		args = append(args, "--extended-regexp")
		q.Author = regexp.QuoteMeta(q.Author)
	} else {
		args = append(args, "--fixed-strings")
	}
	if q.Author != "" {
		args = append(args, "--author="+q.Author)
	}
	if q.Since != 0 {
		args = append(args, "--since=@"+strconv.FormatInt(q.Since, 10))
	}
	if q.Until != 0 {
		args = append(args, "--until=@"+strconv.FormatInt(q.Until, 10))
	}
	// Сначала разрешаем короткий хеш. Если это обычное слово из шестнадцатеричных
	// букв, при отсутствии такого объекта ищем его в сообщениях.
	if !q.Regex && shortID.MatchString(q.Text) {
		raw, err := runGit(ctx, info.Root, "", "", "rev-parse", "--verify", "--quiet", "--end-of-options", strings.ToLower(q.Text)+"^{commit}")
		hash := strings.TrimSpace(raw)
		if err == nil && fullID.MatchString(hash) {
			if tip != "" {
				_, err = runGit(ctx, info.Root, "", "", "merge-base", "--is-ancestor", hash, tip)
				if exitCode(err, 1) {
					return page, nil
				}
				if err != nil {
					return page, err
				}
			}
			tip = hash
			args = append(args, "--no-walk")
			q.Text = ""
		}
	}
	if q.Text != "" {
		args = append(args, "--grep="+q.Text)
	}
	if tip != "" {
		args = append(args, tip)
	} else {
		args = append(args, "--branches", "--remotes", "--tags")
		if info.Head != "" {
			args = append(args, info.Head)
		}
	}
	args = append(args, "--")
	if q.Path != "" {
		args = append(args, q.Path)
	}
	raw, err := runGit(ctx, info.Root, "", "", args...)
	if err != nil {
		return page, err
	}
	for raw != "" {
		var fields [6]string
		for i := range fields {
			var ok bool
			fields[i], raw, ok = strings.Cut(raw, "\x00")
			if !ok {
				return page, badLog
			}
		}
		stamp, err := strconv.ParseInt(fields[4], 10, 64)
		if err != nil || !fullID.MatchString(fields[0]) {
			return page, badLog
		}
		if len(page.Entries) == logPageSize {
			page.More = true
			break
		}
		page.Entries = append(page.Entries, domain.GitLogEntry{Hash: fields[0], Parents: strings.Fields(fields[1]), Author: fields[2], Email: fields[3], Time: stamp, Subject: fields[5]})
	}
	return page, nil
}

// И список файлов, и патч сравнивают результат с первым родителем.
// Для корневого коммита базой служит пустое дерево.
func (Local) LogCommit(ctx context.Context, root, hash string) (domain.GitLogDetail, error) {
	var detail domain.GitLogDetail
	if !fullID.MatchString(hash) {
		return detail, badLog
	}
	raw, err := runGit(ctx, root, "", "", "-c", "log.showSignature=false", "show", "--no-color", "--no-notes", "--no-ext-diff", "--no-textconv", "--format=%B", "--root", "--first-parent", "--diff-merges=first-parent", "-M", "--name-status", "-z", hash+"^{commit}", "--")
	if err != nil {
		return detail, err
	}
	// В режиме -z сообщение завершается NUL. Между ним и первым
	// статусом Git может добавить перевод строки. Имена не обрезаем.
	msg, data, _ := strings.Cut(raw, "\x00")
	detail.Message = strings.TrimSpace(msg)
	data = strings.TrimPrefix(data, "\n")
	for data != "" {
		var item domain.GitLogFile
		item.Status, data, _ = strings.Cut(data, "\x00")
		if item.Status == "" {
			return detail, badLog
		}
		if item.Status[0] == 'R' || item.Status[0] == 'C' {
			item.Old, data, _ = strings.Cut(data, "\x00")
			if !logPath(item.Old) {
				return detail, badLog
			}
		}
		item.Path, data, _ = strings.Cut(data, "\x00")
		if !logPath(item.Path) {
			return detail, badLog
		}
		detail.Files = append(detail.Files, item)
	}
	refs, err := runGit(ctx, root, "", "", "for-each-ref", "--contains="+hash, "--format=%(symref)%00%(refname)", "refs/heads", "refs/remotes")
	if err != nil {
		return detail, err
	}
	for line := range strings.SplitSeq(refs, "\n") {
		if strings.HasPrefix(line, "\x00") {
			detail.Branches = append(detail.Branches, strings.TrimPrefix(strings.TrimPrefix(line[1:], "refs/heads/"), "refs/remotes/"))
		}
	}
	return detail, nil
}

func (Local) LogPatch(ctx context.Context, root, hash string, file domain.GitLogFile) (string, error) {
	if !fullID.MatchString(hash) || !logPath(file.Path) || file.Old != "" && !logPath(file.Old) {
		return "", badLog
	}
	args := []string{"--format=", "--root", "--first-parent", "--diff-merges=first-parent", "-M", hash + "^{commit}", "--", file.Path}
	if file.Old != "" {
		args = append(args, file.Old)
	}
	return previewPatch(ctx, root, "show", args...)
}
