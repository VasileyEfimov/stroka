package microphone

import (
	"context"
	"errors"
	"sync"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"
)

func TestNoStartAfterCancel(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	stop, err := Start(ctx, func([]byte) { t.Error("неожиданный звук") }, func(error) { t.Error("неожиданный обрыв") })
	if stop != nil || !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
	if stop, err = Start(t.Context(), nil, nil); stop != nil || err == nil {
		t.Fatal("запись без обработчиков")
	}
}

func TestCancelWhileOpening(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	var closed bool
	open := func(_ context.Context, write func([]byte), _ func(error)) (func() error, error) {
		cancel()
		write([]byte{0, 0})
		return func() error { closed = true; return nil }, nil
	}
	stop, err := start(ctx, func([]byte) { t.Error("запись после отмены") }, func(error) { t.Error("ошибка при отмене") }, open)
	if stop != nil || !errors.Is(err, context.Canceled) || !closed {
		t.Fatal("устройство не закрыто после отмены", err)
	}
}

func TestStopJoinsAndReleasesOnce(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var send func([]byte)
		var frames, closed, stopped atomic.Int32
		gate := make(chan struct{})
		open := func(_ context.Context, write func([]byte), fail func(error)) (func() error, error) {
			send = write
			return func() error {
				closed.Add(1)
				<-gate
				write([]byte{0, 0})
				fail(interrupted) // штатная остановка драйвера
				return nil
			}, nil
		}
		stop, err := start(t.Context(), func(p []byte) { frames.Add(int32(len(p) / 2)) }, func(error) { t.Error("ошибка при остановке") }, open)
		if err != nil {
			t.Fatal(err)
		}
		send([]byte{0, 0, 0, 0})
		var group sync.WaitGroup
		for range 4 {
			group.Go(func() {
				if err := stop(); err != nil {
					t.Error(err)
				}
				stopped.Add(1)
			})
		}
		synctest.Wait()
		if closed.Load() != 1 || stopped.Load() != 0 {
			t.Fatal("остановка не дождалась освобождения устройства")
		}
		close(gate)
		group.Wait()
		send([]byte{0, 0})
		if frames.Load() != 3 || stopped.Load() != 4 || closed.Load() != 1 {
			t.Fatal("неверное число записей или закрытий")
		}
	})
}

func TestStreamLoss(t *testing.T) {
	for _, mode := range []string{"отмена", "потеря устройства", "нет буферов", "неполный отсчёт"} {
		t.Run(mode, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				ctx, cancel := context.WithCancel(t.Context())
				defer cancel()
				var send func([]byte)
				var lost func(error)
				var calls atomic.Int32
				closed := make(chan struct{})
				open := func(_ context.Context, write func([]byte), fail func(error)) (func() error, error) {
					send, lost = write, fail
					return func() error { close(closed); return nil }, nil
				}
				stop, err := start(ctx, func([]byte) {}, func(err error) {
					calls.Add(1)
					if !errors.Is(err, interrupted) {
						t.Error(err)
					}
				}, open)
				if err != nil {
					t.Fatal(err)
				}
				for range 2 {
					send([]byte{0, 0})
					time.Sleep(idleInterval + time.Millisecond)
					synctest.Wait()
					if calls.Load() != 0 {
						t.Fatal("тишина ошибочно принята за обрыв")
					}
				}
				switch mode {
				case "отмена":
					cancel()
				case "потеря устройства":
					lost(interrupted)
					lost(interrupted)
				case "нет буферов":
					time.Sleep(idleInterval + time.Millisecond)
				case "неполный отсчёт":
					send([]byte{0})
				}
				<-closed
				err = stop()
				if mode == "отмена" {
					if err != nil || calls.Load() != 0 {
						t.Fatal("при отмене не должно быть ошибки", err)
					}
				} else if !errors.Is(err, interrupted) || calls.Load() != 1 {
					t.Fatal(calls.Load(), err)
				}
			})
		})
	}
}
