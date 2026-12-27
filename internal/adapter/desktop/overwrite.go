package desktop

import (
	"fmt"
	"sync/atomic"
	"time"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

var overwriteID atomic.Uint64

// Системный выбор пути уже завершён. Если приложение дополнило расширение,
// запрашиваем подтверждение в редакторе и отвергаем запоздалые ответы.
func (a *App) confirmOverwrite(title, path string) (bool, error) {
	id := fmt.Sprintf("overwrite-%d", overwriteID.Add(1))
	answer := make(chan bool, 1)
	cancel := runtime.EventsOnce(a.ctx, id, func(data ...interface{}) {
		answer <- len(data) == 1 && data[0] == true
	})
	defer cancel()
	runtime.EventsEmit(a.ctx, "confirm-overwrite", id, a.t(title), path)
	timer := time.NewTimer(5 * time.Minute)
	defer timer.Stop()
	select {
	case ok := <-answer:
		return ok, nil
	case <-a.ctx.Done():
		return false, a.ctx.Err()
	case <-timer.C:
		return false, nil
	}
}
