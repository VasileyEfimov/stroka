// Package agents управляет диалогами одного окна. Протокол клиента и WebView
// не влияют на выбор сеанса и проверку разрешений.
package agents

import (
	"context"
	"errors"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf16"
)

type Factory interface {
	Available() map[string]bool
	Open(agent, root, apiKey string) (Client, error)
}

type Client interface {
	PID() int
	Settings(chat, control, value string) (Settings, error)
	Steer(ctx context.Context, text string) (bool, error)
	Login(ctx context.Context, update func(kind, text string)) error
	Chats(cursor string) (Page, error)
	Load(chat string) ([]Line, error)
	Prompt(ctx context.Context, chat, text string, update func(kind, text string), ask Ask) error
	// Close должен также прерывать заблокированное чтение или запись.
	Close()
}

type Chat struct {
	ID      string `json:"id"`
	Title   string `json:"title"`
	Updated int64  `json:"updated"`
}
type Page struct {
	CanRename bool    `json:"canRename"`
	CanDelete bool    `json:"canDelete"`
	Children  []Child `json:"-"`
	Chats     []Chat  `json:"chats"`
	Cursor    string  `json:"cursor"`
}
type Line struct {
	HistoryTruncated bool   `json:"historyTruncated,omitempty"`
	HasChildren      bool   `json:"hasChildren,omitempty"`
	Steered          bool   `json:"steered,omitempty"`
	ReadOnly         bool   `json:"readOnly,omitempty"`
	Kind             string `json:"kind"`
	Text             string `json:"text"`
}
type Result struct {
	HasChildren bool   `json:"hasChildren,omitempty"`
	Text        string `json:"text"`
	Chat        string `json:"chat"`
}

// Ask возвращает только ключ показанного варианта или пропуск.
// Правило Codex и идентификаторы вариантов ACP остаются у адаптера.
type Ask func(detail string, choices []Choice) string

const Skip = "skip"

type Event struct {
	Agent   string   `json:"agent,omitempty"`
	Root    string   `json:"root,omitempty"`
	Chat    string   `json:"chat,omitempty"`
	Choices []Choice `json:"choices,omitempty"`
	ID      string   `json:"id"`
	Kind    string   `json:"kind"`
	Text    string   `json:"text"`
	Ticket  int      `json:"ticket,omitempty"`
}

type key struct{ agent, root string }
type session struct {
	changing bool
	stopping bool
	steer    func(string) (bool, error)
	client   Client
	id       string
	cancel   context.CancelFunc
	reply    chan string
	choices  []Choice
	ticket   int
}

type Manager struct {
	background     map[string]pendingPermission
	nextPermission int
	factory        Factory
	mu             sync.Mutex
	sessions       map[key]*session
	closed         bool
	wg             sync.WaitGroup
}

func New(f Factory) *Manager                  { return &Manager{factory: f, sessions: make(map[key]*session)} }
func (m *Manager) Available() map[string]bool { return m.factory.Available() }

// PIDs возвращает только имена клиентов, без путей, аргументов и сообщений.
func (m *Manager) PIDs() map[int]string {
	m.mu.Lock()
	defer m.mu.Unlock()
	out := make(map[int]string)
	for k, s := range m.sessions {
		if s.client != nil {
			if pid := s.client.PID(); pid > 0 {
				out[pid] = k.agent
			}
		}
	}
	return out
}

func (m *Manager) Chats(id, agent, root, cursor string) (page Page, err error) {
	err = m.withClient(id, agent, root, "", false, func(ctx context.Context, s *session) error {
		page, err = s.client.Chats(cursor)
		return err
	})
	return
}

// OpenCode и DeepSeek используют общую историю при разных ACP-процессах.
// Вызывается под m.mu. Обычные запросы двух клиентов остаются независимы.
func (m *Manager) sharedHistory(k key) *session {
	switch k.agent {
	case "opencode":
		return m.sessions[key{"deepseek", k.root}]
	case "deepseek":
		return m.sessions[key{"opencode", k.root}]
	}
	return nil
}

// Для переименования и удаления используем тот же канал, что и для
// истории. Отказ клиента изменить чат не должен прерывать фоновый ответ.
func (m *Manager) ChangeChat(id, agent, root, chat, action, title string) error {
	title = strings.TrimSpace(title)
	if chat == "" || len(chat) > 512 || (action != "rename" && action != "delete") || (action == "delete" && title != "") {
		return errors.New("Недопустимая команда истории")
	}
	if action == "rename" && (title == "" || len(title) > 640 || len(utf16.Encode([]rune(title))) > 160 || strings.IndexFunc(title, unicode.IsControl) >= 0 || strings.ContainsAny(title, "\u2028\u2029")) {
		return errors.New("Введите название чата в одну строку до 160 символов")
	}
	var changeErr error
	err := m.withClient(id, agent, root, "", false, func(ctx context.Context, s *session) error {
		editor, ok := s.client.(interface {
			ChangeChat(context.Context, string, string, string) error
		})
		if !ok {
			changeErr = errors.New("Клиент не поддерживает изменение чатов")
			return nil
		}
		m.mu.Lock()
		peer := m.sharedHistory(key{agent, filepath.Clean(root)})
		if peer != nil && peer.id != "" {
			m.mu.Unlock()
			changeErr = errors.New("Дождитесь окончания запроса OpenCode или DeepSeek")
			return nil
		}
		s.changing = true
		m.mu.Unlock()
		changeErr = editor.ChangeChat(ctx, chat, action, title)
		if changeErr == nil && action == "delete" && peer != nil {
			if cache, ok := peer.client.(interface{ ForgetChat(string) }); ok {
				cache.ForgetChat(chat)
			}
		}
		if changeErr != nil && s.client.PID() == 0 {
			return changeErr
		}
		return nil
	})
	if err != nil {
		return err
	}
	return changeErr
}

func (m *Manager) Load(id, agent, root, chat string) (lines []Line, err error) {
	err = m.withClient(id, agent, root, "", false, func(ctx context.Context, s *session) error {
		lines, err = s.client.Load(chat)
		return err
	})
	return
}

func (m *Manager) Run(id, agent, root, text, chat string, emit func(Event)) (result Result, runErr error) {
	if strings.TrimSpace(text) == "" || len(text) > 128<<10 {
		return result, errors.New("Укажите проект и сообщение до 128 КиБ")
	}
	runErr = m.withClient(id, agent, root, "", false, func(ctx context.Context, s *session) error {
		var err error
		var answer strings.Builder
		var pending strings.Builder
		var last time.Time
		// При быстрой генерации не посылаем отдельное событие на каждый токен.
		// В конце RPC возвращаем полный текст, включая последнюю порцию.
		flush := func() {
			if pending.Len() == 0 {
				return
			}
			emit(Event{ID: id, Kind: "text", Text: pending.String()})
			pending.Reset()
			last = time.Now()
		}
		update := func(kind, v string) {
			if ctx.Err() != nil {
				return
			}
			if kind == "session" {
				result.Chat = v
				// При остановке Wails возвращает ошибку без результата.
				// Передаём ID открытого чата, пока запрос ещё выполняется.
				emit(Event{ID: id, Kind: kind, Text: v})
				return
			}
			// Вызов Wails может завершиться раньше доставки последнего события.
			if (kind == "children" || kind == "childrenFailed") && v != "" && v == result.Chat {
				result.HasChildren = kind == "children"
			}
			if kind == "text" {
				if answer.Len()+len(v) > 2<<20 {
					err = errors.New("Ответ агента превысил 2 МиБ")
					s.cancel()
					return
				}
				answer.WriteString(v)
				pending.WriteString(v)
				if time.Since(last) >= 40*time.Millisecond {
					flush()
				}
			} else {
				flush()
				emit(Event{ID: id, Kind: kind, Text: v})
			}
		}
		ask := func(detail string, choices []Choice) string {
			flush()
			reply := make(chan string, 1)
			m.mu.Lock()
			if ctx.Err() != nil {
				m.mu.Unlock()
				return Skip
			}
			// Старый ответ остаётся недействительным даже при повторном
			// использовании id после переподключения или смены клиента.
			m.nextPermission++
			s.ticket = m.nextPermission
			ticket := s.ticket
			s.reply, s.choices = reply, choices
			m.mu.Unlock()
			emit(Event{ID: id, Kind: "permission", Text: detail, Ticket: ticket, Choices: choices})
			select {
			case v := <-reply:
				if ctx.Err() == nil {
					return v
				}
			case <-ctx.Done():
			}
			return Skip
		}

		m.mu.Lock()
		cli := s.client
		s.steer = func(v string) (bool, error) { return cli.Steer(ctx, v) }
		m.mu.Unlock()
		m.watch(s, agent, root, emit)
		clientErr := s.client.Prompt(ctx, chat, text, update, ask)
		result.Text = answer.String()
		if err != nil {
			return err
		}
		return clientErr
	})
	return
}

func (m *Manager) Login(id, agent, root, secret string, emit func(Event)) error {
	if !(agent == "codex" && secret == "" || agent == "qwen" && len(secret) <= 4096 && !strings.ContainsAny(secret, "\x00\r\n")) {
		return errors.New("Недопустимый способ входа")
	}
	return m.withClient(id, agent, root, strings.TrimSpace(secret), true, func(ctx context.Context, s *session) error {
		return s.client.Login(ctx, func(kind, text string) {
			if ctx.Err() == nil {
				emit(Event{ID: id, Kind: kind, Text: text})
			}
		})
	})
}

// Список, восстановление, авторизация и ход диалога используют один канал CLI.
// Закрытие окна и отмена должны прерывать и незавершённое чтение истории.
func (m *Manager) withClient(id, agent, root, secret string, login bool, run func(context.Context, *session) error) error {
	if id == "" || len(id) > 128 || !filepath.IsAbs(root) {
		return errors.New("Откройте каталог проекта")
	}
	k := key{agent, filepath.Clean(root)}
	m.mu.Lock()
	// Пространство идентификаторов фоновых форм принадлежит менеджеру.
	if m.closed || strings.HasPrefix(id, permissionPrefix) || m.find(id) != nil {
		m.mu.Unlock()
		return errors.New("Окно закрыто или запрос уже запущен")
	}
	if peer := m.sharedHistory(k); peer != nil && peer.changing {
		m.mu.Unlock()
		return errors.New("Дождитесь изменения истории OpenCode")
	}
	s := m.sessions[k]
	if s == nil {
		if len(m.sessions) >= 8 {
			m.mu.Unlock()
			return errors.New("Открыто 8 сеансов. Отключите один из клиентов через меню чатов")
		}
		s = &session{}
		m.sessions[k] = s
	}
	if s.id != "" {
		m.mu.Unlock()
		return errors.New("Дождитесь ответа агента")
	}
	// При повторном входе старые запросы прав остаются привязаны
	// к прежнему процессу, даже пока он ещё завершает работу.
	var previous Client
	if login && s.client != nil {
		previous = s.client
		s = &session{}
		m.sessions[k] = s
	}
	ctx, cancel := context.WithCancel(context.Background())
	s.steer = nil
	s.id, s.cancel = id, cancel
	m.wg.Add(1)
	m.mu.Unlock()
	defer m.wg.Done()
	defer cancel()
	var err error
	if previous != nil {
		previous.Close()
	}
	if s.client == nil {
		var cli Client
		cli, err = m.factory.Open(agent, k.root, secret)
		m.mu.Lock()
		s.client = cli
		m.mu.Unlock()
	}

	if err == nil {
		stop := context.AfterFunc(ctx, s.client.Close)
		err = run(ctx, s)
		stop()
		if ctx.Err() != nil && err != nil {
			err = ctx.Err()
		}
	}
	m.mu.Lock()
	if ctx.Err() != nil && err == nil {
		err = ctx.Err()
	}
	if err != nil {
		delete(m.sessions, k)
	} else {
		s.id = ""
		s.changing = false
		s.cancel = nil
	}
	m.mu.Unlock()
	if err != nil && s.client != nil {
		s.client.Close()
	}
	return err
}

// Вызывается под m.mu. Один идентификатор принадлежит только одному запросу.
func (m *Manager) find(id string) *session {
	for _, s := range m.sessions {
		if id != "" && s.id == id {
			return s
		}
	}
	return nil
}

func (m *Manager) Answer(id string, ticket int, choice string) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	if p, ok := m.background[id]; ok {
		return m.answerBackground(id, ticket, choice, p)
	}
	s := m.find(id)
	if s == nil || s.stopping || s.reply == nil || s.ticket != ticket {
		return false
	}
	if choice != Skip && !slices.ContainsFunc(s.choices, func(o Choice) bool { return o.Value == choice }) {
		return false
	}
	s.reply <- choice
	s.reply, s.choices = nil, nil
	return true
}

func (m *Manager) Stop(id string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if s := m.find(id); s != nil {
		s.stopping = true
		s.cancel()
	}
}

func (m *Manager) Reset(agent, root string) error {
	k := key{agent, filepath.Clean(root)}
	m.mu.Lock()
	s := m.sessions[k]
	if s != nil && s.id != "" {
		m.mu.Unlock()
		return errors.New("Сначала остановите запрос")
	}
	delete(m.sessions, k)
	m.mu.Unlock()
	if s != nil {
		s.client.Close()
	}
	return nil
}

func (m *Manager) Shutdown() {
	m.mu.Lock()
	m.closed = true
	var idle []Client
	for k, s := range m.sessions {
		if s.cancel != nil {
			s.cancel()
		} else {
			idle = append(idle, s.client)
		}
		delete(m.sessions, k)
	}
	m.mu.Unlock()
	for _, c := range idle {
		c.Close()
	}
	m.wg.Wait()
}
