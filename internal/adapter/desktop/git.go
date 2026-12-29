package desktop

import (
	"context"
	"errors"
	"github.com/wailsapp/wails/v2/pkg/runtime"
	"path/filepath"

	"stroka/internal/domain"
	"stroka/internal/usecase"
)

type ProjectObserver interface {
	Set(string, []string, func(domain.ProjectEvent)) []domain.ProjectScope
	Close()
}

func (a *App) ConfigureProjects(p ProjectObserver) { a.projects = p }

func (c *Commands) GitObserve(workspace string, dirs []string) []domain.ProjectScope {
	if c.app.projects == nil {
		return nil
	}
	return c.app.projects.Set(workspace, dirs, func(e domain.ProjectEvent) {
		if c.app.codeIndex != nil {
			c.app.codeIndex.Changed(e)
		}
		if c.app.ctx != nil {
			runtime.EventsEmit(c.app.ctx, "project-changed", e)
		}
	})
}

func (c *Commands) GitSnapshot(root string) (domain.GitSnapshot, error) {
	if c.app.git == nil {
		return domain.GitSnapshot{}, c.noGit()
	}
	return c.app.git.Snapshot(c.app.gitContext(), root)
}

func (a *App) ConfigureGit(g *usecase.Git) { a.git = g }
func (a *App) gitContext() context.Context {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	if a.diagnostics != nil {
		ctx = a.diagnostics.Context(ctx)
	}
	return ctx
}

func (c *Commands) noGit() error {
	return errors.New(c.app.t("интеграция Git недоступна"))
}

func (c *Commands) gitEntry(root, rel string, directory bool) (string, error) {
	if c.app.git == nil || c.app.workspaces == nil {
		return "", c.noGit()
	}
	return c.app.workspaces.EntryPath(root, rel, directory)
}

func (c *Commands) GitWorkspaceMenu(root, rel string, directory bool) (domain.GitWorkspaceMenu, error) {
	path, err := c.gitEntry(root, rel, directory)
	if err != nil {
		return domain.GitWorkspaceMenu{}, err
	}
	return c.app.git.WorkspaceMenu(c.app.gitContext(), path, directory)
}

func (c *Commands) GitWorkspaceRun(root, rel string, directory bool, repo, action string) error {
	path, err := c.gitEntry(root, rel, directory)
	if err != nil {
		return err
	}
	return c.app.git.RunWorkspace(c.app.gitActionContext(), path, directory, repo, action)
}

func (c *Commands) gitFiles(root string, paths []string) ([]string, error) {
	if c.app.git == nil || c.app.workspaces == nil {
		return nil, c.noGit()
	}
	return c.app.workspaces.FilePaths(root, paths)
}

func (c *Commands) GitWorkspaceFiles(root string, paths []string) ([]domain.GitWorkspaceGroup, error) {
	files, err := c.gitFiles(root, paths)
	if err != nil {
		return nil, err
	}
	return c.app.git.WorkspaceFiles(c.app.gitContext(), files)
}

func (c *Commands) GitWorkspaceFilesRun(root string, paths []string, repo, action string) (int, error) {
	files, err := c.gitFiles(root, paths)
	if err != nil {
		return 0, err
	}
	return c.app.git.RunWorkspaceFiles(c.app.gitActionContext(), files, repo, action)
}

func (c *Commands) GitInfo(file string, full bool) (domain.GitInfo, error) {
	if c.app.git == nil {
		return domain.GitInfo{}, c.noGit()
	}
	return c.app.git.Inspect(c.app.gitContext(), file, full)
}
func (c *Commands) GitWorkspaceStatus(dir string) ([]domain.GitChange, error) {
	if c.app.git == nil {
		return nil, c.noGit()
	}
	return c.app.git.WorkspaceStatus(c.app.gitContext(), dir)
}

// GitLineBase возвращает nil вне Git, для игнорируемого файла или недоступной базы.
func (c *Commands) GitLineBase(file string) (*domain.GitLineBase, error) {
	if c.app.git == nil {
		return nil, c.noGit()
	}
	return c.app.git.LineBase(c.app.gitContext(), file)
}

func (c *Commands) GitChanges(file string) ([]domain.GitChange, error) {
	if c.app.git == nil {
		return nil, c.noGit()
	}
	return c.app.git.Changes(c.app.gitContext(), file)
}
func (c *Commands) GitRun(q domain.GitRequest) (string, error) {
	if c.app.git == nil {
		return "", c.noGit()
	}
	return c.app.git.Run(c.app.gitActionContext(), q)
}

// GitRead не открывает ссылки, появившиеся вместо файла после смены ветки.
func (c *Commands) GitRead(path string, asText bool) (domain.Document, error) {
	actual, err := filepath.EvalSymlinks(path)
	if err != nil {
		return domain.Document{}, err
	}
	if !filepath.IsAbs(path) || actual != filepath.Clean(path) {
		return domain.Document{}, errors.New(c.app.t("путь изменился или содержит ссылку"))
	}
	if asText {
		return c.app.documents.OpenText(path)
	}
	return c.app.documents.Open(path)
}

func (c *Commands) GitFileHistory(file, head string, offset int) (domain.GitHistory, error) {
	if c.app.git == nil {
		return domain.GitHistory{}, c.noGit()
	}
	return c.app.git.FileHistory(c.app.gitContext(), file, head, offset)
}

func (c *Commands) GitFileTimeline(file, head string) ([]domain.GitRevision, error) {
	if c.app.git == nil {
		return nil, c.noGit()
	}
	return c.app.git.FileTimeline(c.app.gitContext(), file, head)
}

func (c *Commands) GitFileVersion(file, head string, offset int) (string, error) {
	if c.app.git == nil {
		return "", c.noGit()
	}
	return c.app.git.FileVersion(c.app.gitContext(), file, head, offset)
}

func (c *Commands) GitBlame(file, head string) ([]domain.GitAttribution, error) {
	if c.app.git == nil {
		return nil, c.noGit()
	}
	return c.app.git.Blame(c.app.gitContext(), file, head)
}
