package diagnostics

import (
	"runtime"
	"slices"
	"strings"
	"time"
)

type sampler struct {
	pid        int
	last       time.Time
	previous   map[int]Process
	incomplete bool
}

func percent(cpu, interval time.Duration) *float64 {
	if cpu < 0 || interval <= 0 {
		return nil
	}
	// Одно логическое ядро за весь фактический интервал даёт 100%.
	value := float64(cpu) * 100 / float64(interval)
	return &value
}

func webview(name string) bool {
	name = strings.ToLower(name)
	return strings.HasPrefix(name, "webkit") || strings.HasPrefix(name, "com.apple.webkit.") || name == "msedgewebview2.exe"
}

func (s *sampler) sample(now time.Time, all map[int]Process, tabs map[int]int, git *ledger, partial bool) *Point {
	point := &Point{PID: s.pid, Time: now.UnixMilli(), Partial: partial}
	// Для истории используем настенные часы. После сна не распределяем
	// накопленный CPU по отсутствующим отсчётам.
	delta := now.Sub(s.last)
	wall := now.UnixMilli() - s.last.UnixMilli()
	if s.last.IsZero() || wall <= 0 || wall > int64(Interval*3/2/time.Millisecond) {
		delta = 0
	}
	commands := git.drain(point, delta)
	// Между чтением ОС и разбором журнал мог уже получить Wait. Убираем
	// совпавшие живые PID из обычных строк даже для Git через обёртку.
	// Если после прошлого замера PID перешёл другому процессу, оставляем его.
	exited := map[int]bool{}
	for _, row := range point.Rows {
		if p, ok := all[row.PID]; ok {
			old, seen := s.previous[row.PID]
			exited[row.PID] = !seen || old.Start == p.Start
		}
	}
	children := map[int][]int{}
	for pid, p := range all {
		if pid != s.pid {
			children[p.Parent] = append(children[p.Parent], pid)
		}
	}
	next := map[int]Process{}
	haveWeb := false
	var visit func(int, string, int, *command)
	visit = func(pid int, group string, tab int, cmd *command) {
		p, ok := all[pid]
		if !ok {
			point.Partial = true
			return
		}
		if pid != s.pid && p.Instance {
			return
		}
		// В системном снимке может остаться связь с уже переиспользованным
		// PID родителя. Процесс старше нынешнего родителя сюда не относится.
		if pid != s.pid && p.Start != 0 && p.Start < all[p.Parent].Start {
			point.Partial = true
			return
		}
		if _, seen := next[pid]; seen {
			return
		}
		// Обычный потомок (например, оболочка запуска) сам расходует ресурсы,
		// но не задаёт группу всей ветке. Под ним может быть зарегистрированный
		// клиент, вкладка терминала, Git редактора или движок WebView.
		unassigned := group == "stroka" || group == "other"
		if pid == s.pid {
			group = "stroka"
			p.Name = "Stroka"
		} else if id := tabs[pid]; id != 0 {
			group = "terminal"
			tab = id
		} else if p.Agent != "" && (unassigned || group == "agent") {
			group = "agent"
		} else if group == "agent" {
			p.Agent = next[p.Parent].Agent
		} else if c := commands[pid]; c != nil && group != "terminal" {
			group = "git"
			cmd = c
		} else if unassigned {
			switch {
			case exited[pid]:
				return
			case webview(p.Name):
				group = "webview"
			case strings.EqualFold(p.Name, "git") || strings.EqualFold(p.Name, "git.exe"):
				// Команда могла стартовать до включения журнала. По снимку
				// всё ещё видны сам процесс, его память и работа потомков.
				group = "git"
				point.Partial = true
			default:
				group = "other"
			}
		}
		if group == "webview" {
			haveWeb = true
		}
		next[pid] = p
		row := Usage{PID: pid, Group: group, Name: p.Name, Tab: tab, Agent: p.Agent}
		if p.RSS >= 0 {
			value := p.RSS
			row.RSS = &value
		} else {
			point.Partial = true
		}
		// Новый процесс между отсчётами учитываем от запуска. При повторном
		// использовании PID или сбросе счётчика старое значение не вычитаем.
		elapsed := p.CPU
		if old, ok := s.previous[pid]; ok && old.Start == p.Start {
			if old.CPU < 0 {
				elapsed = -1
			} else {
				elapsed -= old.CPU
			}
		} else if !ok && s.incomplete {
			// Пропущенный процесс мог существовать до начала интервала.
			// Нельзя выдавать всё его время жизни за нагрузку последних 5 с.
			elapsed = -1
		}
		if cmd != nil && pid == cmd.pid {
			elapsed = p.CPU - cmd.previous
			if p.CPU >= 0 {
				cmd.previous = p.CPU
			}
		} else if cmd != nil && elapsed > 0 && runtime.GOOS != "windows" {
			// В Unix Wait включает время потомков, которых успела дождаться команда.
			cmd.children += elapsed
		}
		row.CPU = percent(elapsed, delta)
		if elapsed < 0 {
			point.Partial = true
		}
		point.Rows = append(point.Rows, row)
		slices.Sort(children[pid])
		for _, child := range children[pid] {
			visit(child, group, tab, cmd)
		}
	}
	visit(s.pid, "", 0, nil)
	if !haveWeb {
		point.Partial = true
	}
	for pid := range tabs {
		if _, ok := next[pid]; !ok {
			point.Partial = true
		}
	}
	for pid := range commands {
		if _, ok := next[pid]; !ok {
			point.Partial = true
		}
	}
	s.last = now
	s.previous = next
	s.incomplete = partial || !haveWeb
	return point
}
