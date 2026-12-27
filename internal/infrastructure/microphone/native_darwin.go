//go:build darwin && cgo

package microphone

/*
#cgo CFLAGS: -fblocks
#cgo LDFLAGS: -framework AVFoundation -framework Foundation
#include <stdint.h>
void stroka_request_microphone(uintptr_t token);
*/
import "C"

import (
	"context"
	"errors"
	"runtime/cgo"

	"github.com/gen2brain/malgo"
)

// Система может ответить уже после отмены. Обработчик разрешения всего
// лишь возвращает ответ в буфер, сам по себе он запись не запускает.
//
//export strokaMicrophonePermission
func strokaMicrophonePermission(token C.uintptr_t, status C.int) {
	handle := cgo.Handle(token)
	ch := handle.Value().(chan int)
	handle.Delete()
	ch <- int(status)
}

func openNative(ctx context.Context, write func([]byte), fail func(error)) (func() error, error) {
	permission := make(chan int, 1)
	C.stroka_request_microphone(C.uintptr_t(cgo.NewHandle(permission)))
	select {
	case <-ctx.Done():
		return nil, ctx.Err()
	case status := <-permission:
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		switch status {
		case -1:
			return nil, errors.New("для микрофона требуется сборка Stroka с NSMicrophoneUsageDescription в Info.plist")
		case 0:
			return nil, errors.New("доступ к микрофону запрещён, разрешите его для Stroka в настройках конфиденциальности macOS")
		}
	}
	return openDevice(ctx, write, fail, []malgo.Backend{malgo.BackendCoreaudio})
}
