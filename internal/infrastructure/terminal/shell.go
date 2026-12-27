package terminal

import (
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
)

// shellFor выбирает нативную оболочку ОС без запуска командной строки через посредника.
func shellFor(platform string, getenv func(string) string, lookup func(string) (string, error)) (string, []string) {
	if platform == "windows" {
		for _, name := range []string{"pwsh.exe", "powershell.exe"} {
			if path, err := lookup(name); err == nil {
				return path, []string{"-NoLogo"}
			}
		}
		if path := getenv("COMSPEC"); path != "" {
			return path, nil
		}
		return "cmd.exe", nil
	}
	if path := getenv("SHELL"); filepath.IsAbs(path) {
		if _, err := lookup(path); err == nil {
			return path, []string{"-i"}
		}
	}
	if platform == "darwin" {
		return "/bin/zsh", []string{"-i"}
	}
	return "/bin/sh", []string{"-i"}
}
func systemShell() (string, []string) { return shellFor(runtime.GOOS, os.Getenv, exec.LookPath) }
