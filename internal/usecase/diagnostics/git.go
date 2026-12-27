package diagnostics

import (
	"context"
	"sync"
	"time"
)

// Журнал принадлежит конкретному экземпляру. Через контекст до gitcli
// передаётся только его адрес. Запуски Git из PTY сюда не попадают.
type gitKey struct{}
type command struct {
	pid                         int
	previous, children, elapsed time.Duration
	exited                      bool
}
type ledger struct {
	mu       sync.Mutex
	active   bool
	status   int
	commands []*command
}

func (m *Monitor) Context(ctx context.Context) context.Context {
	return context.WithValue(ctx, gitKey{}, &m.commands)
}

func (l *ledger) enable() {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.active = true
}
func (l *ledger) clear() {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.active = false
	l.commands = nil
	l.status = 0
}

// GitStarted вызывается только после успешного Start. Ошибка самой команды
// не отменяет потраченное время. При выключенной панели учёта нет.
func GitStarted(ctx context.Context, pid int, status bool) func(time.Duration) {
	l, _ := ctx.Value(gitKey{}).(*ledger)
	if l == nil {
		return nil
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	if !l.active {
		return nil
	}
	c := &command{pid: pid}
	l.commands = append(l.commands, c)
	if status {
		l.status++
	}
	return func(elapsed time.Duration) {
		l.mu.Lock()
		defer l.mu.Unlock()
		c.elapsed = elapsed
		c.exited = true
	}
}

// Между двумя снимками может успеть завершиться несколько команд.
// У уже наблюдавшейся команды вычитаем засчитанную часть CPU.
func (l *ledger) drain(point *Point, interval time.Duration) map[int]*command {
	l.mu.Lock()
	defer l.mu.Unlock()
	point.Status = l.status
	l.status = 0
	live := make(map[int]*command)
	remaining := l.commands[:0]
	for _, c := range l.commands {
		if !c.exited {
			live[c.pid] = c
			remaining = append(remaining, c)
			continue
		}
		row := Usage{Group: "git", Name: "git", PID: c.pid, Exited: true}
		if c.elapsed >= 0 {
			row.CPU = percent(max(0, c.elapsed-c.previous-c.children), interval)
		} else {
			point.Partial = true
		}
		point.Rows = append(point.Rows, row)
	}
	clear(l.commands[len(remaining):])
	l.commands = remaining
	return live
}
