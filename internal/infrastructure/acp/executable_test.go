//go:build !windows

package acp

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestOpenCodeDesktopPath(t *testing.T) {
	t.Setenv("PATH", "")
	for _, dir := range []string{"bin", "mise/bin"} {
		home := t.TempDir()
		t.Setenv("HOME", home)
		p := filepath.Join(home, ".local", "share", dir, "opencode")
		if err := os.MkdirAll(filepath.Dir(p), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte("#!/bin/sh\n"), 0700); err != nil {
			t.Fatal(err)
		}
		available := Local{}.Available()
		if got := executable("opencode"); got != p || !available["opencode"] || !available["deepseek"] {
			t.Fatal(got, available)
		}
	}
}

func TestOpenCodeRenameProgram(t *testing.T) {
	root := t.TempDir()
	path := filepath.Join(root, "opencode")
	// Проверяем границы аргументов даже для названия с кавычками и символами оболочки.
	if err := os.WriteFile(path, []byte("#!/bin/sh\nprintf '%s\\n' \"$@\" > args\n"), 0700); err != nil {
		t.Fatal(err)
	}
	c := client{executable: path, root: root}
	const title = `План "два" $(exit) & ?`
	if err := c.openCodeChat(t.Context(), "ses_a", "rename", title); err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(filepath.Join(root, "args"))
	if err != nil {
		t.Fatal(err)
	}
	var result struct{ Title string }
	lines := strings.Split(strings.TrimSpace(string(data)), "\n")
	if len(lines) != 7 || strings.Join(lines[:6], " ") != "api PATCH /api/session/ses_a -H Content-Type: application/json -d" || json.Unmarshal([]byte(lines[6]), &result) != nil || result.Title != title {
		t.Fatal(lines)
	}
}
