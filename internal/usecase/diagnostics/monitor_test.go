package diagnostics

import (
	"context"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"
)

func processes() map[int]Process {
	return map[int]Process{
		1: {PID: 1, Name: "stroka", CPU: time.Second, RSS: 2048},
		2: {PID: 2, Parent: 1, Name: "WebKitWebProcess", CPU: time.Second, RSS: 1024},
		3: {PID: 3, Parent: 2, Name: "worker"},
		4: {PID: 4, Parent: 1, Name: "bash"},
		5: {PID: 5, Parent: 4, Name: "git"},
		6: {PID: 6, Parent: 1, Name: "Stroka", Instance: true},
		7: {PID: 7, Parent: 6, Name: "WebKitWebProcess"},
		8: {PID: 8, Parent: 6, Name: "bash"},
		9: {PID: 9, Parent: 8, Name: "python"},
	}
}

func TestWindow(t *testing.T) {
	s := sampler{pid: 1}
	l := &ledger{}
	base := time.Now()
	tabs := map[int]int{4: 2}
	all := processes()
	first := s.sample(base, all, tabs, l, false)
	if len(first.Rows) != 5 || first.Rows[0].CPU != nil || first.Partial {
		t.Fatal(first)
	}
	p := all[5]
	p.CPU = 6 * time.Second
	all[5] = p
	second := s.sample(base.Add(6*time.Second), all, tabs, l, false)
	for i, group := range []string{"stroka", "webview", "webview", "terminal", "terminal"} {
		if second.Rows[i].Group != group || second.Rows[i].PID != i+1 {
			t.Fatal(second)
		}
	}
	git := second.Rows[4]
	if git.Tab != 2 || git.Name != "git" || *git.CPU != 100 || second.Status != 0 {
		t.Fatal(second)
	}
	p.Start++
	p.CPU = time.Second
	all[5] = p
	all[10] = Process{PID: 10, Parent: 1, Name: "unknown"}
	reused := s.sample(base.Add(11*time.Second), all, tabs, l, false)
	if !reused.Partial || *reused.Rows[4].CPU != 20 {
		t.Fatal(reused)
	}
	gap := s.sample(base.Add(time.Hour), all, tabs, l, false)
	for _, r := range gap.Rows {
		if r.CPU != nil {
			t.Fatal("нет интервала после сна")
		}
	}
}

func TestMissingSampleAndOldParent(t *testing.T) {
	s := sampler{pid: 1}
	all := processes()
	root := all[1]
	root.Start = 20
	all[1] = root
	all[10] = Process{PID: 10, Name: "WebKit", Parent: 1, Start: 15}
	all[11] = Process{PID: 11, Name: "git", Parent: 1, Start: 21}
	now := time.Now()
	l := &ledger{}
	s.sample(now, nil, nil, l, true)
	point := s.sample(now.Add(Interval), all, map[int]int{4: 1}, l, false)
	if !point.Partial || len(point.Rows) != 5 {
		t.Fatal(point)
	}
	for _, r := range point.Rows {
		if r.CPU != nil {
			t.Fatal("учтено время за пределами интервала", r)
		}
	}
	delete(all, 10)
	delete(all, 11)
	next := s.sample(now.Add(2*Interval), all, map[int]int{4: 1}, l, false)
	if next.Partial || next.Rows[0].CPU == nil || *next.Rows[0].CPU != 0 {
		t.Fatal("счётчики не восстановились", next)
	}
}

func TestCommandAccounting(t *testing.T) {
	m := &Monitor{}
	ctx := m.Context(context.Background())
	if GitStarted(ctx, 10, true) != nil {
		t.Fatal("сбор отключён")
	}
	m.commands.enable()
	s := sampler{pid: 1}
	all := processes()
	base := time.Now()
	sample := func(i int) *Point {
		return s.sample(base.Add(time.Duration(i)*Interval), all, map[int]int{4: 2}, &m.commands, false)
	}
	sample(0)
	// Короткий status между двумя замерами и продолжающаяся команда.
	GitStarted(ctx, 10, true)(50 * time.Millisecond)
	finish := GitStarted(ctx, 11, false)
	all[11] = Process{PID: 11, Parent: 1, Name: "git", CPU: time.Second, RSS: 50}
	point := sample(1)
	if point.Status != 1 || *point.Rows[0].CPU != 1 || !point.Rows[0].Exited || point.Rows[0].RSS != nil {
		t.Fatal(point)
	}
	if row := point.Rows[len(point.Rows)-1]; row.PID != 11 || *row.CPU != 20 || *row.RSS != 50 {
		t.Fatal(row)
	}
	// Снимок ОС ещё содержит PID, но Wait уже отдал финальный счётчик.
	finish(1500 * time.Millisecond)
	second := sample(2)
	if second.Status != 0 || *second.Rows[0].CPU != 10 || len(second.Rows) != 6 {
		t.Fatal(second)
	}
	delete(all, 11)
	if point := sample(3); len(point.Rows) != 5 {
		t.Fatal(point)
	}
	stale := GitStarted(ctx, 12, true)
	m.commands.clear()
	stale(time.Second)
	m.commands.enable()
	if point := sample(4); len(point.Rows) != 5 || point.Status != 0 {
		t.Fatal("результат после очистки", point)
	}
}

func TestHistoryAndLifecycle(t *testing.T) {
	// Виртуальное время управляет настоящим пятисекундным тикером.
	synctest.Test(t, func(t *testing.T) {
		start := time.Now()
		var reads, events atomic.Int32
		m := New(1, func(_ int) (map[int]Process, bool) { reads.Add(1); return processes(), false }, func() map[int]int { return nil },
			func(version int, _ *Point) {
				if version != 2 {
					t.Error(version)
				}
				events.Add(1)
			})
		m.Configure(true, false, 1)
		time.Sleep(31*time.Minute + time.Second)
		synctest.Wait()
		points := m.Configure(true, true, 2)
		if events.Load() != 0 || reads.Load() != 373 || len(points) != 360 || points[0].Time != start.Add(65*time.Second).UnixMilli() {
			t.Fatal(events.Load(), reads.Load(), len(points))
		}
		time.Sleep(10 * time.Second)
		synctest.Wait()
		if events.Load() != 2 {
			t.Fatal(events.Load())
		}
		m.Configure(false, false, 3)
		stopped := reads.Load()
		time.Sleep(time.Minute)
		if reads.Load() != stopped || m.history.count != 0 {
			t.Fatal("не остановлен сбор")
		}
		m.Configure(true, false, 4)
		synctest.Wait()
		if m.history.count != 1 {
			t.Fatal("не начата новая история")
		}
		m.Close()
		m.Close()
		if m.Configure(true, true, 5) != nil {
			t.Fatal("сбор после закрытия окна")
		}
	})
}

func TestAgeLimitAndClockChange(t *testing.T) {
	var h history
	for _, t0 := range []int64{0, 5000, 35000, 1800000} {
		h.add(&Point{Time: t0})
	}
	if got := h.list(); len(got) != 3 || got[0].Time != 5000 || got[1].Time != 35000 {
		t.Fatal(got)
	}
	h.add(&Point{Time: 1234})
	if len(h.list()) != 1 {
		t.Fatal(h.list())
	}
}

func TestAgentTree(t *testing.T) {
	all := processes()
	all[10] = Process{PID: 10, Parent: 1, Name: "node", Agent: "qwen"}
	all[11] = Process{PID: 11, Parent: 10, Name: "git"}
	all[12] = Process{PID: 12, Parent: 11, Name: "helper"}
	s := sampler{pid: 1}
	point := s.sample(time.Now(), all, map[int]int{4: 1}, &ledger{}, false)
	if point.Partial || len(point.Rows) != 8 {
		t.Fatal(point)
	}
	for _, row := range point.Rows[5:] {
		if row.Group != "agent" || row.Agent != "qwen" || row.Tab != 0 {
			t.Fatal(row)
		}
	}
}
