//go:build cgo && (darwin || linux)

package microphone

import (
	"context"
	"testing"
	"time"

	"github.com/gen2brain/malgo"
)

// Список с единственным тестовым драйвером исключает доступ к микрофону.
func TestVirtualDevice(t *testing.T) {
	testCapture(t, func(ctx context.Context, write func([]byte), fail func(error)) (func() error, error) {
		return openDevice(ctx, write, fail, []malgo.Backend{malgo.BackendNull})
	}, nil)
}

func testCapture(t *testing.T, open opener, disconnect func()) {
	t.Helper()
	blocks := make(chan int, 8)
	failures := make(chan error, 1)
	stop, err := start(t.Context(), func(data []byte) {
		select {
		case blocks <- len(data):
		default:
		}
	}, func(err error) { failures <- err }, open)
	if err != nil {
		t.Fatal(err)
	}
	defer stop()
	timeout := time.After(5 * time.Second)
	for range 3 {
		select {
		case n := <-blocks:
			if n <= 0 || n%frameBytes != 0 {
				t.Fatalf("неполный отсчёт PCM 16 кГц, получено %d байт", n)
			}
		case err := <-failures:
			t.Fatal(err)
		case <-timeout:
			t.Fatal("не получен PCM от виртуального устройства")
		}
	}
	if disconnect != nil {
		disconnect()
		select {
		case <-failures:
		case <-time.After(2*idleInterval + time.Second):
			t.Fatal("не получен сигнал об отключении сервера")
		}
		if stop() == nil {
			t.Fatal("не получена ошибка после обрыва")
		}
		return
	}
	if err = stop(); err != nil {
		t.Fatal(err)
	}
}
