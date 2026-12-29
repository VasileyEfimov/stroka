package usecase

import (
	"context"
	"errors"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"stroka/internal/domain"
)

type GitClient interface {
	Log(context.Context, domain.GitInfo, domain.GitLogQuery) (domain.GitLogPage, error)
	LogCommit(context.Context, string, string) (domain.GitLogDetail, error)
	LogPatch(context.Context, string, string, domain.GitLogFile) (string, error)
	WorkspaceMenu(context.Context, string, bool) (domain.GitWorkspaceMenu, error)
	WorkspaceFiles(context.Context, []string) ([]domain.GitWorkspaceGroup, error)
	RunWorkspaceFiles(context.Context, []string, string, string) (int, error)
	RunWorkspace(context.Context, string, bool, string, string) error
	Blame(context.Context, string, string) ([]domain.GitAttribution, error)
	FileVersion(context.Context, string, string, int) (string, error)
	FileHistory(context.Context, string, string, int) (domain.GitHistory, error)
	FileTimeline(context.Context, string, string) ([]domain.GitRevision, error)
	LineBase(context.Context, string) (*domain.GitLineBase, error)
	BackgroundStatus(context.Context, string) ([]domain.GitChange, bool, error)
	WorkspaceStatus(context.Context, string) ([]domain.GitChange, error)
	Dirty(context.Context, string) bool
	Inspect(context.Context, string, bool) (domain.GitInfo, error)
	Changes(context.Context, string) ([]domain.GitChange, error)
	Execute(context.Context, domain.GitRequest) (string, error)
}

type Git struct {
	client GitClient
	mu     sync.Mutex
}

func NewGit(client GitClient) *Git { return &Git{client: client} }

func (g *Git) WorkspaceMenu(ctx context.Context, path string, directory bool) (domain.GitWorkspaceMenu, error) {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	return g.client.WorkspaceMenu(ctx, path, directory)
}

func (g *Git) WorkspaceFiles(ctx context.Context, paths []string) ([]domain.GitWorkspaceGroup, error) {
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	return g.client.WorkspaceFiles(ctx, paths)
}

func (g *Git) RunWorkspace(ctx context.Context, path string, directory bool, repo, action string) error {
	_, err := g.writeWorkspace(ctx, func(ctx context.Context) (int, error) {
		return 0, g.client.RunWorkspace(ctx, path, directory, repo, action)
	})
	return err
}

func (g *Git) RunWorkspaceFiles(ctx context.Context, paths []string, repo, action string) (int, error) {
	return g.writeWorkspace(ctx, func(ctx context.Context) (int, error) {
		return g.client.RunWorkspaceFiles(ctx, paths, repo, action)
	})
}

func (g *Git) writeWorkspace(ctx context.Context, run func(context.Context) (int, error)) (int, error) {
	if !g.mu.TryLock() {
		return 0, errors.New("другая операция Git ещё выполняется")
	}
	defer g.mu.Unlock()
	ctx, cancel := context.WithTimeout(ctx, 5*time.Minute)
	defer cancel()
	return run(ctx)
}

func (g *Git) Inspect(ctx context.Context, file string, full bool) (domain.GitInfo, error) {
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	info, err := g.client.Inspect(ctx, file, full)
	if err == nil && info.Root != "" && !full {
		info.Dirty = g.client.Dirty(ctx, info.Root)
	}
	return info, err
}

// Snapshot обслуживает одновременно дерево, вкладки и индикатор всего репозитория.
func (g *Git) Snapshot(ctx context.Context, root string) (domain.GitSnapshot, error) {
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	var result domain.GitSnapshot
	info, err := g.client.Inspect(ctx, filepath.Join(root, ".git"), false)
	if err != nil || info.Root != root {
		return result, err
	}
	changes, dirty, err := g.client.BackgroundStatus(ctx, root)
	if err != nil {
		return result, err
	}
	info.Dirty = dirty
	for _, change := range changes {
		if change.Status == "!!" || !strings.HasSuffix(change.Path, "/") {
			result.Changes = append(result.Changes, change)
		}
	}
	result.Info = info
	return result, nil
}

func (g *Git) WorkspaceStatus(ctx context.Context, dir string) ([]domain.GitChange, error) {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	return g.client.WorkspaceStatus(ctx, dir)
}

func (g *Git) LineBase(ctx context.Context, file string) (*domain.GitLineBase, error) {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	return g.client.LineBase(ctx, file)
}

func (g *Git) Changes(ctx context.Context, file string) ([]domain.GitChange, error) {
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	info, err := g.client.Inspect(ctx, file, false)
	if err != nil {
		return nil, err
	}
	if info.Root == "" {
		return nil, errors.New("репозиторий не найден")
	}
	return g.client.Changes(ctx, info.Root)
}

func (g *Git) Run(ctx context.Context, q domain.GitRequest) (string, error) {
	// Предпросмотр по смене поля не должен блокировать нажатие Push или Commit.
	if q.Action != "abortPreview" && q.Action != "diff" && q.Action != "outgoing" && q.Action != "mergePreview" && q.Action != "ignored" && q.Action != "conflict" {
		if !g.mu.TryLock() {
			return "", errors.New("другая операция Git ещё выполняется")
		}
		defer g.mu.Unlock()
	}
	ctx, cancel := context.WithTimeout(ctx, 5*time.Minute)
	defer cancel()
	if q.Action != "clone" {
		// Данные формы могли устареть после переключения в терминале.
		info, err := g.client.Inspect(ctx, q.File, false)
		if err != nil {
			return "", err
		}
		if info.Root == "" || q.Root != info.Root || q.Head != info.Head || q.Branch != info.Branch {
			return "", errors.New("репозиторий или HEAD изменился, откройте окно Git заново")
		}
	}
	return g.client.Execute(ctx, q)
}

func (g *Git) FileHistory(ctx context.Context, file, head string, offset int) (domain.GitHistory, error) {
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	return g.client.FileHistory(ctx, file, head, offset)
}

func (g *Git) FileTimeline(ctx context.Context, file, head string) ([]domain.GitRevision, error) {
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	return g.client.FileTimeline(ctx, file, head)
}

func (g *Git) FileVersion(ctx context.Context, file, head string, offset int) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	return g.client.FileVersion(ctx, file, head, offset)
}

func (g *Git) Blame(ctx context.Context, file, head string) ([]domain.GitAttribution, error) {
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	return g.client.Blame(ctx, file, head)
}
