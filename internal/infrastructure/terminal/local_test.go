package terminal

import (
	"encoding/base64"
	"errors"
	"os"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"

	"stroka/internal/usecase"
)

func TestShellSelection(t *testing.T) {
	for _, tc := range []struct{ os, env, available, want string }{{"linux", "/bin/bash", "/bin/bash", "/bin/bash"}, {"darwin", "", "", "/bin/zsh"}, {"linux", "relative", "", "/bin/sh"}, {"windows", "", "pwsh.exe", "pwsh.exe"}, {"windows", "", "powershell.exe", "powershell.exe"}, {"windows", "C:\\Windows\\cmd.exe", "", "C:\\Windows\\cmd.exe"}} {
		t.Run(tc.os+tc.want, func(t *testing.T) {
			got, _ := shellFor(tc.os, func(key string) string { return tc.env }, func(path string) (string, error) {
				if path == tc.available {
					return path, nil
				}
				return "", errors.New("нет")
			})
			if got != tc.want {
				t.Fatalf("%s != %s", got, tc.want)
			}
		})
	}
}

// Реальная оболочка проверяет PTY, каталог, UTF-8, изменение геометрии и Ctrl+C.
func TestRealTerminal(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("Unix-команды; выбор Windows-оболочки проверяется отдельно")
	}
	t.Setenv("SHELL", "/bin/sh")
	dir := t.TempDir()
	manager := usecase.NewTerminals(Local{})
	defer manager.Shutdown()
	first, err := manager.Open(dir, 80, 24)
	if err != nil {
		t.Fatal(err)
	}
	if err = manager.Close(first.ID); err == nil {
		t.Fatal("Последняя вкладка закрыта")
	}
	second, err := manager.Open(dir, 90, 10)
	if err != nil {
		t.Fatal(err)
	}
	if err = manager.Resize(first.ID, 101, 12); err != nil {
		t.Fatal(err)
	}
	waitText := func(id int, want string) string {
		t.Helper()
		deadline := time.Now().Add(5 * time.Second)
		var text string
		for time.Now().Before(deadline) {
			out, e := manager.Poll(id)
			if e != nil {
				t.Fatal(e)
			}
			data, e := base64.StdEncoding.DecodeString(out.Data)
			if e != nil {
				t.Fatal(e)
			}
			text += string(data)
			if strings.Contains(text, want) {
				return text
			}
			time.Sleep(10 * time.Millisecond)
		}
		t.Fatalf("Нет %q в %q", want, text)
		return ""
	}
	if err = manager.Write(first.ID, "printf '\\320\\237\\321\\200\\320\\270\\320\\262\\320\\265\\321\\202\\n'; pwd; stty size\r"); err != nil {
		t.Fatal(err)
	}
	output := waitText(first.ID, "12 101")
	if !strings.Contains(output, "Привет") || !strings.Contains(output, dir) {
		t.Fatalf("Нет UTF-8 или каталога: %q", output)
	}
	if err = manager.Write(second.ID, "printf 'READY\\n'; sleep 20\r"); err != nil {
		t.Fatal(err)
	}
	waitText(second.ID, "READY")
	time.Sleep(100 * time.Millisecond)
	if err = manager.Write(second.ID, "\x03"); err != nil {
		t.Fatal(err)
	}
	if err = manager.Write(second.ID, "printf '\\101\\106\\124\\105\\122\\137\\111\\116\\124\\105\\122\\122\\125\\120\\124\\n'\r"); err != nil {
		t.Fatal(err)
	}
	waitText(second.ID, "AFTER_INTERRUPT")
	var wg sync.WaitGroup
	for i := 0; i < 4; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for j := 0; j < 8; j++ {
				_, _ = manager.Poll(first.ID)
				_ = manager.Resize(first.ID, 90+j, 12)
			}
		}()
	}
	wg.Wait()
	if err = manager.Close(second.ID); err != nil {
		t.Fatal(err)
	}
	if _, err = manager.Poll(second.ID); err == nil {
		t.Fatal("Закрытая сессия существует")
	}
	if err = manager.Write(first.ID, "exit\r"); err != nil {
		t.Fatal(err)
	}
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		out, _ := manager.Poll(first.ID)
		if out.Exited {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("Не получен выход оболочки")
}
func TestStartFailure(t *testing.T) {
	_, _, err := (Local{}).Start("/path/not/existing/stroka", 80, 24)
	if !os.IsNotExist(err) {
		t.Fatalf("%v", err)
	}
}

func TestShutdownRunningCommand(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("Команда sleep относится к Unix")
	}
	t.Setenv("SHELL", "/bin/sh")
	manager := usecase.NewTerminals(Local{})
	if _, err := manager.Open(t.TempDir(), 1, 24); err == nil {
		t.Fatal("Принят неверный размер")
	}
	first, err := manager.Open(t.TempDir(), 80, 24)
	if err != nil {
		t.Fatal(err)
	}
	if err = manager.Write(first.ID, "sleep 60\r"); err != nil {
		t.Fatal(err)
	}
	time.Sleep(100 * time.Millisecond)
	done := make(chan struct{})
	go func() { manager.Shutdown(); close(done) }()
	select {
	case <-done:
	case <-time.After(3 * time.Second):
		t.Fatal("Завис выход с активной командой")
	}
	if _, err = manager.Open(t.TempDir(), 80, 24); err == nil {
		t.Fatal("Открыт терминал после Shutdown")
	}
	manager.Shutdown()
}
