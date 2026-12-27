//go:build linux && cgo

package microphone

import (
	"context"
	"errors"
	"sync"
	"time"
	"unsafe"

	"github.com/ebitengine/purego"
)

// Асинхронный API libpulse позволяет завершить захват даже при потере
// сервера. Блокирующее чтение и остановка с ожиданием ответа сервера
// в этом случае могут никогда не вернуться.
type pulseAPI struct {
	newLoop                    func() uintptr
	loopAPI                    func(uintptr) uintptr
	iterate                    func(uintptr, int32, uintptr) int32
	freeLoop                   func(uintptr)
	newContext                 func(uintptr, string) uintptr
	connect                    func(uintptr, uintptr, uint32, uintptr) int32
	contextState, contextError func(uintptr) int32
	disconnect, freeContext    func(uintptr)
	newStream                  func(uintptr, string, *pulseSpec, uintptr) uintptr
	record                     func(uintptr, uintptr, *pulseBuffer, uint32) int32
	streamState                func(uintptr) int32
	peek                       func(uintptr, **byte, *uintptr) int32
	drop, stopStream           func(uintptr) int32
	freeStream                 func(uintptr)
}

type pulseSpec struct {
	format, rate uint32
	channels     uint8
}

type pulseBuffer struct {
	maxLength, target, prebuffer, minRequest, fragment uint32
}

var noServer = errors.New("сервер PulseAudio недоступен")

// Библиотека загружается только при первой записи. В системе без
// PulseAudio остаётся возможность открыть системное устройство ALSA.
var loadPulse = sync.OnceValues(func() (*pulseAPI, error) {
	h, err := purego.Dlopen("libpulse.so.0", purego.RTLD_NOW|purego.RTLD_LOCAL)
	if err != nil {
		return nil, noServer
	}
	a := new(pulseAPI)
	purego.RegisterLibFunc(&a.newLoop, h, "pa_mainloop_new")
	purego.RegisterLibFunc(&a.loopAPI, h, "pa_mainloop_get_api")
	purego.RegisterLibFunc(&a.iterate, h, "pa_mainloop_iterate")
	purego.RegisterLibFunc(&a.freeLoop, h, "pa_mainloop_free")
	purego.RegisterLibFunc(&a.newContext, h, "pa_context_new")
	purego.RegisterLibFunc(&a.connect, h, "pa_context_connect")
	purego.RegisterLibFunc(&a.contextState, h, "pa_context_get_state")
	purego.RegisterLibFunc(&a.contextError, h, "pa_context_errno")
	purego.RegisterLibFunc(&a.disconnect, h, "pa_context_disconnect")
	purego.RegisterLibFunc(&a.freeContext, h, "pa_context_unref")
	purego.RegisterLibFunc(&a.newStream, h, "pa_stream_new")
	purego.RegisterLibFunc(&a.record, h, "pa_stream_connect_record")
	purego.RegisterLibFunc(&a.streamState, h, "pa_stream_get_state")
	purego.RegisterLibFunc(&a.peek, h, "pa_stream_peek")
	purego.RegisterLibFunc(&a.drop, h, "pa_stream_drop")
	purego.RegisterLibFunc(&a.stopStream, h, "pa_stream_disconnect")
	purego.RegisterLibFunc(&a.freeStream, h, "pa_stream_unref")
	return a, nil
})

type pulseInput struct {
	*pulseAPI
	loop, server, stream uintptr
}

const (
	pulseReady  = 4 // PA_CONTEXT_READY
	streamReady = 2 // PA_STREAM_READY
	refused     = 6 // PA_ERR_CONNECTIONREFUSED
)

func (p *pulseInput) wait(ctx context.Context, handle uintptr, state func(uintptr) int32, ready int32) error {
	for state(handle) != ready {
		if state(handle) > ready || p.iterate(p.loop, 0, 0) < 0 {
			return interrupted
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(2 * time.Millisecond):
		}
	}
	return ctx.Err()
}

func (p *pulseInput) begin(ctx context.Context) error {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	p.loop = p.newLoop()
	if p.loop == 0 {
		return interrupted
	}
	p.server = p.newContext(p.loopAPI(p.loop), "Stroka")
	if p.server == 0 {
		return interrupted
	}
	// Не запускаем сервер и не обходим отказ в доступе через другой драйвер.
	if p.connect(p.server, 0, 1, 0) < 0 || p.wait(ctx, p.server, p.contextState, pulseReady) != nil {
		if err := ctx.Err(); err != nil {
			return err
		}
		if p.contextError(p.server) == refused {
			return noServer
		}
		return interrupted
	}
	spec := pulseSpec{format: 3, rate: sampleRate, channels: 1} // PA_SAMPLE_S16LE
	p.stream = p.newStream(p.server, "Голосовой запрос", &spec, 0)
	if p.stream == 0 {
		return interrupted
	}
	const automatic = ^uint32(0)
	attr := pulseBuffer{automatic, automatic, automatic, automatic, blockFrames * frameBytes}
	// Пустой указатель на имя источника выбирает текущий микрофон по умолчанию.
	if p.record(p.stream, 0, &attr, 0x2000) < 0 {
		return interrupted
	} // PA_STREAM_ADJUST_LATENCY
	return p.wait(ctx, p.stream, p.streamState, streamReady)
}

func (p *pulseInput) read(write func([]byte)) error {
	if p.iterate(p.loop, 0, 0) < 0 || p.contextState(p.server) != pulseReady || p.streamState(p.stream) != streamReady {
		return interrupted
	}
	// Накапливать очередь в Go не нужно. Драйвер владеет данными до drop.
	// Ограничиваем число порций за один проход, чтобы не задержать отмену.
	for range 32 {
		var buf *byte
		var n uintptr
		if p.peek(p.stream, &buf, &n) < 0 {
			return interrupted
		}
		if n == 0 {
			break
		}
		if buf != nil {
			write(unsafe.Slice(buf, n))
		}
		if p.drop(p.stream) < 0 {
			return interrupted
		}
	}
	return nil
}

func (p *pulseInput) release() {
	if p.stream != 0 {
		p.stopStream(p.stream)
		p.freeStream(p.stream)
	}
	if p.server != 0 {
		p.disconnect(p.server)
		p.freeContext(p.server)
	}
	if p.loop != 0 {
		p.freeLoop(p.loop)
	}
}

func openPulse(ctx context.Context, write func([]byte), fail func(error)) (func() error, error) {
	api, err := loadPulse()
	if err != nil {
		return nil, err
	}
	p := pulseInput{pulseAPI: api}
	if err = p.begin(ctx); err != nil {
		p.release()
		return nil, err
	}
	stop, done := make(chan struct{}), make(chan struct{})
	go func() {
		defer close(done)
		defer p.release()
		tick := time.NewTicker(10 * time.Millisecond)
		defer tick.Stop()
		for {
			select {
			case <-stop:
				return
			case <-tick.C:
				if err := p.read(write); err != nil {
					fail(err)
					return
				}
			}
		}
	}()
	return func() error { close(stop); <-done; return nil }, nil
}
