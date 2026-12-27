//go:build cgo && (linux || darwin)

package microphone

import (
	"context"
	"errors"
	"fmt"

	"github.com/gen2brain/malgo"
)

// Список задан явно, иначе при отсутствии звуковой подсистемы miniaudio
// может выбрать фиктивное устройство и бесконечно возвращать тишину.
func openDevice(ctx context.Context, write func([]byte), fail func(error), backends []malgo.Backend) (func() error, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	audio, err := malgo.InitContext(backends, malgo.ContextConfig{}, nil)
	if err != nil {
		return nil, fmt.Errorf("не удалось подключиться к звуковой системе: %w", err)
	}
	free := func() error {
		defer audio.Free()
		return audio.Uninit()
	}
	if err = ctx.Err(); err != nil {
		return nil, errors.Join(err, free())
	}
	config := malgo.DefaultDeviceConfig(malgo.Capture)
	config.Capture.Format = malgo.FormatS16
	config.Capture.Channels = 1
	config.SampleRate = sampleRate
	config.PeriodSizeInFrames = blockFrames
	device, err := malgo.InitDevice(audio.Context, config, malgo.DeviceCallbacks{
		Data: func(_ []byte, input []byte, frames uint32) {
			if len(input) != int(frames)*frameBytes {
				fail(interrupted)
				return
			}
			write(input)
		},
		Stop: func() { fail(interrupted) },
	})
	if err != nil {
		return nil, fmt.Errorf("не удалось открыть микрофон, проверьте устройство и доступ: %w", errors.Join(err, free()))
	}
	release := func() error {
		// Uninit снимает обработчики до штатной остановки устройства.
		device.Uninit()
		return free()
	}
	if err = ctx.Err(); err != nil {
		return nil, errors.Join(err, release())
	}
	if err = device.Start(); err != nil {
		return nil, fmt.Errorf("не удалось начать запись с микрофона: %w", errors.Join(err, release()))
	}
	return release, nil
}
