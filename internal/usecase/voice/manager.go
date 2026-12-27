// Пакет voice управляет записью и распознаванием речи в одном окне.
package voice

import (
	"context"
	"errors"
	"strings"
	"sync"
)

var (
	errOpen    = errors.New("Не удалось открыть микрофон. Проверьте устройство и разрешение на запись")
	errCapture = errors.New("Запись прервалась. Проверьте микрофон и повторите попытку")
	errSilent  = errors.New("Речь не слышна. Проверьте микрофон и повторите запись")
)

type Manager struct {
	start      func(context.Context, func([]byte), func(error)) (func() error, error)
	transcribe func(context.Context, []byte, func(string)) (string, error)
	state      func(string, string, string)
	level      func(string, float64)

	mu      sync.Mutex
	closed  bool
	current *session
	// Вызовы моста могут прийти в обратном порядке. Отложенная отмена
	// по уникальному ID не должна открыть микрофон после ухода из чата.
	early [32]string
	next  int
}

type session struct {
	id      string
	ctx     context.Context
	cancel  context.CancelFunc
	opening bool
	finish  chan struct{}
	stopped chan struct{}
	pcm     []byte
	err     error
}

func New(start func(ctx context.Context, write func([]byte), fail func(error)) (func() error, error),
	transcribe func(ctx context.Context, pcm []byte, progress func(string)) (string, error),
	state func(id, state, message string), level func(id string, level float64)) *Manager {
	return &Manager{start: start, transcribe: transcribe, state: state, level: level}
}

func validID(id string) bool {
	if len(id) == 0 || len(id) > 128 {
		return false
	}
	for i := range len(id) {
		if id[i] < '!' || id[i] > '~' {
			return false
		}
	}
	return true
}

func (m *Manager) Start(id string) error {
	if !validID(id) {
		return errors.New("Неверный идентификатор голосового запроса")
	}
	m.mu.Lock()
	if m.closed {
		m.mu.Unlock()
		return context.Canceled
	}
	for _, cancelled := range m.early {
		if cancelled == id {
			m.mu.Unlock()
			return context.Canceled
		}
	}
	if m.current != nil {
		m.mu.Unlock()
		return errors.New("Голосовой запрос уже выполняется")
	}
	ctx, cancel := context.WithCancel(context.Background())
	s := &session{id: id, ctx: ctx, cancel: cancel, opening: true, finish: make(chan struct{}), stopped: make(chan struct{})}
	m.current = s
	m.mu.Unlock()

	// Разрешение на запись может ждать пользователя. Отмена доступна
	// с момента регистрации, до системного вызова и во время него.
	mic, release := context.WithCancel(ctx)
	b := newRecording()
	stop, err := m.start(mic, b.write, b.fail)
	m.mu.Lock()
	s.opening = false
	m.mu.Unlock()
	if err != nil || stop == nil || ctx.Err() != nil {
		if stop != nil {
			_ = stop()
		}
		release()
		return m.stopped(s, b.take(), errOpen)
	}
	go m.record(s, b, stop, release)
	return nil
}

// Синхронный Stop уже завершился. Только теперь можно отдать буфер
// ожидающему Finish или удалить его при отмене и ошибке устройства.
func (m *Manager) stopped(s *session, pcm []byte, err error) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if s.ctx.Err() != nil {
		err = s.ctx.Err()
	}
	if err != nil {
		clear(pcm)
		m.current = nil
		s.cancel()
	} else {
		s.pcm = pcm
	}
	s.err = err
	close(s.stopped)
	return err
}

func (m *Manager) Finish(id string) (string, error) {
	m.mu.Lock()
	s := m.current
	if s == nil || s.id != id || s.ctx.Err() != nil {
		m.mu.Unlock()
		return "", context.Canceled
	}
	select {
	case <-s.finish:
		m.mu.Unlock()
		return "", errors.New("Запись уже отправлена на распознавание")
	default:
		close(s.finish)
	}
	m.mu.Unlock()
	<-s.stopped
	m.mu.Lock()
	pcm := s.pcm
	s.pcm = nil
	m.mu.Unlock()
	if s.err != nil {
		return "", s.err
	}
	// До этого момента данные хранились только в окне. Отныне буфер
	// принадлежит Finish, чтобы Cancel не стирал его во время чтения.
	var text string
	err := errSilent
	if s.ctx.Err() == nil && peak(pcm) > noise {
		text, err = m.transcribe(s.ctx, pcm, func(message string) {
			if m.state != nil && s.ctx.Err() == nil {
				m.state(id, "progress", message)
			}
		})
		text = strings.TrimSpace(text)
		if err == nil && text == "" {
			err = errors.New("Не удалось распознать речь. Повторите запись")
		}
	}
	clear(pcm)
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.current == s {
		m.current = nil
	}
	if s.ctx.Err() != nil {
		err = s.ctx.Err()
	}
	s.cancel()
	if err != nil {
		return "", err
	}
	return text, nil
}

func (m *Manager) Cancel(id string) error {
	if !validID(id) {
		return nil
	}
	m.mu.Lock()
	s := m.current
	if s == nil || s.id != id {
		m.early[m.next] = id
		m.next = (m.next + 1) % len(m.early)
		m.mu.Unlock()
		return nil
	}
	s.cancel()
	opening := s.opening
	m.mu.Unlock()
	if !opening {
		m.discard(s)
	}
	return nil
}

func (m *Manager) discard(s *session) {
	<-s.stopped
	m.mu.Lock()
	defer m.mu.Unlock()
	clear(s.pcm)
	s.pcm = nil
	if m.current == s {
		m.current = nil
	}
}

func (m *Manager) Shutdown() {
	m.mu.Lock()
	m.closed = true
	s := m.current
	if s != nil {
		s.cancel()
	}
	m.mu.Unlock()
	if s != nil {
		m.discard(s)
	}
}
