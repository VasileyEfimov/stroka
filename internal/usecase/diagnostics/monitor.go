// Package diagnostics хранит только локальную историю текущего окна.
package diagnostics

import (
	"sync"
	"time"
)

const (
	Interval  = 5 * time.Second
	retention = 30 * time.Minute
	capacity  = retention / Interval
)

// Process содержит показания системных счётчиков, без командной строки.
// Start различает разные процессы с одним PID. Отрицательные значения CPU
// и RSS означают недоступный счётчик. Единицы — наносекунды и байты.
type Process struct {
	PID, Parent int
	Start       uint64
	Name        string
	CPU         time.Duration
	RSS         int64
	Instance    bool
	Agent       string
}

type Usage struct {
	Agent  string   `json:"agent,omitempty"`
	PID    int      `json:"pid"`
	Name   string   `json:"name"`
	Group  string   `json:"group"`
	Tab    int      `json:"tab,omitempty"`
	CPU    *float64 `json:"cpu"`
	GPU    *float64 `json:"gpu,omitempty"`
	RSS    *int64   `json:"rss"`
	Exited bool     `json:"exited,omitempty"`
}

type Point struct {
	Time    int64                     `json:"time"`
	PID     int                       `json:"pid"`
	Partial bool                      `json:"partial"`
	Status  int                       `json:"status"`
	Rows    []Usage                   `json:"rows"`
	Clients map[string]ClientActivity `json:"clients"`
	Engines map[string]ClientActivity `json:"engines"`
}

type history struct {
	points      [capacity]*Point
	head, count int
}

func (h *history) add(point *Point) {
	// Возраст ограничен и временем, и количеством. После сна старый час
	// не должен занимать всю шкалу. При переводе часов назад начинаем заново.
	if h.count > 0 && point.Time < h.points[(h.head+h.count-1)%len(h.points)].Time {
		*h = history{}
	}
	for h.count > 0 && (h.count == len(h.points) || point.Time-h.points[h.head].Time >= retention.Milliseconds()) {
		h.points[h.head] = nil
		h.head = (h.head + 1) % len(h.points)
		h.count--
	}
	h.points[(h.head+h.count)%len(h.points)] = point
	h.count++
}

func (h *history) list() []*Point {
	result := make([]*Point, h.count)
	for i := range result {
		result[i] = h.points[(h.head+i)%len(h.points)]
	}
	return result
}

type Source func(int) (map[int]Process, bool)
type Monitor struct {
	pid      int
	read     Source
	gpu      gpuSource
	tabs     func() map[int]int
	emit     func(int, *Point)
	commands ledger

	// Управление подпиской не держит блокировку журнала Git во время
	// системного обхода или отправки данных в WebView.
	control    sync.Mutex
	closed     bool
	stop, done chan struct{}
	mu         sync.Mutex
	visible    bool
	version    int
	history    history
	clients    clientLedger
}

func New(pid int, read Source, gpu GPUFactory, tabs func() map[int]int, emit func(int, *Point)) *Monitor {
	return &Monitor{pid: pid, read: read, gpu: gpuSource{open: gpu}, tabs: tabs, emit: emit}
}

func (m *Monitor) Configure(enabled, visible bool, version int) []*Point {
	m.control.Lock()
	defer m.control.Unlock()
	if m.closed {
		return nil
	}
	if !enabled {
		m.disable()
		return nil
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.stop == nil {
		m.stop = make(chan struct{})
		m.done = make(chan struct{})
		m.commands.enable()
		m.clients = newClientLedger()
		go m.run()
	}
	m.visible = visible
	m.version = version
	if visible {
		return m.history.list()
	}
	return nil
}

func (m *Monitor) disable() {
	if m.stop == nil {
		return
	}
	close(m.stop)
	<-m.done
	m.stop = nil
	m.commands.clear()
	m.mu.Lock()
	defer m.mu.Unlock()
	m.clients = clientLedger{}
	m.history = history{}
	m.visible = false
}

func (m *Monitor) Close() {
	m.control.Lock()
	defer m.control.Unlock()
	m.closed = true
	m.disable()
}

func (m *Monitor) run() {
	defer close(m.done)
	ticker := time.NewTicker(Interval)
	defer ticker.Stop()
	sampler := sampler{pid: m.pid}
	var gpu chan gpuRequest
	for {
		if gpu == nil {
			gpu = m.gpu.start()
			if gpu != nil {
				defer close(gpu)
			}
		}
		processes, partial := m.read(m.pid)
		tabs := m.tabs()
		previous := sampler.previous
		point := sampler.sample(time.Now(), processes, tabs, &m.commands, partial)
		point.sampleGPU(gpu, m.stop, previous, sampler.previous)
		m.mu.Lock()
		m.clients.sample(point)
		m.history.add(point)
		visible, version := m.visible, m.version
		m.mu.Unlock()
		if visible {
			m.emit(version, point)
		}
		select {
		case <-m.stop:
			return
		case <-ticker.C:
		}
	}
}
