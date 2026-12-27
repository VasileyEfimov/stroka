package voice

import (
	"bytes"
	"context"
	"errors"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"
)

func TestRecordingAndLevel(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var write func([]byte)
		var device context.Context
		var levels []float64
		var pcm []byte
		var progress string
		var stops int
		m := New(func(ctx context.Context, w func([]byte), _ func(error)) (func() error, error) {
			device, write = ctx, w
			return func() error {
				if ctx.Err() != nil {
					t.Error("контекст закрыт до штатной остановки устройства")
				}
				stops++
				return nil
			}, nil
		}, func(ctx context.Context, data []byte, report func(string)) (string, error) {
			if stops != 1 || device.Err() == nil || ctx.Err() != nil {
				t.Fatal("устройство не освобождено или распознавание уже отменено")
			}
			report("Подготовка")
			pcm = data
			if !bytes.Equal(data, []byte{0, 0x80, 0, 8}) {
				t.Fatal("запись изменилась после повторного использования буфера")
			}
			return "  готово  ", nil
		}, func(id, state, message string) {
			if id != "a" || state != "progress" {
				t.Error(id, state)
			}
			progress = message
		}, func(id string, level float64) {
			if id != "a" {
				t.Error(id)
			}
			levels = append(levels, level)
		})
		defer m.Shutdown()
		if err := m.Start("a"); err != nil {
			t.Fatal(err)
		}
		if m.Start("b") == nil || m.Start("a") == nil {
			t.Fatal("параллельное открытие микрофона")
		}
		if _, err := m.Finish("чужой"); err == nil {
			t.Fatal("завершили чужую запись")
		}
		_ = m.Cancel("other")
		data := []byte{0, 0x80}
		write(data)
		clear(data)
		time.Sleep(75 * time.Millisecond)
		write([]byte{0, 8})
		time.Sleep(time.Second)
		synctest.Wait()
		if len(levels) != 21 || levels[0] != 1 || levels[1] <= 0 || levels[1] >= 1 || levels[2] != 0 {
			t.Fatal(levels)
		}
		if pcm != nil || progress != "" || device.Err() != nil {
			t.Fatal("расшифровка до отправки")
		}
		if text, err := m.Finish("a"); err != nil || text != "готово" || progress != "Подготовка" {
			t.Fatal(text, err, progress)
		}
		if !bytes.Equal(pcm, make([]byte, 4)) {
			t.Fatal("память не очищена после распознавания")
		}
	})
}

func TestRecordingLimit(t *testing.T) {
	for _, mode := range []string{"объём", "таймер"} {
		t.Run(mode, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				var stops, ready, size int
				stopped := make(chan struct{})
				m := New(func(_ context.Context, write func([]byte), _ func(error)) (func() error, error) {
					write([]byte{0, 4})
					if mode == "объём" {
						write(make([]byte, maxBytes+8))
						write([]byte{0, 5})
					}
					return func() error { stops++; close(stopped); return nil }, nil
				}, func(_ context.Context, pcm []byte, _ func(string)) (string, error) {
					size = len(pcm)
					return "готово", nil
				}, func(id, state, message string) {
					if id != "a" || state != "ready" || message != "" || stops != 1 {
						t.Error(id, state, message, stops)
					}
					ready++
				}, nil)
				defer m.Shutdown()
				if err := m.Start("a"); err != nil {
					t.Fatal(err)
				}
				expected := maxBytes
				if mode == "таймер" {
					expected = 2
					time.Sleep(119 * time.Second)
					select {
					case <-stopped:
						t.Fatal("преждевременная остановка")
					default:
					}
					time.Sleep(time.Second)
				}
				synctest.Wait()
				if stops != 1 || ready != 1 || size != 0 || m.Start("b") == nil {
					t.Fatal(stops, ready, size)
				}
				if _, err := m.Finish("a"); err != nil || size != expected || stops != 1 {
					t.Fatal(err, size, stops)
				}
			})
		})
	}
}

func TestSilenceAndEmptyText(t *testing.T) {
	var calls int
	var frame []byte
	m := New(func(_ context.Context, write func([]byte), _ func(error)) (func() error, error) {
		write(frame)
		return func() error { return nil }, nil
	}, func(context.Context, []byte, func(string)) (string, error) {
		calls++
		return "  \n", nil
	}, nil, nil)
	defer m.Shutdown()
	for id, input := range map[string][]byte{"empty": nil, "zero": make([]byte, 32000), "noise": {1, 0, 0xff, 0xff}} {
		frame = input
		if err := m.Start(id); err != nil {
			t.Fatal(err)
		}
		if text, err := m.Finish(id); err != errSilent || text != "" || calls != 0 {
			t.Fatal(id, text, err, calls)
		}
	}
	frame = []byte{0, 10}
	if err := m.Start("speech"); err != nil {
		t.Fatal(err)
	}
	if text, err := m.Finish("speech"); err == nil || text != "" || calls != 1 {
		t.Fatal(text, err, calls)
	}
}

func TestDeviceErrors(t *testing.T) {
	for _, mode := range []string{"open", "fail", "stop"} {
		t.Run(mode, func(t *testing.T) {
			private := errors.New("private")
			event := make(chan string, 1)
			m := New(func(_ context.Context, write func([]byte), fail func(error)) (func() error, error) {
				if mode == "open" {
					return nil, private
				}
				write([]byte{0, 10})
				if mode == "fail" {
					fail(private)
					fail(private)
				}
				return func() error {
					if mode == "stop" {
						return private
					}
					return nil
				}, nil
			}, nil, func(_ string, state, message string) {
				if state != "error" {
					t.Error(state)
				}
				event <- message
			}, nil)
			defer m.Shutdown()
			err := m.Start("a")
			if mode == "open" {
				if err != errOpen {
					t.Fatal(err)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			if mode == "stop" {
				if text, err := m.Finish("a"); text != "" || err != errCapture {
					t.Fatal(text, err)
				}
			}
			if msg := <-event; msg != errCapture.Error() || strings.Contains(msg, "private") {
				t.Fatal(msg)
			}
		})
	}
}

func TestCancelWhileOpening(t *testing.T) {
	entered, permit := make(chan struct{}), make(chan struct{})
	var stopped bool
	m := New(func(ctx context.Context, _ func([]byte), _ func(error)) (func() error, error) {
		close(entered)
		<-ctx.Done()
		<-permit
		return func() error { stopped = true; return nil }, nil
	}, nil, nil, nil)
	defer m.Shutdown()
	for _, id := range []string{"", " ", "абв", "a\x00b", strings.Repeat("x", 129)} {
		if m.Start(id) == nil {
			t.Fatal("принят некорректный ID")
		}
	}
	_ = m.Cancel("early")
	if !errors.Is(m.Start("early"), context.Canceled) {
		t.Fatal("ранняя отмена не учтена")
	}
	started := make(chan error)
	go func() { started <- m.Start("a") }()
	<-entered
	_ = m.Cancel("a")
	_ = m.Cancel("a")
	close(permit)
	if !errors.Is(<-started, context.Canceled) || !stopped {
		t.Fatal("устройство осталось открытым")
	}
}

func TestCancelDuringStop(t *testing.T) {
	stopping := make(chan struct{})
	m := New(func(ctx context.Context, write func([]byte), _ func(error)) (func() error, error) {
		write([]byte{0, 4})
		return func() error {
			close(stopping)
			<-ctx.Done()
			// Последний буфер может прийти до возврата из Stop.
			write([]byte{0, 8})
			return nil
		}, nil
	}, func(context.Context, []byte, func(string)) (string, error) {
		t.Error("распознавание после отмены")
		return "", nil
	}, nil, nil)
	defer m.Shutdown()
	if err := m.Start("a"); err != nil {
		t.Fatal(err)
	}
	done := make(chan error)
	go func() {
		_, err := m.Finish("a")
		done <- err
	}()
	<-stopping
	if err := m.Cancel("a"); err != nil {
		t.Fatal(err)
	}
	if err := <-done; !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
}

func TestCancelWhileTranscribing(t *testing.T) {
	entered, release := make(chan struct{}), make(chan struct{})
	m := New(func(_ context.Context, write func([]byte), _ func(error)) (func() error, error) {
		write([]byte{0, 10})
		return func() error { return nil }, nil
	}, func(ctx context.Context, pcm []byte, report func(string)) (string, error) {
		close(entered)
		<-ctx.Done()
		<-release
		if pcm[1] != 10 {
			t.Error("стёрт используемый буфер")
		}
		report("поздно")
		return "лишнее", nil
	}, func(string, string, string) { t.Error("позднее событие") }, nil)
	done := make(chan struct{})
	if err := m.Start("a"); err != nil {
		t.Fatal(err)
	}
	go func() {
		defer close(done)
		if text, err := m.Finish("a"); text != "" || !errors.Is(err, context.Canceled) {
			t.Error(text, err)
		}
	}()
	<-entered
	if _, err := m.Finish("a"); err == nil {
		t.Fatal("повторная отправка")
	}
	_ = m.Cancel("a")
	if err := m.Start("b"); err != nil {
		t.Fatal(err)
	}
	close(release)
	<-done
	_ = m.Cancel("a")
	if m.Start("c") == nil {
		t.Fatal("поздний ответ закрыл новую сессию")
	}
	var wg sync.WaitGroup
	for range 8 {
		wg.Go(func() { _ = m.Cancel("b") })
	}
	wg.Go(m.Shutdown)
	wg.Wait()
	m.Shutdown()
	if m.Start("d") == nil {
		t.Fatal("включение после закрытия")
	}
}
