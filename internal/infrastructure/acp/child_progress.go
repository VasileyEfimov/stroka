package acp

import (
	"encoding/json"
	"sync/atomic"
	"time"

	"stroka/internal/usecase/agents"
)

// Номер общий для процессов в окне. Поздний снимок не отменяет
// более новое событие после повторного поручения в том же чате.
var childSequence atomic.Uint64

// Ни текст размышлений, ни ответ провайдера, ни команда в статус не попадают.
func childActivity(kind, status string, retry json.RawMessage) (agents.ChildProgress, bool) {
	var p agents.ChildProgress
	switch kind {
	case "agent_message_chunk":
		p.Stage = "answer"
	case "agent_thought_chunk":
		p.Stage = "thinking"
	case "tool_call", "tool_call_update":
		p.Stage = "tool"
		switch status {
		case "completed":
			p.Stage = "toolDone"
		case "failed", "cancelled", "canceled":
			p.Stage = "toolFailed"
		}
	case "session_info_update":
		if len(retry) == 0 {
			return p, false
		}
		if string(retry) == "null" {
			p.Stage = "resumed"
			break
		}
		var r struct {
			Attempt     int
			NextRetryAt time.Time
			Error       struct{ Status int }
		}
		if json.Unmarshal(retry, &r) != nil {
			return p, false
		}
		p.Stage = "retry"
		if r.Attempt > 0 {
			p.Attempt = r.Attempt
		}
		if r.Error.Status >= 100 && r.Error.Status < 600 {
			p.HTTP = r.Error.Status
		}
		if !r.NextRetryAt.IsZero() {
			p.RetryAt = r.NextRetryAt.UnixMilli()
		}
	default:
		return p, false
	}
	return p, true
}

func (s *clientStream) childProgress(root, child string) *agents.ChildProgress {
	if s == nil {
		return nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if f := s.openCode[root]; f != nil {
		if progress, ok := f.progress[child]; ok {
			return &progress
		}
	}
	return nil
}

// События читает единственная горутина stdout. Для частых фрагментов
// одного типа достаточно раз в секунду обновлять время активности в окне.
func (s *clientStream) publishChild(p openCodeChild, progress agents.ChildProgress, emit agents.BackgroundUpdate) {
	root, child := p.RootSessionID, p.ChildSessionID
	s.mu.Lock()
	f := s.openCode[root]
	if f == nil {
		s.mu.Unlock()
		return
	}
	if f.progress == nil {
		f.progress = make(map[string]agents.ChildProgress)
	}
	last := f.progress[child]
	if p.launch.child == child && child != "" {
		if f.reused == nil {
			f.reused = make(map[string]childLaunch)
		}
		f.reused[child] = p.launch
		progress.Stage = "reused"
	} else {
		delete(f.reused, child)
	}
	progress.Updated = time.Now().UnixMilli()
	if progress.State == "" {
		if last.State != "running" && last.State != "created" ||
			last.Stage == progress.Stage && progress.Stage != "retry" && progress.Updated-last.Updated < 1000 {
			s.mu.Unlock()
			return
		}
		progress.State = last.State
	}
	progress.Seq = childSequence.Add(1)
	f.progress[child] = progress
	s.mu.Unlock()
	data, _ := json.Marshal(progress)
	emit("childStatus", root, child, string(data))
}

func (s *clientStream) disconnectChildren(emit agents.BackgroundUpdate) {
	s.mu.Lock()
	var events []agents.Event
	for root, f := range s.openCode {
		for child, last := range f.progress {
			if last.State != "running" && last.State != "created" && last.State != "unknown" {
				continue
			}
			p := agents.ChildProgress{State: "offline", Seq: childSequence.Add(1), Updated: last.Updated}
			f.progress[child] = p
			data, _ := json.Marshal(p)
			events = append(events, agents.Event{Chat: root, ID: child, Text: string(data)})
		}
	}
	s.mu.Unlock()
	for _, e := range events {
		emit("childOffline", e.Chat, e.ID, e.Text)
	}
}
