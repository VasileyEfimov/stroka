package acp

import (
	"crypto/sha256"
	"strings"

	"stroka/internal/usecase/agents"
)

// В старом дочернем чате ACP может вернуть только историю. Сопоставляем
// последнее поручение с вызовом subagent, не присваивая ему прошлый ответ.
type childReplay struct {
	seq     uint64
	prompt  [sha256.Size]byte
	stage   string
	pending map[string]bool
}

func (s *clientStream) childReplay(parent string, sub agents.Child) childReplay {
	if s == nil || sub.Parent != parent {
		return childReplay{}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if f := s.openCode[parent]; f != nil {
		if launch, ok := f.reused[sub.ID]; ok && sub.Updated >= launch.started {
			return childReplay{seq: f.progress[sub.ID].Seq, prompt: launch.prompt}
		}
	}
	return childReplay{}
}

func (r *childReplay) text(kind, text string) {
	if r.seq == 0 {
		return
	}
	switch kind {
	case "user_message_chunk":
		r.stage, r.pending = "", nil
		if sha256.Sum256([]byte(strings.TrimSpace(text))) == r.prompt {
			r.stage = "question"
		}
	case "agent_message_chunk":
		if r.stage != "" && len(r.pending) == 0 && strings.TrimSpace(text) != "" {
			r.stage = "answer"
		}
	}
}

// У инструмента без результата возможны и работа, и ожидание прав.
// Не выдаём запись из истории за событие выполняющегося процесса.
func (r *childReplay) tool(id, status string) {
	if r.stage == "" || id == "" {
		return
	}
	switch status {
	case "pending", "in_progress":
		if r.pending == nil {
			r.pending = make(map[string]bool)
		}
		r.pending[id] = true
		r.stage = "tool"
	case "failed", "cancelled", "canceled", "completed":
		delete(r.pending, id)
		if len(r.pending) == 0 {
			r.stage = "toolDone"
			if status != "completed" {
				r.stage = "toolFailed"
			}
		}
	}
}
