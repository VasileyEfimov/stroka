// Package codeindex управляет сроком жизни индекса и запросов текущего окна.
// Тексты файлов и сами символы между вызовами здесь не хранятся.
package codeindex

import (
	"context"
	"errors"
	"path/filepath"
	"sync"
	"time"

	"stroka/internal/domain"
)

type Stats struct {
	Files   int `json:"files"`
	Symbols int `json:"symbols"`
	Skipped int `json:"skipped"`
	Parsed  int `json:"parsed"`
	Reused  int `json:"reused"`
}

type Status struct {
	Root      string `json:"root"`
	Running   bool   `json:"running"`
	Ready     bool   `json:"ready"`
	Files     int    `json:"files"`
	Symbols   int    `json:"symbols"`
	Skipped   int    `json:"skipped"`
	Processed int    `json:"processed"`
	Total     int    `json:"total"`
	Parsed    int    `json:"parsed"`
	Reused    int    `json:"reused"`
	Error     string `json:"error"`
}

type Engine interface {
	Index(ctx context.Context, root string, progress func(processed, total int)) (Stats, error)
	Query(ctx context.Context, root string, request Request) (Result, error)
}

type Manager struct {
	engine Engine
	emit   func(Status)
	mu     sync.Mutex
	live   sync.WaitGroup

	closed     bool
	root       string
	current    *session
	publishing bool
	pending    bool
}

// Отдельный экземпляр для каждого открытия, даже при возврате к тому же
// пути. Поздний результат отменённого процесса не попадёт в новое окно.
type session struct {
	ctx              context.Context
	cancel           context.CancelFunc
	cancelQuery      context.CancelFunc
	cancelInterfaces context.CancelFunc
	status           Status
	checking         bool
	wake             chan struct{}
	due, limit       time.Time
}

func New(engine Engine, emit func(Status)) *Manager {
	return &Manager{engine: engine, emit: emit}
}

func (m *Manager) Select(root string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if !m.closed && root != m.root {
		m.root = root
		m.stop()
	}
}

// Для каждого открытого корня ждём его собственную настройку. Переход на
// другой корень и запоздалый вызов от предыдущей вкладки не включают анализ.
func (m *Manager) Enable(root string, enabled bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.closed || !filepath.IsAbs(root) || root != m.root || enabled == (m.current != nil) {
		return
	}
	if !enabled {
		m.stop()
		return
	}
	ctx, cancel := context.WithCancel(context.Background())
	s := &session{
		ctx: ctx, cancel: cancel, wake: make(chan struct{}, 1),
		status: Status{Root: root}, due: time.Now(),
	}
	m.current = s
	m.live.Add(1)
	go m.run(s)
}

func (m *Manager) stop() {
	if m.current != nil {
		m.current.cancel()
		m.current = nil
		m.publishLocked()
	}
}

func (m *Manager) Shutdown() {
	m.mu.Lock()
	m.closed = true
	m.stop()
	m.mu.Unlock()
	m.live.Wait()
}

var errChanged = errors.New("пространство изменилось")

func (m *Manager) Status(root string, refresh bool) Status {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.closed || root == "" || root != m.root {
		return Status{Error: errChanged.Error()}
	}
	s := m.current
	if s == nil {
		return Status{Root: root}
	}
	if refresh && !s.checking {
		s.schedule(true)
	}
	return s.status
}

// Сохранение и серия событий наблюдателя должны привести к одному проходу.
// Пока идёт обход, накапливаем только один срок следующего запуска.
func (m *Manager) Changed(event domain.ProjectEvent) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.current != nil && affects(m.root, event) {
		m.current.schedule(false)
	}
}

func (s *session) schedule(now bool) {
	at := time.Now()
	if now {
		s.due = at
	} else {
		if s.due.IsZero() {
			s.limit = at.Add(3 * time.Second)
		} else if !s.due.After(at) {
			return
		}
		s.due = at.Add(450 * time.Millisecond)
		if s.due.After(s.limit) {
			s.due = s.limit
		}
	}
	select {
	case s.wake <- struct{}{}:
	default:
	}
}

// Не удерживаем блокировку состояния во время вызова интерфейса. Если
// за это время успели сменить пространство, отправляем актуальный снимок
// следом за первым, сохраняя порядок и не копя очередь событий.
func (m *Manager) publishLocked() {
	if m.emit == nil || m.closed {
		return
	}
	if m.publishing {
		m.pending = true
		return
	}
	m.publishing = true
	for {
		status := Status{Root: m.root}
		if m.current != nil {
			status = m.current.status
		}
		m.pending = false
		m.mu.Unlock()
		m.emit(status)
		m.mu.Lock()
		if !m.pending || m.closed {
			break
		}
	}
	m.publishing = false
}

func (m *Manager) run(s *session) {
	defer m.live.Done()
	for {
		m.mu.Lock()
		if m.current != s {
			m.mu.Unlock()
			return
		}
		if s.due.IsZero() || time.Until(s.due) > 0 {
			var timer <-chan time.Time
			if !s.due.IsZero() {
				timer = time.After(time.Until(s.due))
			}
			m.mu.Unlock()
			select {
			case <-s.ctx.Done():
				return
			case <-s.wake:
			case <-timer:
			}
			continue
		}
		s.due = time.Time{}
		// Сравнение метаданных выполняется без индикации разбора. Rust
		// сообщает о начале работы только для изменившегося набора.
		s.checking = true
		s.status.Error = ""
		s.status.Processed, s.status.Total = 0, 0
		m.mu.Unlock()

		ctx, cancel := context.WithTimeout(s.ctx, 30*time.Minute)
		stats, err := m.engine.Index(ctx, s.status.Root, func(processed, total int) {
			m.mu.Lock()
			defer m.mu.Unlock()
			if m.current == s && ctx.Err() == nil {
				s.status.Running = true
				s.status.Processed, s.status.Total = processed, total
				m.publishLocked()
			}
		})
		cancel()
		m.mu.Lock()
		if m.current == s {
			s.checking, s.status.Running = false, false
			if err != nil {
				s.status.Error = err.Error()
			} else {
				s.status.Ready = true
				s.status.Parsed, s.status.Reused = stats.Parsed, stats.Reused
				s.status.Files, s.status.Symbols, s.status.Skipped = stats.Files, stats.Symbols, stats.Skipped
				s.status.Processed = s.status.Total
			}
			m.publishLocked()
		}
		m.mu.Unlock()
	}
}
