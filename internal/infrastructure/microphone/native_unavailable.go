//go:build !windows && (!cgo || (!linux && !darwin))

package microphone

import (
	"context"
	"errors"
)

func openNative(context.Context, func([]byte), func(error)) (func() error, error) {
	return nil, errors.New("в этой сборке захват звука с микрофона недоступен")
}
