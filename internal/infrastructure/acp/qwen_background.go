package acp

import (
	"encoding/json"
	"strings"

	"stroka/internal/usecase/agents"
)

// Сам Qwen формирует продолжение после завершения фонового задания.
// Не отправляем session/prompt повторно и не прогоняем служебный текст через основной ответ.
type backgroundTurn struct {
	id, task string
	done     chan struct{}
	text     strings.Builder
	overflow bool
}

type qwenTurn struct {
	SessionID, Source, TurnID, TaskID string
}

func (c *client) qwenMessage(s *clientStream, msg message, answer agents.BackgroundUpdate) (bool, error) {
	switch msg.Method {
	case "_qwencode/start_turn":
		if len(msg.ID) == 0 {
			return true, nil
		}
		var p qwenTurn
		accepted := false
		if json.Unmarshal(msg.Params, &p) == nil && p.Source == "background_notification" && p.SessionID != "" && p.TaskID != "" && p.TurnID != "" {
			s.mu.Lock()
			prev := s.qwen[p.SessionID]
			if s.roots[p.SessionID] == p.SessionID && s.prompt != p.SessionID && (prev == nil || prev.done == nil && prev.id != p.TurnID) {
				s.qwen[p.SessionID] = &backgroundTurn{id: p.TurnID, task: p.TaskID, done: make(chan struct{})}
				accepted = true
			}
			s.mu.Unlock()
		}
		return true, c.send(object{"jsonrpc": "2.0", "id": msg.ID, "result": object{"accepted": accepted}})
	case "session/update":
		var p struct {
			SessionID string
			Update    struct {
				SessionUpdate string
				Content       struct{ Type, Text string }
				Meta          struct {
					Source, ParentToolCallID string
					BackgroundTask           struct{ TaskID, TurnID string }
				} `json:"_meta"`
			}
		}
		if json.Unmarshal(msg.Params, &p) != nil || p.Update.SessionUpdate != "agent_message_chunk" {
			return false, nil
		}
		meta := p.Update.Meta
		if meta.Source != "background_notification_response" {
			return meta.Source == "background_task_completed" || meta.ParentToolCallID != "", nil
		}
		t := s.qwen[p.SessionID]
		if t != nil && t.done != nil && t.id == meta.BackgroundTask.TurnID && t.task == meta.BackgroundTask.TaskID && p.Update.Content.Type == "text" {
			text := p.Update.Content.Text
			if t.text.Len()+len(text) > 2<<20 {
				t.overflow = true
			} else if !t.overflow {
				t.text.WriteString(text)
			}
		}
		return true, nil
	case "_qwencode/end_turn":
		var p qwenTurn
		if json.Unmarshal(msg.Params, &p) != nil || p.Source != "background_notification" {
			return true, nil
		}
		t := s.qwen[p.SessionID]
		if t != nil && t.done != nil && t.id == p.TurnID {
			text := t.text.String()
			if t.overflow {
				text = "Фоновый ответ Qwen превысил 2 МиБ"
			}
			if strings.TrimSpace(text) != "" {
				answer("backgroundAnswer", p.SessionID, t.id, text)
			}
			s.mu.Lock()
			s.qwen[p.SessionID] = &backgroundTurn{id: t.id}
			close(t.done)
			s.mu.Unlock()
		}
		return true, nil
	}
	return false, nil
}
