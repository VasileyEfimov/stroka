package usecase

import (
	"encoding/base64"
	"errors"
	"io"
	"sync"
)

// TerminalProcess изолирует системный PTY/ConPTY от сценариев и моста GUI.
type TerminalProcess interface {
	io.ReadWriteCloser
	PID() int
	Resize(int, int) error
	Wait() error
}
type TerminalFactory interface {
	Start(string, int, int) (TerminalProcess, string, error)
}
type TerminalInfo struct {
	ID    int    `json:"id"`
	Shell string `json:"shell"`
}
type TerminalOutput struct {
	Data   string `json:"data"`
	More   bool   `json:"more,omitempty"`
	Exited bool   `json:"exited"`
}
type terminalSession struct {
	process TerminalProcess
	mu      sync.Mutex
	output  []byte
	space   *sync.Cond
	closing bool
	exited  bool
	done    chan struct{}
}
type Terminals struct {
	mu       sync.Mutex
	notify   func(int)
	factory  TerminalFactory
	sessions map[int]*terminalSession
	next     int
	closed   bool
}

func NewTerminals(factory TerminalFactory) *Terminals {
	return &Terminals{factory: factory, sessions: make(map[int]*terminalSession)}
}

// OnReady устанавливается до Open. Сигнал не несёт текст оболочки.
func (t *Terminals) OnReady(notify func(int)) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.notify = notify
}

func (s *terminalSession) stop() {
	s.mu.Lock()
	s.closing = true
	s.space.Broadcast()
	s.mu.Unlock()
	_ = s.process.Close()
}

func terminalSize(cols, rows int) bool { return cols >= 2 && cols <= 1000 && rows >= 1 && rows <= 500 }
func (t *Terminals) Open(directory string, cols, rows int) (TerminalInfo, error) {
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.closed {
		return TerminalInfo{}, errors.New("Терминалы остановлены")
	}
	if !terminalSize(cols, rows) {
		return TerminalInfo{}, errors.New("Недопустимый размер терминала")
	}
	if len(t.sessions) >= 16 {
		return TerminalInfo{}, errors.New("Доступно не более 16 терминалов")
	}
	p, shell, err := t.factory.Start(directory, cols, rows)
	if err != nil {
		return TerminalInfo{}, err
	}
	t.next++
	id := t.next
	s := &terminalSession{process: p, done: make(chan struct{})}
	s.space = sync.NewCond(&s.mu)
	t.sessions[id] = s
	notify := t.notify
	signal := func() {
		if notify != nil {
			notify(id)
		}
	}
	// Чтение не зависит от видимости панели. Ограничение защищает память при шумном процессе.
	go func() {
		defer close(s.done)
		buffer := make([]byte, 16384)
		for {
			n, err := p.Read(buffer)
			if n > 0 {
				s.mu.Lock()
				// Медленный WebView приостанавливает только чтение своего PTY.
				// Не выбрасываем начало пачки и не разрываем управляющие последовательности.
				for !s.closing && len(s.output)+n > 1<<20 {
					s.space.Wait()
				}
				if s.closing {
					s.mu.Unlock()
					break
				}
				empty := len(s.output) == 0
				s.output = append(s.output, buffer[:n]...)
				s.mu.Unlock()
				if empty {
					signal()
				}
			}
			if err != nil {
				break
			}
		}
		_ = p.Wait()
		_ = p.Close()
		s.mu.Lock()
		s.exited = true
		closing := s.closing
		s.mu.Unlock()
		if !closing {
			signal()
		}
	}()
	return TerminalInfo{ID: id, Shell: shell}, nil
}
func (t *Terminals) session(id int) (*terminalSession, error) {
	t.mu.Lock()
	defer t.mu.Unlock()
	s := t.sessions[id]
	if s == nil {
		return nil, errors.New("Терминал не найден")
	}
	return s, nil
}
func (t *Terminals) Poll(id int) (TerminalOutput, error) {
	s, err := t.session(id)
	if err != nil {
		return TerminalOutput{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	// Ограничиваем работу WebView за одно чтение. Остаток заберёт клиент
	// после разбора порции, не дожидаясь нового сигнала из непустого PTY.
	n := min(len(s.output), 64<<10)
	more := n < len(s.output)
	out := TerminalOutput{Data: base64.StdEncoding.EncodeToString(s.output[:n]), More: more, Exited: s.exited && !more}
	s.output = s.output[n:]
	if !more {
		s.output = nil
	}
	s.space.Signal()
	return out, nil
}
func (t *Terminals) Write(id int, data string) error {
	if len(data) > 65536 {
		return errors.New("Слишком большой ввод терминала")
	}
	s, err := t.session(id)
	if err != nil {
		return err
	}
	n, err := s.process.Write([]byte(data))
	if err == nil && n != len(data) {
		return io.ErrShortWrite
	}
	return err
}
func (t *Terminals) Resize(id, cols, rows int) error {
	if !terminalSize(cols, rows) {
		return errors.New("Недопустимый размер терминала")
	}
	s, err := t.session(id)
	if err != nil {
		return err
	}
	return s.process.Resize(cols, rows)
}
func (t *Terminals) Close(id int) error {
	t.mu.Lock()
	s := t.sessions[id]
	if s == nil {
		t.mu.Unlock()
		return errors.New("Терминал не найден")
	}
	if len(t.sessions) == 1 {
		t.mu.Unlock()
		return errors.New("Последнюю вкладку терминала закрыть нельзя")
	}
	delete(t.sessions, id)
	t.mu.Unlock()
	s.stop()
	<-s.done
	return nil
}

// PIDs связывает живые оболочки со стабильными номерами вкладок.
// Доступ к буферу PTY и процессам дочерних команд здесь не нужен.
func (t *Terminals) PIDs() map[int]int {
	t.mu.Lock()
	defer t.mu.Unlock()
	result := make(map[int]int, len(t.sessions))
	for id, s := range t.sessions {
		s.mu.Lock()
		if !s.exited && !s.closing {
			result[s.process.PID()] = id
		}
		s.mu.Unlock()
	}
	return result
}
func (t *Terminals) Shutdown() {
	t.mu.Lock()
	t.closed = true
	sessions := t.sessions
	t.sessions = make(map[int]*terminalSession)
	t.mu.Unlock()
	for _, s := range sessions {
		s.stop()
	}
	for _, s := range sessions {
		<-s.done
	}
}
