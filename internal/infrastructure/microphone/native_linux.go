//go:build cgo && linux

package microphone

import (
	"context"
	"errors"

	"github.com/gen2brain/malgo"
)

func openNative(ctx context.Context, write func([]byte), fail func(error)) (func() error, error) {
	// PipeWire с поддержкой PulseAudio также доступен через первый вариант.
	stop, err := openPulse(ctx, write, fail)
	if !errors.Is(err, noServer) {
		return stop, err
	}
	return openDevice(ctx, write, fail, []malgo.Backend{malgo.BackendAlsa})
}
