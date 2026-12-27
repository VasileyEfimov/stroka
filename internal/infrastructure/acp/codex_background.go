package acp

import (
	"encoding/json"

	"stroka/internal/usecase/agents"
)

// Только читатель stdout меняет карту. В очередь формы уходит ссылка
// на конкретный ход, даже если в том же потоке уже начнётся следующий.
type liveCodexTurns map[string]*liveCodexTurn

type liveCodexTurn struct {
	id, rootTurn, chat string
	done               chan struct{}
}

func (ts liveCodexTurns) finish(thread string) {
	if turn := ts[thread]; turn != nil {
		delete(ts, thread)
		close(turn.done)
	}
}

func (ts liveCodexTurns) close() {
	for thread := range ts {
		ts.finish(thread)
	}
}

func (ts liveCodexTurns) observe(in *incoming, msg message) {
	// Основной ход подтверждает только ответ на наш turn/start.
	if msg.Method == "" && in != nil && in.thread != "" && string(msg.ID) == in.id && msg.Error == nil {
		var start struct{ Turn struct{ ID string } }
		if json.Unmarshal(msg.Result, &start) == nil && start.Turn.ID != "" {
			ts.finish(in.thread)
			ts[in.thread] = &liveCodexTurn{start.Turn.ID, start.Turn.ID, in.thread, make(chan struct{})}
		}
		return
	}
	if msg.Method != "turn/started" && msg.Method != "turn/completed" && msg.Method != "thread/closed" {
		return
	}
	var p struct {
		ThreadID string
		Turn     struct{ ID, RootTurnID string }
	}
	if json.Unmarshal(msg.Params, &p) != nil || p.ThreadID == "" {
		return
	}
	current := ts[p.ThreadID]
	if msg.Method == "thread/closed" || current != nil && current.id == p.Turn.ID {
		if msg.Method != "turn/started" {
			ts.finish(p.ThreadID)
		}
		return
	}
	if msg.Method != "turn/started" {
		return
	}
	ts.finish(p.ThreadID)
	if p.Turn.ID == "" || p.Turn.RootTurnID == "" || p.Turn.RootTurnID == p.Turn.ID {
		return
	}
	// Дочерний ход может пережить ответ родителя. Вложенное задание
	// сохраняет rootTurnId и привязку к тому же исходному чату.
	for _, parent := range ts {
		if parent.rootTurn == p.Turn.RootTurnID && parent.chat != p.ThreadID {
			ts[p.ThreadID] = &liveCodexTurn{p.Turn.ID, parent.rootTurn, parent.chat, make(chan struct{})}
			return
		}
	}
}

func (ts liveCodexTurns) permission(c *client, msg message, ask agents.BackgroundAsk) func() error {
	p := approval{language: c.language}
	if json.Unmarshal(msg.Params, &p) != nil {
		return nil
	}
	t := ts[p.ThreadID]
	if t == nil || p.TurnID != t.id && !(p.TurnID == "" && p.ThreadID == t.chat) {
		return nil
	}
	return func() error {
		result := p.codexDecision(msg.Method, func(title string, choices []agents.Choice) string {
			select {
			case <-t.done:
				return agents.Skip
			default:
			}
			if p.ThreadID != t.chat {
				title = p.t("Субагент") + " · " + p.ThreadID + "\n" + title
			}
			return ask(t.done, t.chat, title, choices)
		})
		select {
		case <-t.done:
			return nil
		default:
			return c.respond(msg, result)
		}
	}
}
