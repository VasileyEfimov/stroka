package diagnostics

import (
	"context"
	"errors"
	"time"

	"stroka/internal/domain/connection"
)

// Active и ActiveMs относятся к моменту снимка. Остальные поля учитывают
// только операции, завершившиеся с предыдущего снимка, включая короткие.
type ClientActivity struct {
	Active    int   `json:"active"`
	ActiveMs  int64 `json:"activeMs"`
	Completed int   `json:"completed"`
	Failed    int   `json:"failed"`
	Cancelled int   `json:"cancelled"`
	MaxMs     int64 `json:"maxMs"`
	Rows      int   `json:"rows"`
}

type clientOperation struct {
	engine  string
	started time.Time
}

// Защищён Monitor.mu. Сервис допускает до 16 одновременных операций.
// Завершённые сворачиваем в счётчики сразу, без списка запросов.
type clientLedger struct {
	active map[*clientOperation]struct{}
	totals map[string]ClientActivity
}

func newClientLedger() clientLedger {
	return clientLedger{active: make(map[*clientOperation]struct{}), totals: make(map[string]ClientActivity)}
}

// ClientStarted принимает только известные типы клиентов. В журнале
// остаются тип и время, без адресов, параметров и идентификаторов вкладок.
func (m *Monitor) ClientStarted(engine string) func(int, error) {
	switch engine {
	case "postgres", "clickhouse", "scylla", "redis", "mongo", connection.Kafka, connection.K8s:
	default:
		return nil
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.clients.active == nil {
		return nil
	}
	op := &clientOperation{engine: engine, started: time.Now()}
	m.clients.active[op] = struct{}{}
	return func(rows int, err error) {
		cancelled := errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded)
		m.mu.Lock()
		defer m.mu.Unlock()
		// После отключения и повторного запуска сбора это уже другой журнал.
		if _, ok := m.clients.active[op]; !ok {
			return
		}
		delete(m.clients.active, op)
		a := m.clients.totals[engine]
		a.MaxMs = max(a.MaxMs, time.Since(op.started).Milliseconds())
		switch {
		case cancelled:
			a.Cancelled++
		case err != nil:
			a.Failed++
		default:
			a.Completed++
			a.Rows += rows
		}
		m.clients.totals[engine] = a
	}
}

func (l *clientLedger) sample(p *Point) {
	now := time.Now()
	for op := range l.active {
		a := l.totals[op.engine]
		a.Active++
		a.ActiveMs = max(a.ActiveMs, now.Sub(op.started).Milliseconds())
		l.totals[op.engine] = a
	}
	// В историю уходят копии значений. У БД суммируем количества,
	// а для длительностей выбираем максимум среди всех движков.
	p.Clients = map[string]ClientActivity{connection.Kafka: {}, connection.K8s: {}}
	p.Engines = make(map[string]ClientActivity)
	var db ClientActivity
	for engine, a := range l.totals {
		if engine == connection.Kafka || engine == connection.K8s {
			p.Clients[engine] = a
			continue
		}
		p.Engines[engine] = a
		db.Active += a.Active
		db.ActiveMs = max(db.ActiveMs, a.ActiveMs)
		db.Completed += a.Completed
		db.Failed += a.Failed
		db.Cancelled += a.Cancelled
		db.MaxMs = max(db.MaxMs, a.MaxMs)
		db.Rows += a.Rows
	}
	p.Clients[connection.DB] = db
	clear(l.totals)
}
