package voice

import (
	"context"
	"encoding/binary"
	"math"
	"sync/atomic"
	"time"
)

const (
	maxSeconds = 120
	maxBytes   = maxSeconds * 16_000 * 2 // Моно PCM, 16 бит на отсчёт.
	noise      = 96                      // Примерно −51 дБ относительно полной шкалы.
)

type recording struct {
	data   []byte
	size   atomic.Int32
	full   chan struct{}
	failed chan struct{}
}

func newRecording() *recording {
	return &recording{data: make([]byte, maxBytes), full: make(chan struct{}), failed: make(chan struct{}, 1)}
}

// У устройства один последовательный источник PCM. Его буфер временный.
// Только копируем в заранее выделенную память и публикуем длину готового
// префикса. Шкала читает этот префикс независимо от следующей порции.
func (b *recording) write(p []byte) {
	n := int(b.size.Load())
	if n >= len(b.data) {
		return
	}
	n += copy(b.data[n:], p)
	b.size.Store(int32(n))
	if n == maxBytes {
		close(b.full)
	}
}

func (b *recording) fail(error) {
	select {
	case b.failed <- struct{}{}:
	default:
	}
}

// Stop гарантирует завершение всех вызовов write. Неполный отсчёт
// на границе последних двух фрагментов в расшифровку не передаём.
func (b *recording) take() []byte {
	data := b.data
	b.data = nil
	return data[:b.size.Load()&^1]
}

func peak(pcm []byte) int {
	value := 0
	for len(pcm) >= 2 {
		sample := int(int16(binary.LittleEndian.Uint16(pcm)))
		value = max(value, sample, -sample)
		pcm = pcm[2:]
	}
	return value
}

func (m *Manager) record(s *session, b *recording, stop func() error, release context.CancelFunc) {
	limit := time.NewTimer(maxSeconds * time.Second)
	tick := time.NewTicker(time.Second / 20)
	at := 0
	var err error
	for {
		select {
		case <-s.ctx.Done():
		case <-s.finish:
		case <-b.failed:
			err = errCapture
		case <-b.full:
		case <-limit.C:
		case <-tick.C:
			end := int(b.size.Load()) &^ 1
			// Квадратный корень делает негромкую речь видимой. При пике
			// около четверти полной амплитуды индикатор уже заполнен.
			v := float64(max(0, peak(b.data[at:end])-noise)) / 8192
			if m.level != nil && s.ctx.Err() == nil {
				m.level(s.id, math.Sqrt(min(v, 1)))
			}
			at = end
			continue
		}
		break
	}
	tick.Stop()
	limit.Stop()
	if stop() != nil {
		err = errCapture
	}
	release()
	// Одновременно с нажатием «Отправить» мог пропасть микрофон.
	select {
	case <-b.failed:
		err = errCapture
	default:
	}
	err = m.stopped(s, b.take(), err)
	if m.state == nil {
		return
	}
	if err == errCapture {
		m.state(s.id, "error", err.Error())
	} else if err == nil {
		select {
		case <-s.finish:
		case <-s.ctx.Done():
		default:
			m.state(s.id, "ready", "")
		}
	}
}
