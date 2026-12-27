package terminal

import (
	"fmt"
	"os"
	"path/filepath"
	"sync"

	pty "github.com/aymanbagabas/go-pty"
	"stroka/internal/usecase"
)

type Local struct{}
type process struct {
	pty.Pty
	cmd     *pty.Cmd
	mu      sync.Mutex
	closed  bool
	once    sync.Once
	waited  chan struct{}
	waitErr error
}

func (Local) Start(directory string, cols, rows int) (usecase.TerminalProcess, string, error) {
	shell, args := systemShell()
	if directory == "" {
		directory, _ = os.UserHomeDir()
	}
	if !filepath.IsAbs(directory) {
		return nil, "", fmt.Errorf("Нужен абсолютный каталог терминала")
	}
	info, err := os.Stat(directory)
	if err != nil {
		return nil, "", err
	}
	if !info.IsDir() {
		return nil, "", fmt.Errorf("Путь терминала не является каталогом")
	}
	pt, err := pty.New()
	if err != nil {
		return nil, "", err
	}
	if err = pt.Resize(cols, rows); err != nil {
		_ = pt.Close()
		return nil, "", err
	}
	cmd := pt.Command(shell, args...)
	cmd.Dir = directory
	cmd.Env = append(os.Environ(), "TERM=xterm-256color", "COLORTERM=truecolor")
	if err = cmd.Start(); err != nil {
		_ = pt.Close()
		return nil, "", err
	}
	afterStart(pt)
	p := &process{Pty: pt, cmd: cmd, waited: make(chan struct{})}
	go func() { p.waitErr = cmd.Wait(); close(p.waited); afterWait(p) }()
	return p, filepath.Base(shell), nil
}
func (p *process) PID() int    { return p.cmd.Process.Pid }
func (p *process) Wait() error { <-p.waited; return p.waitErr }
func (p *process) Resize(cols, rows int) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.closed {
		return os.ErrClosed
	}
	return p.Pty.Resize(cols, rows)
}
func (p *process) Close() error {
	p.once.Do(func() {
		// Завершаем foreground-команду и оболочку до закрытия управляющего терминала.
		stopProcess(p)
		p.mu.Lock()
		p.closed = true
		_ = p.Pty.Close()
		p.mu.Unlock()
	})
	return nil
}
