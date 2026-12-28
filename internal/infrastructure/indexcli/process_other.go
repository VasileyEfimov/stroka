//go:build !windows

package indexcli

import "os/exec"

func hideWindow(*exec.Cmd) {}
