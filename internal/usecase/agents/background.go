package agents

import (
	"context"
	"errors"
	"path/filepath"
	"slices"
	"strconv"
)

// Процесс CLI живёт дольше одного хода. Запрос прав может поступить
// после его завершения, в том числе при просмотре другого разговора.
type BackgroundAsk func(done <-chan struct{}, chat, detail string, choices []Choice) string

type BackgroundUpdate func(kind, chat, turn, text string)

const permissionPrefix = "permission-"

// Один номер изменения позволяет сопоставить снимок и живое событие.
type ChildProgress struct {
	State   string `json:"state"`
	Seq     uint64 `json:"seq"`
	Updated int64  `json:"updated"`
	Stage   string `json:"stage,omitempty"`
	Attempt int    `json:"attempt,omitempty"`
	HTTP    int    `json:"http,omitempty"`
	RetryAt int64  `json:"retryAt,omitempty"`
}

type Child struct {
	Observation string         `json:"observation,omitempty"`
	CanReload   bool           `json:"canReload,omitempty"`
	Updated     int64          `json:"updated,omitempty"`
	Progress    *ChildProgress `json:"progress,omitempty"`
	ID          string         `json:"id"`
	Parent      string         `json:"parent"`
	Title       string         `json:"title"`
	Lines       []Line         `json:"lines,omitempty"`
}

type pendingPermission struct {
	scope   key
	owner   *session
	choices []Choice
	reply   chan string
	done    <-chan struct{}
}

// Вызывается под m.mu. Между отзывом запроса клиентом и удалением
// из карты ответ уже недопустим, даже если интерфейс ещё видит форму.
func (p pendingPermission) active(m *Manager) bool {
	if m.closed || p.owner.stopping || m.sessions[p.scope] != p.owner {
		return false
	}
	select {
	case <-p.done:
		return false
	default:
		return true
	}
}

func (m *Manager) watch(s *session, agent, root string, emit func(Event)) {
	watcher, ok := s.client.(interface {
		WatchBackground(BackgroundAsk, BackgroundUpdate)
	})
	if !ok {
		return
	}
	scope := key{agent, filepath.Clean(root)}
	watcher.WatchBackground(func(done <-chan struct{}, chat, detail string, choices []Choice) string {
		p := pendingPermission{scope, s, choices, make(chan string, 1), done}
		m.mu.Lock()
		if !p.active(m) {
			m.mu.Unlock()
			return Skip
		}
		m.nextPermission++
		id := permissionPrefix + strconv.Itoa(m.nextPermission)
		if m.background == nil {
			m.background = make(map[string]pendingPermission)
		}
		m.background[id] = p
		m.mu.Unlock()
		event := Event{ID: id, Ticket: 1, Kind: "permission", Text: detail, Choices: choices, Agent: agent, Root: root, Chat: chat}
		emit(event)
		choice := Skip
		select {
		case choice = <-p.reply:
		case <-done:
		}
		m.mu.Lock()
		delete(m.background, id)
		m.mu.Unlock()
		emit(Event{ID: id, Kind: "permissionClosed", Agent: agent, Root: root, Chat: chat})
		return choice
	}, func(kind, chat, turn, text string) {
		m.mu.Lock()
		// При ошибке основного запроса withClient уже мог снять сеанс.
		// В новый процесс события старого подключения не передаём.
		active := !m.closed && (m.sessions[scope] == s || kind == "childOffline" && m.sessions[scope] == nil)
		m.mu.Unlock()
		if active {
			emit(Event{ID: turn, Kind: kind, Agent: agent, Root: root, Chat: chat, Text: text})
		}
	})
}

// Ответ принимается ровно один раз и только пока подключён тот же клиент.
func (m *Manager) answerBackground(id string, ticket int, choice string, p pendingPermission) bool {
	if ticket != 1 || !p.active(m) || (choice != Skip && !slices.ContainsFunc(p.choices, func(c Choice) bool { return c.Value == choice })) {
		return false
	}
	delete(m.background, id)
	p.reply <- choice
	return true
}

func (m *Manager) Children(id, agent, root, parent, child string) (children []Child, err error) {
	if parent == "" || (agent != "opencode" && agent != "deepseek") {
		return nil, errors.New("Укажите основной чат OpenCode")
	}
	var readErr error
	err = m.withClient(id, agent, root, "", false, func(_ context.Context, s *session) error {
		reader, ok := s.client.(interface {
			Children(string, string) ([]Child, error)
		})
		if !ok {
			return errors.New("Клиент не поддерживает дочерние чаты")
		}
		children, readErr = reader.Children(parent, child)
		// Отказ в чтении одного задания не должен убивать основной процесс
		// вместе с работой остальных субагентов и формой подтверждения.
		if readErr != nil && s.client.PID() == 0 {
			return readErr
		}
		return nil
	})
	if err == nil {
		err = readErr
	}
	return
}
