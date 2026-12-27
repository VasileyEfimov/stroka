package microphone

import (
	"context"
	"errors"
	"fmt"
	"runtime"
	"sync/atomic"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	winmm         = windows.NewLazySystemDLL("winmm.dll")
	waveOpen      = winmm.NewProc("waveInOpen")
	wavePrepare   = winmm.NewProc("waveInPrepareHeader")
	waveAdd       = winmm.NewProc("waveInAddBuffer")
	waveStart     = winmm.NewProc("waveInStart")
	waveReset     = winmm.NewProc("waveInReset")
	waveUnprepare = winmm.NewProc("waveInUnprepareHeader")
	waveClose     = winmm.NewProc("waveInClose")
)

const (
	waveMapper    = 0xffffffff
	callbackEvent = 0x50000
	waveDone      = 1
)

// Порядок и разрядность полей соответствуют WAVEFORMATEX и WAVEHDR.
type waveFormat struct {
	format, channels       uint16
	rate, bytesPerSecond   uint32
	alignment, bits, extra uint16
}

type waveHeader struct {
	data           uintptr
	size, recorded uint32
	user           uintptr
	flags, loops   uint32
	next, reserved uintptr
}

type waveBuffer struct {
	header  waveHeader
	samples [blockFrames * frameBytes]byte
}

type waveInput struct {
	event          windows.Handle
	device         uintptr
	buffers        [8]waveBuffer
	pin            runtime.Pinner
	prepared, next int
	stopping       atomic.Bool
}

func waveError(code uintptr) error {
	if code == 0 {
		return nil
	}
	return fmt.Errorf("ошибка микрофона WinMM, код %d", code)
}

func (w *waveInput) headerCall(proc *windows.LazyProc, index int) error {
	h := &w.buffers[index].header
	result, _, _ := proc.Call(w.device, uintptr(unsafe.Pointer(h)), unsafe.Sizeof(*h))
	return waveError(result)
}

func openNative(ctx context.Context, write func([]byte), fail func(error)) (func() error, error) {
	if err := winmm.Load(); err != nil {
		return nil, err
	}
	event, err := windows.CreateEvent(nil, 0, 0, nil)
	if err != nil {
		return nil, err
	}
	w := &waveInput{event: event}
	format := waveFormat{format: 1, channels: 1, rate: sampleRate, bytesPerSecond: sampleRate * frameBytes, alignment: frameBytes, bits: 16}
	result, _, _ := waveOpen.Call(uintptr(unsafe.Pointer(&w.device)), waveMapper, uintptr(unsafe.Pointer(&format)), uintptr(event), 0, callbackEvent)
	if err = waveError(result); err != nil {
		windows.CloseHandle(event)
		return nil, err
	}
	// Драйвер держит адреса заголовков и данных до waveInReset и
	// waveInUnprepareHeader. Оба массива лежат в одном закреплённом объекте.
	w.pin.Pin(w)
	if err = w.begin(ctx); err != nil {
		return nil, errors.Join(err, w.release(nil))
	}
	done := make(chan struct{})
	go func() {
		defer close(done)
		for !w.stopping.Load() {
			// CALLBACK_EVENT не вызывает Go в потоке драйвера. Одно пробуждение
			// может означать, что готовы несколько последовательных буферов.
			if _, err := windows.WaitForSingleObject(w.event, 250); err != nil {
				fail(err)
				return
			}
			if w.stopping.Load() {
				return
			}
			if err := w.read(write, true); err != nil {
				fail(err)
				return
			}
		}
	}()
	return func() error {
		w.stopping.Store(true)
		windows.SetEvent(w.event)
		<-done
		return w.release(write)
	}, nil
}

func (w *waveInput) begin(ctx context.Context) error {
	for i := range w.buffers {
		b := &w.buffers[i]
		b.header.data = uintptr(unsafe.Pointer(&b.samples[0]))
		b.header.size = uint32(len(b.samples))
		if err := w.headerCall(wavePrepare, i); err != nil {
			return err
		}
		w.prepared++
		if err := w.headerCall(waveAdd, i); err != nil {
			return err
		}
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	result, _, _ := waveStart.Call(w.device)
	return waveError(result)
}

func (w *waveInput) read(write func([]byte), requeue bool) error {
	for range w.buffers {
		b := &w.buffers[w.next]
		if atomic.LoadUint32(&b.header.flags)&waveDone == 0 {
			return nil
		}
		n := b.header.recorded
		if n > uint32(len(b.samples)) || n%frameBytes != 0 || requeue && n == 0 {
			return interrupted
		}
		if n > 0 {
			write(b.samples[:n])
		}
		b.header.recorded = 0
		if requeue {
			if err := w.headerCall(waveAdd, w.next); err != nil {
				return err
			}
		}
		w.next = (w.next + 1) % len(w.buffers)
	}
	return nil
}

func (w *waveInput) release(write func([]byte)) error {
	result, _, _ := waveReset.Call(w.device)
	err := waveError(result)
	if err == nil && write != nil {
		// После сброса забираем также последний неполный фрагмент речи.
		err = w.read(write, false)
	}
	for i := 0; i < w.prepared; i++ {
		err = errors.Join(err, w.headerCall(waveUnprepare, i))
	}
	result, _, _ = waveClose.Call(w.device)
	w.pin.Unpin()
	return errors.Join(err, waveError(result), windows.CloseHandle(w.event))
}
