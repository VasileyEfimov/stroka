package gitcli

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"unicode/utf8"

	"stroka/internal/domain"
)

func validBranch(ctx context.Context, root, name string) error {
	if name != "" && name != "HEAD" && !strings.HasPrefix(name, "-") {
		if _, err := git(ctx, root, "check-ref-format", "refs/heads/"+name); err == nil {
			return nil
		}
	}
	return errors.New("недопустимое имя ветки Git")
}

func clone(ctx context.Context, q domain.GitRequest) (string, error) {
	if !filepath.IsAbs(q.Parent) || !filepath.IsLocal(q.Name) || q.Name == "." || strings.EqualFold(q.Name, ".git") || strings.ContainsAny(q.Name, "/\\\x00\r\n") {
		return "", errors.New("укажите родительский каталог и имя новой папки")
	}
	src := strings.TrimSpace(q.Source)
	if src == "" || strings.HasPrefix(src, "-") || strings.ContainsAny(src, "\x00\r\n") || strings.Contains(src, "::") && !strings.Contains(src, "://") {
		return "", errors.New("укажите путь или адрес репозитория")
	}
	if strings.Contains(src, "://") {
		u, err := url.Parse(src)
		if err != nil || u.RawQuery != "" || u.Fragment != "" {
			return "", errors.New("некорректный адрес репозитория")
		}
		if _, password := u.User.Password(); password || u.User != nil && u.Scheme != "ssh" {
			return "", errors.New("не включайте данные доступа в URL, настройте авторизацию в Git")
		}
	}
	dest := filepath.Join(q.Parent, q.Name)
	if _, err := os.Lstat(dest); !os.IsNotExist(err) {
		return "", errors.New("выберите новое имя, папка назначения уже существует или недоступна")
	}
	_, err := git(ctx, q.Parent, "clone", "--progress", "--", src, dest)
	return dest, err
}

func (l Local) Execute(ctx context.Context, q domain.GitRequest) (string, error) {
	switch q.Action {
	case "conflict", "resolve":
		return fileConflict(ctx, q)
	case "abortPreview", "abortMerge":
		return abortMerge(ctx, q)
	case "clone":
		return clone(ctx, q)
	case "commit", "diff", "rollback", "rollbackPreview":
		return l.commit(ctx, q)
	case "ignored":
		// Только при раскрытии списка в Commit. Данные файлов не читаем.
		paths, err := run(ctx, q.Root, "", "ls-files", "--others", "--ignored", "--exclude-standard", "-z")
		if err == nil && !utf8.ValidString(paths) {
			return "", errors.New("не удалось прочитать имя файла Git в UTF-8")
		}
		return paths, err
	case "fetch":
		_, err := git(ctx, q.Root, "fetch", "--progress", "--all", "--prune", "--no-recurse-submodules")
		return "", err
	}
	info := domain.GitInfo{Root: q.Root}
	if err := loadRefs(ctx, &info); err != nil {
		return "", err
	}
	var ref domain.GitRef
	if q.Ref != "" {
		for _, r := range info.Refs {
			if r.ID == q.Ref && r.Hash == q.Hash {
				ref = r
				break
			}
		}
		if ref.ID == "" {
			return "", errors.New("ветка или тег изменились, обновите список")
		}
	}
	if q.Action == "pull" || q.Action == "push" || q.Action == "outgoing" {
		if !slices.Contains(info.Remotes, q.Remote) || strings.HasPrefix(q.Remote, "-") {
			return "", errors.New("выберите настроенный удалённый репозиторий")
		}
		if err := validBranch(ctx, q.Root, q.Name); err != nil {
			return "", err
		}
		if q.Branch == "" {
			return "", errors.New("сначала переключитесь на локальную ветку")
		}
	}
	cmd := func(args ...string) (string, error) { return git(ctx, q.Root, args...) }
	switch q.Action {
	case "create":
		if err := validBranch(ctx, q.Root, q.Name); err != nil {
			return "", err
		}
		args := []string{"switch", "--no-overwrite-ignore", "--no-track", "-c", q.Name}
		if ref.ID != "" {
			args = append(args, ref.ID)
		}
		return cmd(args...)
	case "switch":
		if ref.Kind == "heads" {
			return cmd("switch", "--no-overwrite-ignore", "--no-guess", "--", ref.Name)
		}
		if ref.Kind == "remotes" && ref.Remote != "" {
			name := strings.TrimPrefix(ref.Name, ref.Remote+"/")
			if err := validBranch(ctx, q.Root, name); err != nil {
				return "", err
			}
			for _, r := range info.Refs {
				if r.Kind == "heads" && r.Name == name {
					if r.Upstream != ref.ID {
						return "", errors.New("одноимённая ветка уже существует, используйте Create new branch from…")
					}
					return cmd("switch", "--no-overwrite-ignore", "--no-guess", "--", name)
				}
			}
			return cmd("switch", "--no-overwrite-ignore", "--track", "-c", name, ref.ID)
		}
	case "detach":
		if ref.ID != "" {
			return cmd("switch", "--no-overwrite-ignore", "--detach", ref.Hash)
		}
		// В поле произвольной ревизии разрешён только хеш, а не выражение Git.
		if len(q.Name) >= 4 && len(q.Name) <= 64 && strings.Trim(q.Name, "0123456789abcdefABCDEF") == "" {
			hash, err := cmd("rev-parse", "--verify", "--end-of-options", q.Name+"^{commit}")
			if err != nil {
				return "", err
			}
			return cmd("switch", "--no-overwrite-ignore", "--detach", hash)
		}
		return "", errors.New("укажите хеш коммита, ветку или тег")
	case "delete":
		if !q.Confirm {
			return "", errors.New("удаление ветки не подтверждено")
		}
		if ref.Kind == "heads" {
			if ref.Name == q.Branch {
				return "", errors.New("нельзя удалить текущую ветку")
			}
			return cmd("branch", "-d", "--", ref.Name)
		}
		if ref.Kind == "remotes" && ref.Remote != "" && !strings.HasPrefix(ref.Remote, "-") {
			// Сервер удалит ветку, только если её вершина совпадает с показанной пользователю.
			dst := "refs/heads/" + strings.TrimPrefix(ref.Name, ref.Remote+"/")
			return cmd("push", "--force-with-lease="+dst+":"+ref.Hash, "--", ref.Remote, ":"+dst)
		}
	case "merge", "mergePreview":
		if ref.ID == "" || q.Branch == "" || ref.ID == "refs/heads/"+q.Branch {
			return "", errors.New("для слияния нужны текущая и другая ветки")
		}
		if q.Action == "mergePreview" {
			if q.Head == "" || ref.Kind == "tags" {
				return "", errors.New("для просмотра нужны две ветки с коммитами")
			}
			// Три точки исключают правки самой текущей ветки после расхождения.
			return previewPatch(ctx, q.Root, "diff", q.Head+"..."+ref.Hash, "--")
		}
		return cmd("merge", "--no-edit", "--no-overwrite-ignore", "--", ref.ID)
	case "pull":
		return l.pull(ctx, q)
	case "outgoing":
		if q.Head == "" {
			return "", errors.New("ещё нет коммитов")
		}
		return outgoing(ctx, q, info.Refs)
	case "push":
		if q.Head == "" {
			return "", errors.New("ещё нет коммитов")
		}
		args := []string{"push", "--progress", "--no-follow-tags"}
		if q.Track {
			args = append(args, "--set-upstream")
		}
		return cmd(append(args, "--", q.Remote, "refs/heads/"+q.Branch+":refs/heads/"+q.Name)...)
	}
	return "", errors.New("недопустимая операция или цель Git")
}

// Сравниваем режимы и хеши в индексе, а на диске — тип, размер и время
// последней записи. Не читаем целиком все untracked-файлы при открытии формы.
func (Local) Changes(ctx context.Context, root string) ([]domain.GitChange, error) {
	changes, err := changesForAction(ctx, root)
	if err != nil {
		return nil, err
	}
	raw, err := run(ctx, root, "", "diff", "--cached", "--raw", "--no-abbrev", "--no-renames", "--no-ext-diff", "--no-textconv", "-z", "--")
	if err != nil {
		return nil, err
	}
	entries := strings.Split(raw, "\x00")
	staged := map[string]string{}
	for i := 0; i+1 < len(entries); i += 2 {
		staged[entries[i+1]] = entries[i]
	}
	for i, c := range changes {
		if c.Status == "!!" {
			continue
		}
		signature := c.Status + staged[c.Path]
		stat, err := os.Lstat(filepath.Join(root, c.Path))
		if err == nil {
			signature += fmt.Sprintf("/%d/%d/%d", stat.Mode(), stat.Size(), stat.ModTime().UnixNano())
		} else if !os.IsNotExist(err) {
			return nil, err
		}
		changes[i].Version = fmt.Sprintf("%x", sha256.Sum256([]byte(signature)))
	}
	return changes, nil
}

func (l Local) commit(ctx context.Context, q domain.GitRequest) (string, error) {
	if q.Action == "commit" && (strings.TrimSpace(q.Message) == "" || strings.ContainsRune(q.Message, 0) || len(q.Message) > 65536) {
		return "", errors.New("введите сообщение коммита до 64 КиБ")
	}
	// До изменения индекса проверяем также обычную форму Commit:
	// слияние могло начаться в терминале после её открытия.
	if q.Action == "commit" || q.Action == "diff" && q.Token != "" {
		merge, err := mergeSnapshot(ctx, q.Root)
		if err != nil {
			return "", err
		}
		if merge != nil || q.Token != "" {
			return finishMerge(ctx, q, merge)
		}
	}
	if q.Background && !backgroundStatusAllowed(ctx, q.Root) {
		return "", errors.New("автоматический просмотр отключён для репозитория с фильтрами")
	}
	var changes []domain.GitChange
	var err error
	if (q.Action == "commit" || q.Action == "rollbackPreview") && q.Versions != nil {
		changes, err = l.Changes(ctx, q.Root)
	} else {
		changes, err = changesForAction(ctx, q.Root)
	}
	if err != nil {
		return "", err
	}
	available := make(map[string]string, len(changes))
	for _, c := range changes {
		// Правила исключения могли измениться после открытия формы.
		if c.Status != "!!" {
			if version, ok := q.Versions[c.Path]; ok && version != c.Version {
				return "", errors.New("файл или индекс изменились, обновите список")
			}
			available[c.Path] = c.Status
		}
	}
	if len(q.Paths) == 0 {
		return "", errors.New("выберите файлы")
	}
	var untracked []string
	for _, p := range q.Paths {
		if q.Versions != nil && q.Versions[p] == "" {
			return "", errors.New("обновите список изменений")
		}
		status, ok := available[p]
		if !ok || !filepath.IsLocal(p) {
			return "", fmt.Errorf("список изменений устарел, проверьте %q", p)
		}
		if strings.HasPrefix(q.Action, "rollback") && (q.Head == "" || strings.ContainsAny(status, "?AU") || status == "DD") {
			return "", errors.New("откат доступен для изменённых и удалённых файлов из HEAD без конфликтов")
		}
		if status == "??" {
			untracked = append(untracked, p)
		}
		delete(available, p)
	}
	if strings.HasPrefix(q.Action, "rollback") {
		// Подтверждение относится к конкретным версиям рабочего дерева и индекса.
		// Между просмотром и нажатием Rollback файл мог изменить другой процесс.
		digest := sha256.New()
		for _, side := range []string{"HEAD", "--cached"} {
			args := []string{"diff", "--binary", "--no-ext-diff", "--no-textconv", side, "--"}
			data, err := run(ctx, q.Root, "", append(args, q.Paths...)...)
			if err != nil {
				return "", err
			}
			fmt.Fprintf(digest, "%d:%s", len(data), data)
		}
		token := fmt.Sprintf("%x", digest.Sum(nil))
		if q.Action == "rollbackPreview" {
			return token, nil
		}
		if !q.Confirm || q.Token != token {
			return "", errors.New("данные изменились или откат не подтверждён, проверьте файлы заново")
		}
		return run(ctx, q.Root, strings.Join(q.Paths, "\x00")+"\x00", "restore", "--source=HEAD", "--staged", "--worktree", "--pathspec-from-file=-", "--pathspec-file-nul")
	}
	if q.Action == "diff" {
		if len(q.Paths) != 1 {
			return "", errors.New("выберите один файл")
		}
		if len(untracked) > 0 {
			entry, err := os.Lstat(filepath.Join(q.Root, untracked[0]))
			if err != nil {
				return "", err
			}
			if !entry.Mode().IsRegular() {
				return "Новый путь. Просмотр доступен только для обычных файлов.", nil
			}
			return runGit(ctx, q.Root, "", "", "diff", "--no-index", "--no-color", "--no-ext-diff", "--no-textconv", "--", "/dev/null", untracked[0])
		}
		args := []string{"diff", "--no-color", "--no-ext-diff", "--no-textconv", "--stat", "--patch"}
		if q.Head != "" {
			args = append(args, "HEAD")
		} else {
			args = append(args, "--cached")
		}
		return git(ctx, q.Root, append(args, "--", q.Paths[0])...)
	}
	// --only сохраняет чужие staged-изменения вне выбранного набора.
	// Новые пути сначала обозначаем как intent-to-add, без записи их данных в индекс.
	spec := func(names []string) string { return strings.Join(names, "\x00") + "\x00" }
	if len(untracked) > 0 {
		if _, err = run(ctx, q.Root, spec(untracked), "add", "--intent-to-add", "--pathspec-from-file=-", "--pathspec-file-nul"); err != nil {
			return "", err
		}
	}
	return run(ctx, q.Root, spec(q.Paths), "commit", "--only", "--message="+q.Message, "--pathspec-from-file=-", "--pathspec-file-nul")
}
