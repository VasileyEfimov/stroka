//go:build !windows

package terminal

import (
	pty "github.com/aymanbagabas/go-pty"
	"golang.org/x/sys/unix"
)

func afterStart(pt pty.Pty) {
	if u, ok := pt.(pty.UnixPty); ok {
		_ = u.Slave().Close()
	}
}
func afterWait(p *process) {}
func stopProcess(p *process) {
	select {
	case <-p.waited:
		return
	default:
	}
	if u, ok := p.Pty.(pty.UnixPty); ok {
		_ = u.Control(func(fd uintptr) {
			if group, err := unix.IoctlGetInt(int(fd), unix.TIOCGPGRP); err == nil && group > 0 {
				_ = unix.Kill(-group, unix.SIGKILL)
			}
		})
	}
	_ = unix.Kill(-p.cmd.Process.Pid, unix.SIGKILL)
}
