package acp

import (
	"encoding/json"
	"strconv"
	"strings"
	"sync"
	"time"

	"stroka/internal/usecase/agents"
)

type childMeta struct {
	Child *struct{ ID, ParentID, Title string } `json:"opencode/child-session"`
}

func (c *client) openCode() bool { return c.agent == "opencode" || c.agent == "deepseek" }

// Единственный читатель stdout маршрутизирует ответы текущему RPC.
// У запросов прав отдельная очередь. Ожидание решения не блокирует
// загрузку истории и завершение основного хода.
type clientStream struct {
	mu       sync.Mutex
	current  *incoming
	prompt   string
	roots    map[string]string
	stopped  chan struct{}
	err      error
	qwen     map[string]*backgroundTurn
	openCode map[string]*openCodeFollow
}

type incoming struct {
	messages           chan message
	finished           chan struct{}
	id, thread, replay string
}

func (c *client) WatchBackground(ask agents.BackgroundAsk, answer agents.BackgroundUpdate) {
	if (!c.openCode() && c.agent != "qwen" && c.agent != "codex") || c.stream != nil || c.done == nil {
		return
	}
	stream := &clientStream{roots: map[string]string{}, stopped: make(chan struct{})}
	if c.agent == "qwen" {
		stream.qwen = make(map[string]*backgroundTurn)
	}
	if c.openCode() {
		stream.openCode = make(map[string]*openCodeFollow)
	}
	c.stream = stream
	go c.listen(stream, ask, answer)
}

func (s *clientStream) begin(x *exchange, method string, params object) func() {
	in := &incoming{messages: make(chan message), finished: make(chan struct{}), id: strconv.Itoa(x.seq + 1)}
	if method == "turn/start" {
		in.thread = x.session
	}
	if method == "session/load" {
		in.replay, _ = params["sessionId"].(string)
	}
	s.mu.Lock()
	if method == "session/prompt" && x.session != "" {
		// В том же чате Qwen сначала заканчивает уже принятый автоматический ход.
		s.prompt = x.session
		if t := s.qwen[x.session]; t != nil && t.done != nil {
			s.mu.Unlock()
			select {
			case <-t.done:
			case <-s.stopped:
			}
			s.mu.Lock()
		}
		s.roots[x.session] = x.session
		if s.openCode != nil {
			if s.openCode[x.session] == nil {
				s.openCode[x.session] = &openCodeFollow{parents: make(map[string]string)}
			}
			s.openCode[x.session].started = time.Now().UnixMilli()
		}
	}
	s.current = in
	s.mu.Unlock()
	x.in = in
	return func() {
		s.mu.Lock()
		s.current = nil
		s.prompt = ""
		s.mu.Unlock()
		close(in.finished)
		x.in = nil
	}
}

// Для вложенного задания родителем может быть другой субагент.
// Цепочка должна начинаться с чата, которому в этом процессе отправляли запрос.
func (s *clientStream) remember(root, parent, child string) {
	if s == nil || root == "" || child == "" || child == root {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.roots[parent] == root && s.roots[child] == "" {
		s.roots[child] = root
	}
}

func (c *client) listen(s *clientStream, ask agents.BackgroundAsk, answer agents.BackgroundUpdate) {
	s.err = c.scanError()
	var permissions sync.Map // ID встречного RPC → канал отмены формы OpenCode.
	if s.openCode != nil {
		defer s.disconnectChildren(answer)
		defer permissions.Range(func(_, done any) bool {
			close(done.(chan struct{}))
			return true
		})
	}
	defer close(s.stopped)
	turns := make(liveCodexTurns)
	defer turns.close()
	queue := make(chan func() error, 8)
	go func() {
		for {
			select {
			case <-s.stopped:
				return
			case <-c.done:
				return
			case reply := <-queue:
				if reply() != nil {
					c.Close()
					return
				}
			}
		}
	}()
	for c.scan.Scan() {
		var msg message
		if json.Unmarshal(c.scan.Bytes(), &msg) != nil {
			s.err = errProtocol
			return
		}
		if c.agent == "qwen" {
			handled, err := c.qwenMessage(s, msg, answer)
			if err != nil {
				s.err = err
				return
			}
			if handled {
				continue
			}
		}
		s.mu.Lock()
		in := s.current
		// Вслед за ответом на session/prompt Qwen может немедленно запросить
		// продолжение. Снимаем занятость до чтения следующего сообщения.
		if in != nil && msg.Method == "" && string(msg.ID) == in.id {
			s.prompt = ""
		}
		s.mu.Unlock()
		if s.openCode != nil && msg.Method == "$/cancel_request" && len(msg.ID) == 0 {
			var p struct{ RequestID json.RawMessage }
			if json.Unmarshal(msg.Params, &p) == nil {
				if done, ok := permissions.LoadAndDelete(string(p.RequestID)); ok {
					close(done.(chan struct{}))
				}
			}
			continue
		}
		if s.openCode != nil && s.openCodeMessage(&msg, answer) {
			continue
		}
		var reply func() error
		if c.agent == "codex" {
			turns.observe(in, msg)
			if len(msg.ID) > 0 && strings.HasSuffix(msg.Method, "/requestApproval") {
				reply = turns.permission(c, msg, ask)
			}
		} else if msg.Method == "session/request_permission" && len(msg.ID) > 0 {
			done := s.stopped
			id := string(msg.ID)
			if s.openCode != nil {
				// Регистрируем до постановки в очередь. CLI может отозвать запрос
				// раньше, чем пользователь ответит на предыдущую форму.
				done = make(chan struct{})
				if _, duplicate := permissions.LoadOrStore(id, done); duplicate {
					continue
				}
			}
			reply = func() error {
				outcome := c.permissionOutcome(s, msg, ask, done)
				if s.openCode != nil && !permissions.CompareAndDelete(id, done) {
					return nil
				}
				return c.send(object{"jsonrpc": "2.0", "id": msg.ID, "result": object{"outcome": outcome}})
			}
		}
		if reply != nil {
			select {
			case queue <- reply:
			case <-c.done:
				return
			}
			continue
		}
		if in != nil {
			select {
			case in.messages <- msg:
				continue
			case <-in.finished:
			case <-c.done:
				return
			}
		}
		if msg.Method != "" && len(msg.ID) > 0 {
			if err := c.respond(msg, nil); err != nil {
				return
			}
		}
	}
	s.err = c.scanError()
}

func (c *client) permissionOutcome(s *clientStream, msg message, ask agents.BackgroundAsk, done <-chan struct{}) any {
	p := approval{language: c.language}
	var outcome any = object{"outcome": "cancelled"}
	select {
	case <-done:
		return outcome
	default:
	}
	if json.Unmarshal(msg.Params, &p) == nil && p.SessionID != "" {
		sub := p.ToolCall.Meta.Child
		s.mu.Lock()
		root := s.roots[p.SessionID]
		known := root != ""
		if sub != nil && c.openCode() {
			root = s.roots[sub.ParentID]
			known = root != "" && sub.ID != "" && sub.ID != sub.ParentID && sub.ID != root &&
				(p.SessionID == root || p.SessionID == sub.ParentID || p.SessionID == sub.ID) &&
				(s.roots[sub.ID] == "" || s.roots[sub.ID] == root)
		}
		s.mu.Unlock()
		if known && (sub == nil || c.openCode()) {
			if sub != nil {
				s.remember(root, sub.ParentID, sub.ID)
			}
			outcome = p.acpPermission(func(title string, choices []agents.Choice) string {
				if sub == nil && root != p.SessionID {
					title = p.t("Субагент") + " · " + p.SessionID + "\n" + title
				} else if sub != nil {
					label := strings.TrimSpace(sub.Title)
					if label == "" {
						label = sub.ID
					}
					title = p.t("Субагент") + " · " + label + "\n" + title
				}
				return ask(done, root, title, choices)
			})
		}
	}
	return outcome
}
