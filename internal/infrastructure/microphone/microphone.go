// Пакет microphone читает микрофон по умолчанию. Запись существует
// только между явным запуском и остановкой, данные на диск не попадают.
package microphone

import (
	"context"
	"errors"
	"sync"
	"sync/atomic"
	"time"
)

const (
	sampleRate   = 16000
	frameBytes   = 2               // один канал PCM S16LE
	blockFrames  = sampleRate / 50 // 20 мс речи
	idleInterval = 5 * time.Second
)

var interrupted = errors.New("микрофон перестал передавать звук, проверьте устройство и разрешения")

type opener func(context.Context, func([]byte), func(error)) (func() error, error)

// Start передаёт фрагменты PCM 16 кГц без заголовка. Буфер действителен
// только до выхода из write. Обработчики должны сразу возвращать управление.
// Остановку из обработчика вызывают в другой горутине: Stop дожидается
// завершения обработки и освобождения устройства. Его можно вызывать повторно.
func Start(ctx context.Context, write func([]byte), fail func(error)) (func() error, error) {
	return start(ctx, write, fail, openNative)
}

func start(ctx context.Context, write func([]byte), fail func(error), open opener) (func() error, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if write == nil || fail == nil {
		return nil, errors.New("для записи нужны обработчики звука и ошибок")
	}
	var active, received atomic.Bool
	failures := make(chan error, 1)
	report := func(err error) {
		select {
		case failures <- err:
		default:
		}
	}
	release, err := open(ctx, func(data []byte) {
		if len(data) == 0 || !active.Load() || ctx.Err() != nil {
			return
		}
		if len(data)%frameBytes != 0 {
			report(interrupted)
			return
		}
		received.Store(true)
		write(data)
	}, report)
	if err != nil {
		return nil, err
	}
	if err = ctx.Err(); err != nil {
		return nil, errors.Join(err, release())
	}

	// Устройство может сообщить об остановке в собственном аудиопотоке.
	// Завершаем его снаружи, иначе драйвер будет ждать самого себя.
	request, done := make(chan struct{}), make(chan struct{})
	var stopErr error
	active.Store(true)
	go func() {
		defer close(done)
		// При отключении аудиосервера некоторые драйверы не посылают ошибку.
		// Тишина в PCM считается нормальной работой, важен сам приход буферов.
		ticker := time.NewTicker(idleInterval)
		defer ticker.Stop()
		var lost error
	wait:
		for {
			select {
			case <-request:
				break wait
			case <-ctx.Done():
				break wait
			case lost = <-failures:
				break wait
			case <-ticker.C:
				if !received.Swap(false) {
					lost = interrupted
					break wait
				}
			}
		}
		if lost != nil && ctx.Err() == nil {
			active.Store(false)
			select {
			case <-request:
				lost = nil
			default:
				fail(lost)
			}
		}
		stopErr = errors.Join(lost, release())
		active.Store(false)
	}()
	once := sync.OnceFunc(func() { close(request) })
	return func() error { once(); <-done; return stopErr }, nil
}
