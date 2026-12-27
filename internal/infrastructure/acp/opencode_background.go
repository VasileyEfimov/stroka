package acp

import (
	"crypto/sha256"
	"encoding/json"
	"strings"
	"time"

	"stroka/internal/usecase/agents"
)

// Уведомления OpenCode 2 относятся к подключению. После end_turn клиент
// может снова вызвать тот же дочерний чат и продолжить ответ родителя.
type openCodeFollow struct {
	progress map[string]agents.ChildProgress
	parents  map[string]string // Только живые связи. Чтение истории их не создаёт.
	reused   map[string]childLaunch
	started  int64

	// Дальше пишет только читатель stdout. Не накапливаем текст ответа в Go.
	lastPulse  time.Time
	launches   map[string]childLaunch
	message    string
	bytes      int
	operations exchange
}

// Для сверки истории достаточно отпечатка задания. Сам промпт не храним.
type childLaunch struct {
	child   string
	prompt  [sha256.Size]byte
	started int64
}

func (s *clientStream) followsChildren(chat string, legacy bool) bool {
	if s == nil {
		return false
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	f := s.openCode[chat]
	if f == nil {
		return false
	}
	// У 2.5.1 без подписки на детей после end_turn нет и продолжения
	// родителя. Явный выбор из истории позволяет получить его поздний ответ.
	return len(f.parents) != 0 || len(f.progress) != 0 && (!legacy || len(f.reused) != len(f.progress))
}

func (t acpTool) backgroundChild() string {
	var result struct {
		Metadata struct{ SessionID, Status string }
	}
	if t.Status == "completed" && json.Unmarshal(t.RawOutput, &result) == nil && result.Metadata.Status == "running" {
		return result.Metadata.SessionID
	}
	return ""
}

type openCodeChild struct {
	launch                                         childLaunch
	RootSessionID, ChildSessionID, ParentSessionID string
	Type, Status                                   string
	Update                                         json.RawMessage
}

func (s *clientStream) observeChild(p openCodeChild) bool {
	root, parent, child := p.RootSessionID, p.ParentSessionID, p.ChildSessionID
	s.mu.Lock()
	defer s.mu.Unlock()
	f := s.openCode[root]
	if f == nil || child == "" || child == parent || child == root || s.roots[parent] != root ||
		(s.roots[child] != "" && s.roots[child] != root) ||
		(f.parents[child] != "" && f.parents[child] != parent) {
		return false
	}
	s.roots[child] = root
	f.parents[child] = parent
	return true
}

// Возвращаем false, когда сообщение остаётся у обычного обработчика RPC.
// История session/load и живой ответ другого чата могут идти вперемешку.
func (s *clientStream) openCodeMessage(msg *message, emit agents.BackgroundUpdate) bool {
	if len(msg.ID) != 0 {
		return false
	}
	switch msg.Method {
	case "opencode/session/child_update":
		var p openCodeChild
		if json.Unmarshal(msg.Params, &p) != nil {
			return true
		}
		if p.Type == "status" {
			switch p.Status {
			case "created", "running", "completed", "failed", "interrupted":
				if s.observeChild(p) {
					s.publishChild(p, agents.ChildProgress{State: p.Status}, emit)
				}
			}
			return true
		}
		var u struct {
			SessionUpdate, Status string
			Meta                  struct {
				childMeta
				Retry json.RawMessage `json:"opencode/retry"`
			} `json:"_meta"`
		}
		if p.Type != "update" || json.Unmarshal(p.Update, &u) != nil ||
			u.Meta.Child == nil || u.Meta.Child.ID != p.ChildSessionID ||
			u.Meta.Child.ParentID != p.ParentSessionID || !s.observeChild(p) {
			return true
		}
		if activity, ok := childActivity(u.SessionUpdate, u.Status, u.Meta.Retry); ok {
			s.publishChild(p, activity, emit)
		}
		// Карточки инструментов в основной ленте относятся только к активному ходу.
		if u.SessionUpdate != "tool_call" && u.SessionUpdate != "tool_call_update" {
			return true
		}
		s.mu.Lock()
		active := s.prompt == p.RootSessionID
		s.mu.Unlock()
		if !active {
			return true
		}
		msg.Method = "session/update"
		msg.Params, _ = json.Marshal(object{"sessionId": p.RootSessionID, "update": p.Update})
		return false
	case "session/update":
	default:
		return false
	}

	var p struct {
		SessionID string
		Update    struct {
			SessionUpdate, MessageID string
			Meta                     childMeta `json:"_meta"`
			acpTool
		}
	}
	if json.Unmarshal(msg.Params, &p) != nil {
		return false
	}
	root, u := p.SessionID, p.Update
	s.mu.Lock()
	f := s.openCode[root]
	replay := s.current != nil && s.current.replay == root
	active := s.prompt == root
	var started int64
	if active && f != nil {
		started = f.started
	}
	s.mu.Unlock()
	if f == nil || replay || u.Meta.Child != nil {
		return false
	}
	switch u.SessionUpdate {
	case "agent_thought_chunk":
		if active {
			return false
		}
		// Передаём только признак работы, без содержания рассуждений.
		if time.Since(f.lastPulse) >= 5*time.Second {
			f.lastPulse = time.Now()
			emit("backgroundActivity", root, "", "")
		}
		return true
	case "agent_message_chunk":
		if active {
			return false
		}
		var content struct{ Type, Text string }
		if u.MessageID == "" || json.Unmarshal(u.Content, &content) != nil || content.Type != "text" || content.Text == "" {
			return true
		}
		if f.message != u.MessageID {
			f.message, f.bytes = u.MessageID, 0
		}
		if f.bytes <= 2<<20 {
			f.bytes += len(content.Text)
			if f.bytes > 2<<20 {
				content.Text = "\nФоновый ответ OpenCode превысил 2 МиБ"
			}
			emit("backgroundChunk", root, u.MessageID, content.Text)
		}
		return true
	case "tool_call", "tool_call_update":
		launch, tracked := f.launches[u.ToolCallID]
		if !tracked && u.Name == "subagent" && u.ToolCallID != "" {
			if f.launches == nil {
				f.launches = make(map[string]childLaunch)
			}
			// В базе CLI вопрос может появиться раньше первого tool_call в ACP.
			launch.started, tracked = started, true
			if launch.started == 0 {
				launch.started = time.Now().UnixMilli()
			}
		}
		if tracked {
			u.Name = "subagent"
			var input struct{ SessionID, Prompt string }
			if json.Unmarshal(u.RawInput, &input) == nil && input.Prompt != "" {
				launch.child = input.SessionID
				launch.prompt = sha256.Sum256([]byte(strings.TrimSpace(input.Prompt)))
			}
			switch u.Status {
			case "completed", "failed", "cancelled", "canceled":
				delete(f.launches, u.ToolCallID)
			default:
				f.launches[u.ToolCallID] = launch
			}
			// Старый дочерний чат после перезапуска может быть виден в
			// session/list, хотя подписки на его работу у CLI уже нет.
			if child := u.backgroundChild(); child != "" && child != root && f.parents[child] == "" {
				notice := openCodeChild{RootSessionID: root, ChildSessionID: child}
				if launch.child == child {
					notice.launch = launch
				}
				s.publishChild(notice, agents.ChildProgress{State: "unknown"}, emit)
			}
		}
		if active {
			f.operations = exchange{}
			return false
		}
		id := u.ToolCallID
		f.operations.update = func(_ string, value string) {
			emit("backgroundOperation", root, id, value)
		}
		f.operations.operation(u.operation())
		return true
	}
	return false
}
