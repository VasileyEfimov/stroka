package acp

import (
	"errors"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
)

func command(path string, args []string) (*exec.Cmd, error) {
	cmd := exec.Command(path, args...)
	// npm устанавливает в Windows обёртки .cmd. В командную строку попадают
	// только проверенный путь и фиксированные флаги, сообщения идут по stdin.
	if ext := strings.ToLower(filepath.Ext(path)); ext == ".cmd" || ext == ".bat" {
		if strings.ContainsAny(path, "&|<>^%!\r\n\"") {
			return nil, errors.New("Недопустимый путь к клиенту")
		}
		cmd = exec.Command("cmd.exe", append([]string{"/d", "/v:off", "/c", path}, args...)...)
	}
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
	return cmd, nil
}

func kill(cmd *exec.Cmd) {
	task := exec.Command("taskkill.exe", "/PID", strconv.Itoa(cmd.Process.Pid), "/T", "/F")
	task.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
	_ = task.Run()
	_ = cmd.Process.Kill()
}
