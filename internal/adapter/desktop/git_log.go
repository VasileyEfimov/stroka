package desktop

import (
	"context"
	"github.com/wailsapp/wails/v2/pkg/runtime"

	"stroka/internal/domain"
	"stroka/internal/usecase"
)

func (a *App) gitActionContext() context.Context {
	ctx := a.gitContext()
	if a.ctx == nil {
		return ctx
	}
	return usecase.WithGitConsole(ctx, func(entry domain.GitConsoleEntry) {
		runtime.EventsEmit(a.ctx, "git-console", entry)
	})
}

func (c *Commands) GitLog(query domain.GitLogQuery) (domain.GitLogPage, error) {
	if c.app.git == nil {
		return domain.GitLogPage{}, c.noGit()
	}
	return c.app.git.Log(c.app.gitContext(), query)
}
func (c *Commands) GitLogCommit(file, root, hash string) (domain.GitLogDetail, error) {
	if c.app.git == nil {
		return domain.GitLogDetail{}, c.noGit()
	}
	return c.app.git.LogCommit(c.app.gitContext(), file, root, hash)
}
func (c *Commands) GitLogPatch(file, root, hash string, change domain.GitLogFile) (string, error) {
	if c.app.git == nil {
		return "", c.noGit()
	}
	return c.app.git.LogPatch(c.app.gitContext(), file, root, hash, change)
}
