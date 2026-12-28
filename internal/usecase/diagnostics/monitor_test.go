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
	if reused.Partial || *reused.Rows[4].CPU != 20 || len(reused.Rows) != 6 || reused.Rows[5].Group != "other" {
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
	all[12] = Process{PID: 12, Name: "ssh", Parent: 11, Start: 22, RSS: 123}
	now := time.Now()
	l := &ledger{}
	s.sample(now, nil, nil, l, true)
	point := s.sample(now.Add(Interval), all, map[int]int{4: 1}, l, false)
	if !point.Partial || len(point.Rows) != 7 || point.Rows[5].Group != "git" ||
		point.Rows[6].Group != "git" || *point.Rows[6].RSS != 123 {
		t.Fatal(point)
	}
	for _, r := range point.Rows {
		if r.CPU != nil {
			t.Fatal("учтено время за пределами интервала", r)
		}
	}
	delete(all, 10)
	delete(all, 11)
	delete(all, 12)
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
		m := New(1, func(_ int) (map[int]Process, bool) { reads.Add(1); return processes(), false }, nil, func() map[int]int { return nil },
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

func TestWindowIncludesAllOwnBranches(t *testing.T) {
	// Оболочка запуска не определяет принадлежность потомков. Два разных
	// сеанса агентов и терминалов одного окна входят в один снимок.
	all := processes()
	for _, p := range []Process{
		{PID: 10, Parent: 1, Name: "wrapper"},
		{PID: 11, Parent: 10, Name: "docker"},
		{PID: 12, Parent: 10, Name: "java"},
		{PID: 13, Parent: 1, Name: "stroka-index"},
		{PID: 14, Parent: 10, Name: "node", Agent: "codex"},
		{PID: 15, Parent: 14, Name: "git"},
		{PID: 16, Parent: 14, Name: "node", Agent: "opencode"},
		{PID: 17, Parent: 10, Name: "bash"},
		{PID: 18, Parent: 17, Name: "git"},
		{PID: 19, Parent: 10, Name: "msedgewebview2.exe"},
		// Другие экземпляры редактора и процессы их окон.
		{PID: 20, Parent: 10, Name: "Stroka", Instance: true},
		{PID: 21, Parent: 20, Name: "java"},
		{PID: 22, Parent: 17, Name: "stroka.exe", Instance: true},
		{PID: 23, Parent: 22, Name: "node"},
		{PID: 24, Parent: 10, Name: "stroka"},
		// Клиент docker не делает потомков внешнего демона частью окна.
		{PID: 30, Name: "dockerd"},
		{PID: 31, Parent: 30, Name: "containerd"},
		{PID: 32, Parent: 31, Name: "java"},
	} {
		all[p.PID] = p
	}
	tabs := map[int]int{4: 2, 17: 9}
	s := sampler{pid: 1}
	now := time.Now()
	s.sample(now, all, tabs, &ledger{}, false)
	for id, p := range all {
		p.CPU += time.Second
		p.RSS = int64(id) * 100
		all[id] = p
	}
	point := s.sample(now.Add(Interval), all, tabs, &ledger{}, false)
	want := map[int]string{
		1: "stroka", 2: "webview", 3: "webview", 4: "terminal", 5: "terminal",
		10: "other", 11: "other", 12: "other", 13: "other", 14: "agent",
		15: "agent", 16: "agent", 17: "terminal", 18: "terminal", 19: "webview", 24: "other",
	}
	agents := map[int]string{14: "codex", 15: "codex", 16: "opencode"}
	terminals := map[int]int{4: 2, 5: 2, 17: 9, 18: 9}
	if point.Partial || len(point.Rows) != len(want) {
		t.Fatal(point)
	}
	for _, r := range point.Rows {
		if r.Group != want[r.PID] || r.Agent != agents[r.PID] || r.Tab != terminals[r.PID] {
			t.Fatal("неверная группа или повторный PID", r)
		}
		if r.CPU == nil || *r.CPU != 20 || r.RSS == nil || *r.RSS != int64(r.PID)*100 {
			t.Fatal("неверные счётчики процесса", r)
		}
		delete(want, r.PID)
	}
	if len(want) != 0 {
		t.Fatal("пропущены процессы", want)
	}
}

func TestOtherBranchGitAndMissingCounters(t *testing.T) {
	m := &Monitor{}
	m.commands.enable()
	ctx := m.Context(context.Background())
	s := sampler{pid: 1}
	all := processes()
	now := time.Now()
	sample := func(i int) *Point {
		return s.sample(now.Add(time.Duration(i)*Interval), all, map[int]int{4: 2}, &m.commands, false)
	}
	sample(0)
	all[10] = Process{PID: 10, Parent: 1, Name: "wrapper", CPU: -1, RSS: -1}
	// Если Git запущен через скрипт, ОС может вернуть имя интерпретатора.
	all[11] = Process{PID: 11, Parent: 10, Name: "sh", CPU: time.Second, RSS: 80}
	finish := GitStarted(ctx, 11, true)
	first := sample(1)
	if !first.Partial || first.Status != 1 || len(first.Rows) != 7 {
		t.Fatal(first)
	}
	if r := first.Rows[5]; r.PID != 10 || r.Group != "other" || r.RSS != nil || r.CPU != nil {
		t.Fatal(r)
	}
	if r := first.Rows[6]; r.PID != 11 || r.Group != "git" || *r.CPU != 20 || *r.RSS != 80 {
		t.Fatal(r)
	}
	// Финальный счётчик уже включает первую секунду. Устаревший снимок
	// процесса из ОС не должен породить дополнительную строку в «Прочих».
	finish(1500 * time.Millisecond)
	second := sample(2)
	if second.Status != 0 || len(second.Rows) != 7 {
		t.Fatal(second)
	}
	if r := second.Rows[0]; r.PID != 11 || !r.Exited || r.Group != "git" || *r.CPU != 10 || r.RSS != nil {
		t.Fatal(r)
	}
	delete(all, 10)
	delete(all, 11)
	if last := sample(3); last.Partial || len(last.Rows) != 5 {
		t.Fatal(last)
	}
}

func TestOtherReusesExitedGitPID(t *testing.T) {
	m := &Monitor{}
	m.commands.enable()
	ctx := m.Context(context.Background())
	s := sampler{pid: 1}
	all := processes()
	tabs := map[int]int{4: 2}
	now := time.Now()
	finish := GitStarted(ctx, 10, true)
	all[10] = Process{PID: 10, Parent: 1, Start: 20, Name: "git", CPU: time.Second}
	s.sample(now, all, tabs, &m.commands, false)
	finish(1500 * time.Millisecond)
	all[10] = Process{PID: 10, Parent: 1, Start: 30, Name: "java", CPU: time.Second, RSS: 50}
	point := s.sample(now.Add(Interval), all, tabs, &m.commands, false)
	if point.Partial || len(point.Rows) != 7 || !point.Rows[0].Exited || *point.Rows[0].CPU != 10 {
		t.Fatal(point)
	}
	if r := point.Rows[6]; r.Group != "other" || r.PID != 10 || r.Name != "java" || *r.CPU != 20 || *r.RSS != 50 {
		t.Fatal(r)
	}
}
