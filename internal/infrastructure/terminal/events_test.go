package terminal

import (
	"encoding/base64"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"stroka/internal/usecase"
)

func TestTerminalEventsInteractiveGit(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("команды Unix")
	}
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("нет Git")
	}
	dir := t.TempDir()
	t.Setenv("HOME", t.TempDir())
	t.Setenv("GIT_CONFIG_GLOBAL", os.DevNull)
	t.Setenv("GIT_CONFIG_NOSYSTEM", "1")
	t.Setenv("SHELL", "/bin/sh")
	t.Setenv("LC_ALL", "C")
	for _, key := range []string{"GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_DIR", "GIT_COMMON_DIR"} {
		t.Setenv(key, "")
		os.Unsetenv(key)
	}
	git := func(args ...string) string {
		cmd := exec.Command("git", append([]string{"-c", "user.name=Test", "-c", "user.email=t@localhost"}, args...)...)
		cmd.Dir = dir
		output, err := cmd.CombinedOutput()
		if err != nil {
			t.Fatalf("%v: %s %v", args, output, err)
		}
		return string(output)
	}
	git("init")
	file := filepath.Join(dir, "a")
	if err := os.WriteFile(file, []byte("old\n"), 0600); err != nil {
		t.Fatal(err)
	}
	git("add", "a")
	git("commit", "-m", "old")
	if err := os.WriteFile(file, []byte("new\n"), 0600); err != nil {
		t.Fatal(err)
	}
	m := usecase.NewTerminals(Local{})
	defer m.Shutdown()
	ready := make(chan int, 32)
	m.OnReady(func(id int) { ready <- id })
	tab, err := m.Open(dir, 88, 22)
	if err != nil {
		t.Fatal(err)
	}
	if err = m.Resize(tab.ID, 101, 28); err != nil {
		t.Fatal(err)
	}
	send := func(data string) {
		if err := m.Write(tab.ID, data); err != nil {
			t.Fatal(err)
		}
	}
	read := func(until string) string {
		t.Helper()
		var b strings.Builder
		timeout := time.After(12 * time.Second)
		for {
			select {
			case id := <-ready:
				if id != tab.ID {
					t.Fatal("неверная вкладка")
				}
				out, err := m.Poll(id)
				if err != nil {
					t.Fatal(err)
				}
				data, err := base64.StdEncoding.DecodeString(out.Data)
				if err != nil {
					t.Fatal(err)
				}
				if len(data) > 64<<10 || out.More && out.Exited {
					t.Fatal("некорректная порция вывода")
				}
				if out.More {
					ready <- id
				}
				b.Write(data)
				if out.Exited || until != "" && strings.Contains(b.String(), until) {
					return b.String()
				}
			case <-timeout:
				t.Fatalf("нет %q, начало %q", until, b.String()[:min(200, b.Len())])
			}
		}
	}
	send("stty size; git add -p a\r")
	if !strings.Contains(read("Stage this hunk"), "28 101") {
		t.Fatal("размер терминала")
	}
	send("y\r")
	send("printf 'STAGED%s\\n' OK\r")
	read("STAGEDOK")
	if git("show", ":a") != "new\n" {
		t.Fatal("индекс не обновлён")
	}
	// Приостановка получателя заполняет буфер (1 МиБ). Проверяем каждый байт
	// и хвост до завершения без контрольных опросов между уведомлениями.
	send("awk 'BEGIN {for(i=0;i<100000;i++)printf \"abcdefghijklmno\";print \"END\"}'; exit\r")
	time.Sleep(150 * time.Millisecond)
	data := read("")
	if !strings.Contains(data, strings.Repeat("abcdefghijklmno", 100000)+"END") {
		t.Fatalf("потерян вывод, получено %d", len(data))
	}
}
