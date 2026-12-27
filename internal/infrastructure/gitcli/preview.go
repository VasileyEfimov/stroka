package gitcli

import (
	"context"
	"errors"
	"strings"

	"stroka/internal/domain"
)

// Обе версии уже в локальной истории. Не даём Git загружать объекты
// частичного клона, запускать внешние diff или преобразовывать исходники.
func previewPatch(ctx context.Context, root, command string, revisions ...string) (string, error) {
	args := []string{"-c", "log.showSignature=false", "-c", "core.quotePath=false", command,
		"--no-ext-diff", "--no-textconv", "--no-color", "--patch", "--src-prefix=a/", "--dst-prefix=b/"}
	return runGit(ctx, root, "", "", append(args, revisions...)...)
}

func outgoing(ctx context.Context, q domain.GitRequest, refs []domain.GitRef) (string, error) {
	format := "--format=%H  %s"
	if q.Hash != "" {
		format = "--format=%H"
	}
	args := []string{"-c", "log.showSignature=false", "log", "-50", "--no-color", "--no-patch", "--no-notes", format, q.Head}
	for _, r := range refs {
		if r.ID == "refs/remotes/"+q.Remote+"/"+q.Name {
			args = append(args, "^"+r.Hash)
			break
		}
	}
	data, err := runGit(ctx, q.Root, "", "", append(args, "--")...)
	if err != nil {
		return "", err
	}
	data = strings.TrimSuffix(data, "\n")
	if q.Hash == "" {
		return data, nil
	}
	// После Fetch список мог измениться. Допускаем только один из показанных
	// локальных коммитов, без произвольных выражений ревизий из формы.
	for hash := range strings.SplitSeq(data, "\n") {
		if hash == q.Hash {
			return previewPatch(ctx, q.Root, "show", "--format=", "--root", "--first-parent", "--diff-merges=first-parent", hash, "--")
		}
	}
	return "", errors.New("коммит отсутствует в списке исходящих, обновите окно Push")
}
