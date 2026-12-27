package terminal

import (
	pty "github.com/aymanbagabas/go-pty"
	"os/exec"
	"strconv"
	"syscall"
)

func afterStart(pt pty.Pty) {}

// ConPTY закрывается после выхода процесса, чтобы разбудить читателя его pipe.
func afterWait(p *process) { _ = p.Close() }
func stopProcess(p *process) {
	select {
	case <-p.waited:
		return
	default:
	}
	cmd := exec.Command("taskkill.exe", "/PID", strconv.Itoa(p.cmd.Process.Pid), "/T", "/F")
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
	_ = cmd.Run()
	_ = p.cmd.Process.Kill()
}
