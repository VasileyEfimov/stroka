package usecase

import (
	"context"
	"errors"
	"time"

	"stroka/internal/domain"
)

func (g *Git) logRoot(ctx context.Context, file, root string) (domain.GitInfo, error) {
	info, err := g.client.Inspect(ctx, file, false)
	if err == nil && (root == "" || root != info.Root) {
		err = errors.New("репозиторий изменился, обновите журнал Git")
	}
	return info, err
}

func (g *Git) Log(ctx context.Context, q domain.GitLogQuery) (domain.GitLogPage, error) {
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	info, err := g.logRoot(ctx, q.File, q.Root)
	if err != nil {
		return domain.GitLogPage{}, err
	}
	return g.client.Log(ctx, info, q)
}

func (g *Git) LogCommit(ctx context.Context, file, root, hash string) (domain.GitLogDetail, error) {
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	if _, err := g.logRoot(ctx, file, root); err != nil {
		return domain.GitLogDetail{}, err
	}
	return g.client.LogCommit(ctx, root, hash)
}

func (g *Git) LogPatch(ctx context.Context, file, root, hash string, change domain.GitLogFile) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	if _, err := g.logRoot(ctx, file, root); err != nil {
		return "", err
	}
	return g.client.LogPatch(ctx, root, hash, change)
}

// События получают только операции редактора с живым окном. Терминал
// и запросы предпросмотра не добавляют строки в консоль.
type gitConsoleKey struct{}
type GitConsoleSink func(domain.GitConsoleEntry)

func WithGitConsole(ctx context.Context, emit GitConsoleSink) context.Context {
	return context.WithValue(ctx, gitConsoleKey{}, emit)
}
func GitConsole(ctx context.Context) GitConsoleSink {
	send, _ := ctx.Value(gitConsoleKey{}).(GitConsoleSink)
	return send
}
