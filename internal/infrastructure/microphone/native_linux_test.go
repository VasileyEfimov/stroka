//go:build linux && cgo

package microphone

import (
	"os"
	"os/exec"
	"path/filepath"
	"testing"
	"time"
)

// Временный сервер запускается без штатного сценария и обнаружения
// оборудования. Явно выбираем его сокет, тестовый источник и один драйвер.
func TestPrivatePulseAudio(t *testing.T) {
	if os.Getenv("STROKA_TEST_PULSEAUDIO") != "1" {
		t.Skip("для отдельного сервера нужен STROKA_TEST_PULSEAUDIO=1")
	}
	dir := t.TempDir()
	socket := filepath.Join(dir, "pulse")
	t.Setenv("PULSE_SERVER", "unix:"+socket)
	t.Setenv("PULSE_SOURCE", "stroka_test")
	t.Setenv("PULSE_CLIENTCONFIG", os.DevNull)
	t.Setenv("HOME", dir)
	server := exec.CommandContext(t.Context(), "pulseaudio", "-n", "--daemonize=no", "--use-pid-file=no", "--exit-idle-time=-1",
		"--disable-shm", "--fail=yes", "--disallow-module-loading=yes", "--log-target=stderr",
		"-L", "module-null-source source_name=stroka_test rate=48000 channels=2",
		"-L", "module-native-protocol-unix socket="+socket+" auth-anonymous=1 auth-cookie-enabled=0")
	server.Env = []string{"HOME=" + dir, "PULSE_RUNTIME_PATH=" + dir, "PULSE_STATE_PATH=" + dir, "XDG_RUNTIME_DIR=" + dir, "DBUS_SESSION_BUS_ADDRESS=unix:path=" + dir + "/dbus", "DBUS_SYSTEM_BUS_ADDRESS=unix:path=" + dir + "/dbus"}
	server.Stderr = os.Stderr
	if err := server.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() { server.Process.Kill(); server.Wait() }()
	timeout := time.Now().Add(4 * time.Second)
	for {
		if info, err := os.Stat(socket); err == nil && info.Mode()&os.ModeSocket != 0 {
			break
		}
		if time.Now().After(timeout) {
			t.Fatal("не запустился изолированный PulseAudio")
		}
		time.Sleep(20 * time.Millisecond)
	}
	testCapture(t, openPulse, nil)
	testCapture(t, openPulse, func() {
		if err := server.Process.Kill(); err != nil {
			t.Fatal(err)
		}
	})
}
