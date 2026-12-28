package diagnostics

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"testing"
	"testing/synctest"
	"time"
)

func TestClientActivity(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var emitted int
		m := New(1, func(int) (map[int]Process, bool) { return processes(), false }, nil,
			func() map[int]int { return map[int]int{4: 2} }, func(int, *Point) { emitted++ })
		defer m.Close()
		if m.ClientStarted("mongo") != nil {
			t.Fatal("учёт до включения")
		}
		m.Configure(true, false, 1)
		synctest.Wait()
		if m.ClientStarted("db") != nil || m.ClientStarted("незнакомый сервер") != nil {
			t.Fatal("неизвестный движок попал в журнал")
		}
		pg := m.ClientStarted("postgres")
		kafka := m.ClientStarted("kafka")
		short := m.ClientStarted("redis")
		time.Sleep(120 * time.Millisecond)
		short(7, nil)
		short(7, nil) // Повторное завершение не меняет счётчики.
		m.ClientStarted("mongo")(3, nil)
		m.ClientStarted("scylla")(8, errors.New("ошибка запроса"))
		m.ClientStarted("redis")(9, fmt.Errorf("прервано: %w", context.Canceled))
		m.ClientStarted("k8s")(4, context.DeadlineExceeded)
		ch := m.ClientStarted("clickhouse")
		time.Sleep(Interval)
		synctest.Wait()
		history := m.Configure(true, true, 2)
		if len(history) != 2 || emitted != 0 {
			t.Fatal("свёрнутая панель", len(history), emitted)
		}
		first := history[1]
		expected := ClientActivity{Active: 2, ActiveMs: 5000, Completed: 2, Failed: 1, Cancelled: 1, MaxMs: 120, Rows: 10}
		if len(first.Clients) != 3 || len(first.Engines) != 5 || first.Clients["db"] != expected ||
			first.Clients["kafka"] != (ClientActivity{Active: 1, ActiveMs: 5000}) ||
			first.Clients["k8s"] != (ClientActivity{Cancelled: 1}) || first.Engines["clickhouse"].ActiveMs != 4880 ||
			first.Engines["redis"] != (ClientActivity{Completed: 1, Rows: 7, Cancelled: 1, MaxMs: 120}) {
			t.Fatal(first.Clients, first.Engines)
		}
		kafka(2, nil)
		pg(1, nil)
		time.Sleep(Interval)
		synctest.Wait()
		next := m.Configure(true, true, 2)[2]
		if emitted != 1 || len(next.Engines) != 2 || next.Clients["db"] != (ClientActivity{Active: 1, ActiveMs: 9880, Completed: 1, MaxMs: 5120, Rows: 1}) ||
			next.Clients["kafka"] != (ClientActivity{Completed: 1, MaxMs: 5120, Rows: 2}) || next.Clients["k8s"] != (ClientActivity{}) ||
			first.Clients["db"] != expected || len(first.Engines) != 5 {
			t.Fatal(next.Clients, next.Engines)
		}
		m.ClientStarted("postgres")(10, nil)
		m.Configure(false, false, 3)
		if m.ClientStarted("postgres") != nil {
			t.Fatal("учёт при отключённой диагностике")
		}
		m.Configure(true, false, 4)
		synctest.Wait()
		ch(99, nil)
		time.Sleep(Interval)
		synctest.Wait()
		for _, point := range m.Configure(true, true, 5) {
			if len(point.Engines) != 0 || point.Clients["db"] != (ClientActivity{}) {
				t.Fatal("результат предыдущего сбора", point)
			}
		}
	})
}

func TestClientActivityConcurrent(t *testing.T) {
	m := &Monitor{clients: newClientLedger()}
	var wg sync.WaitGroup
	for range 16 {
		wg.Go(func() {
			for range 50 {
				m.ClientStarted("postgres")(2, nil)
			}
		})
	}
	var completed, rows int
	sample := func() {
		var p Point
		m.mu.Lock()
		m.clients.sample(&p)
		m.mu.Unlock()
		completed += p.Clients["db"].Completed
		rows += p.Engines["postgres"].Rows
	}
	for range 30 {
		sample()
	}
	wg.Wait()
	sample()
	if completed != 800 || rows != 1600 || len(m.clients.active) != 0 {
		t.Fatal(completed, rows, len(m.clients.active))
	}
}
