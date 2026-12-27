package agents

import (
	"context"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

type stub struct{ opened, closed atomic.Int32 }

func (f *stub) Available() map[string]bool { return nil }
func (f *stub) Open(agent, root, key string) (Client, error) {
	f.opened.Add(1)
	return &fake{stub: f}, nil
}

type fake struct {
	*stub
	stopped atomic.Bool
}

func (f *fake) PID() int { return 73 }

func (f *fake) Close() {
	if !f.stopped.Swap(true) {
		f.closed.Add(1)
	}
}
func (f *fake) Settings(string, string, string) (Settings, error) { return Settings{}, nil }
func (f *fake) Steer(context.Context, string) (bool, error)       { return false, nil }
func (f *fake) Login(context.Context, func(string, string)) error { return nil }
func (f *fake) Chats(string) (Page, error)                        { return Page{}, nil }
func (f *fake) Load(string) ([]Line, error)                       { return nil, nil }
func (f *fake) Prompt(ctx context.Context, chat, text string, update func(string, string), ask Ask) error {
	update("session", "thread")
	if ask("Действие", []Choice{{Value: "once"}}) == "once" {
		update("text", text)
		update("text", "!")
	}
	return ctx.Err()
}
func TestScopeApprovalAndShutdown(t *testing.T) {
	f := new(stub)
	m := New(f)
	root := t.TempDir()
	events := make(chan Event, 8)
	emit := func(e Event) { events <- e }
	result := make(chan string, 1)
	start := func(id string) Event {
		t.Helper()
		go func() {
			answer, _ := m.Run(id, "codex", root, "Да", "", emit)
			result <- answer.Text
		}()
		// Панели нужен ID чата даже при остановке до первого ответа.
		if e := <-events; e.Kind != "session" || e.ID != id || e.Text != "thread" {
			t.Fatal("не получен идентификатор чата", e)
		}
		return <-events
	}
	p := start("first")
	if m.PIDs()[73] != "codex" {
		t.Fatal("сеанс отсутствует в диагностике")
	}
	if _, err := m.Run("second", "codex", root, "Да", "", emit); err == nil {
		t.Fatal("параллельное сообщение в одном диалоге")
	}
	if len(p.Choices) != 1 || m.Answer(p.ID, p.Ticket, "always") || m.Answer(p.ID, p.Ticket+1, "once") || m.Answer("other", p.Ticket, "once") || !m.Answer(p.ID, p.Ticket, "once") || m.Answer(p.ID, p.Ticket, "once") {
		t.Fatal("неверная область разрешения")
	}
	if answer := <-result; answer != "Да!" {
		t.Fatal(answer)
	}
	<-events
	start("next")
	m.Stop("next")
	if answer := <-result; answer != "" {
		t.Fatal(answer)
	}
	if f.opened.Load() != 1 || f.closed.Load() != 1 {
		t.Fatal("повторное использование и остановка")
	}
	start("third")
	done := make(chan struct{})
	go func() { m.Shutdown(); close(done) }()
	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("зависание при закрытии")
	}
	if f.closed.Load() != 2 {
		t.Fatal("не закрыт сеанс")
	}
	if err := m.Login("x", "codex", root, "", emit); err == nil {
		t.Fatal("вход после закрытия")
	}
}

type chatClient struct {
	*fake
	started   chan struct{}
	release   chan struct{}
	forgotten string
}

func (c *chatClient) ChangeChat(ctx context.Context, chat, action, title string) error {
	close(c.started)
	select {
	case <-c.release:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}
func (c *chatClient) ForgetChat(chat string) { c.forgotten = chat }

func TestChangeChatGuards(t *testing.T) {
	f := new(stub)
	m := New(f)
	defer m.Shutdown()
	root := t.TempDir()
	for _, tc := range [][3]string{{"", "delete", ""}, {"id", "other", ""}, {"id", "delete", "test"}, {"id", "rename", "  "}, {"id", "rename", "a\nb"}, {"id", "rename", strings.Repeat("я", 161)}} {
		if m.ChangeChat("a", "codex", root, tc[0], tc[1], tc[2]) == nil || f.opened.Load() != 0 {
			t.Fatal(tc)
		}
	}
	first := &chatClient{fake: &fake{stub: f}, started: make(chan struct{}), release: make(chan struct{})}
	second := &chatClient{fake: &fake{stub: f}}
	m.sessions[key{"opencode", root}] = &session{client: first}
	m.sessions[key{"deepseek", root}] = &session{client: second}
	result := make(chan error, 1)
	go func() { result <- m.ChangeChat("one", "opencode", root, "ses_a", "delete", "") }()
	select {
	case <-first.started:
	case <-time.After(time.Second):
		t.Fatal("не запущено")
	}
	for _, a := range []string{"opencode", "deepseek"} {
		if _, err := m.Chats("list", a, root, ""); err == nil {
			t.Fatal("одновременный доступ к истории", a)
		}
	}
	close(first.release)
	if err := <-result; err != nil || second.forgotten != "ses_a" {
		t.Fatal(err, second.forgotten)
	}
	if _, err := m.Chats("list", "deepseek", root, ""); err != nil {
		t.Fatal(err)
	}
}

func TestStopBeforePermissionAnswer(t *testing.T) {
	m := New(new(stub))
	defer m.Shutdown()
	_, err := m.Run("first", "codex", t.TempDir(), "Да", "", func(e Event) {
		if e.Kind == "permission" {
			m.Stop(e.ID)
			if m.Answer(e.ID, e.Ticket, "once") {
				t.Fatal("получен ответ после остановки")
			}
		}
	})
	if err != context.Canceled {
		t.Fatal(err)
	}
}

func TestPermissionIDScope(t *testing.T) {
	m := New(new(stub))
	defer m.Shutdown()
	root := t.TempDir()
	var previous Event
	respond := func(e Event) {
		if e.Kind == "permission" {
			if previous.ID != "" && m.Answer(previous.ID, previous.Ticket, "once") {
				t.Fatal("старый ответ принят для другого клиента")
			}
			if !m.Answer(e.ID, e.Ticket, "once") {
				t.Fatal("потерян действующий запрос")
			}
			previous = e
		}
	}
	if _, err := m.Run("permission-1", "codex", root, "Да", "", respond); err == nil {
		t.Fatal("запрос занял идентификатор фоновой формы")
	}
	for _, agent := range []string{"codex", "qwen"} {
		if _, err := m.Run("repeat", agent, root, "Да", "", respond); err != nil {
			t.Fatal(err)
		}
	}
}

type permissionClient struct {
	*fake
	ask BackgroundAsk
}

func (c *permissionClient) WatchBackground(ask BackgroundAsk, _ BackgroundUpdate) {
	c.ask = ask
}

// Пока обработчик события не вернулся, запрос ещё есть в карте.
// Ответ должен потерять силу сразу после отзыва, остановки или смены процесса.
func TestBackgroundPermissionBeforeCleanup(t *testing.T) {
	for _, action := range []string{"отзыв", "остановка", "повторный вход"} {
		t.Run(action, func(t *testing.T) {
			f := new(stub)
			m := New(f)
			defer m.Shutdown()
			c := &permissionClient{fake: &fake{stub: f}}
			root := t.TempDir()
			s := &session{client: c}
			m.sessions[key{"qwen", root}] = s
			done := make(chan struct{})
			asked := false
			m.watch(s, "qwen", root, func(e Event) {
				if e.Kind != "permission" {
					return
				}
				asked = true
				switch action {
				case "отзыв":
					close(done)
				case "остановка":
					s.id, s.cancel = "active", func() {}
					m.Stop(s.id)
					defer close(done)
				case "повторный вход":
					if err := m.Login("login", "qwen", root, "", func(Event) {}); err != nil {
						t.Fatal(err)
					}
					defer close(done)
				}
				if m.Answer(e.ID, e.Ticket, "once") {
					t.Fatal("подтверждён устаревший запрос")
				}
			})
			if c.ask(done, "chat", "pwd", []Choice{{Value: "once", AutoApprove: true}}) != Skip || !asked {
				t.Fatal("ожидался пропуск запроса")
			}
		})
	}
}
