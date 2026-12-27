package acp

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"stroka/internal/usecase/agents"
)

func (c *client) Prompt(ctx context.Context, chat, text string, update func(string, string), ask agents.Ask) error {
	x := exchange{client: c, update: update, ask: ask}
	timer := time.AfterFunc(60*time.Second, c.Close)
	defer timer.Stop()
	if err := x.initialize(); err != nil {
		return err
	}
	if chat == "" {
		if c.prepared != "" {
			c.session = c.prepared
		} else {
			if err := x.newSession(); err != nil {
				return err
			}
		}
		c.prepared = ""
		if config := c.codexSettings[""]; config != nil {
			c.codexSettings[c.session] = config
			delete(c.codexSettings, "")
		}
	} else {
		if err := c.ensureChat(chat); err != nil {
			return err
		}
		c.session = chat
	}
	c.loaded[c.session] = true
	update("session", c.session)
	timer.Stop()
	if err := ctx.Err(); err != nil {
		return err
	}
	if c.agent == "codex" {
		return x.codex(ctx, text)
	}
	// В OpenCode 2.5 имя инструмента есть только в первом событии.
	// Пока нет подтверждённого дочернего сеанса, учитываем все попытки
	// запуска по отдельности. Отказ одной не скрывает остальные.
	launches := make(map[string]bool)
	confirmed, visible := false, false
	announce := func() {
		show := confirmed || len(launches) != 0
		if show == visible {
			return
		}
		visible = show
		if show {
			update("children", x.session)
		} else {
			update("childrenFailed", x.session)
		}
	}
	x.notify = func(msg message) (bool, error) {
		var p struct {
			SessionID string
			Update    struct {
				SessionUpdate string
				Meta          childMeta `json:"_meta"`
				acpTool
			}
		}
		if msg.Method != "session/update" || json.Unmarshal(msg.Params, &p) != nil || p.SessionID != x.session {
			return false, nil
		}
		u := p.Update
		// Текст дочернего сеанса читается отдельно по запросу пользователя.
		if sub := u.Meta.Child; c.openCode() && sub != nil {
			c.stream.remember(x.session, sub.ParentID, sub.ID)
			if sub.ParentID == x.session && sub.ID != "" && sub.ID != x.session {
				confirmed = true
				announce()
			}
			if u.SessionUpdate == "agent_message_chunk" {
				return false, nil
			}
		}
		switch u.SessionUpdate {
		case "agent_message_chunk":
			x.messageContent(u.Content)
		case "tool_call", "tool_call_update":
			if launches[u.ToolCallID] && u.Name == "" {
				u.Name = "subagent"
			}
			op := u.operation()
			if c.openCode() && u.Meta.Child == nil {
				x.observeTask(x.session, u.acpTool)
				if op.ID != "" && op.Kind == "subagent" {
					switch u.Status {
					case "failed", "cancelled", "canceled":
						delete(launches, op.ID)
					case "completed":
						confirmed = true
						delete(launches, op.ID)
					default:
						launches[op.ID] = true
					}
					announce()
				}
			}
			x.operation(op)
		}
		return false, nil
	}
	var result struct{ StopReason string }
	if err := x.call("session/prompt", object{"sessionId": c.session, "prompt": []object{{"type": "text", "text": text}}}, &result); err != nil {
		return err
	}
	if result.StopReason != "end_turn" {
		return errors.New("Агент не завершил ответ. Проверьте доступ к модели и лимиты")
	}
	return nil
}

func (x *exchange) codex(ctx context.Context, text string) error {
	var start struct{ Turn struct{ ID string } }
	params := object{"threadId": x.session, "input": []object{{"type": "text", "text": text}}}
	if config := x.codexSettings[x.session]; config != nil {
		config.apply(params)
	}
	// Один канал от отправки turn/start до turn/completed. Иначе события
	// между ответом на RPC и входом в x.read могут потеряться.
	if x.stream != nil {
		defer x.stream.begin(x, "turn/start", nil)()
	}
	err := x.call("turn/start", params, &start)
	if err != nil {
		return err
	}
	if start.Turn.ID == "" {
		return errProtocol
	}
	x.beginTurn(ctx, start.Turn.ID)
	defer x.finishTurn()
	x.update("ready", "")
	streamed := map[string]bool{}
	commands := map[string]*commandOutput{}
	x.notify = func(msg message) (bool, error) {
		var p struct {
			ThreadID, TurnID, ItemID, Delta string
			Turn                            struct{ ID, Status string }
			Item                            codexItem
			Changes                         []codexEdit
		}
		if json.Unmarshal(msg.Params, &p) != nil || p.ThreadID != x.session {
			return false, nil
		}
		if msg.Method == "turn/completed" && p.Turn.ID == start.Turn.ID {
			if p.Turn.Status != "completed" {
				return false, errors.New("Codex не завершил ответ. Проверьте вход, сеть и лимиты")
			}
			return true, nil
		}
		if p.TurnID != start.Turn.ID {
			return false, nil
		}
		switch msg.Method {
		case "item/commandExecution/outputDelta":
			if out := commands[p.ItemID]; out != nil && !x.omitted {
				out.push(x, p.ItemID, p.Delta, false)
			}
		case "item/agentMessage/delta":
			streamed[p.ItemID] = true
			x.update("text", p.Delta)
		case "item/started", "item/completed":
			if p.Item.Type == "agentMessage" {
				if msg.Method == "item/completed" && !streamed[p.Item.ID] {
					x.update("text", p.Item.Text)
				}
			} else {
				if p.Item.Type == "collabAgentToolCall" && len(p.Item.AgentsStates) > 0 {
					for thread, state := range p.Item.AgentsStates {
						x.operation(operation{ID: "agent:" + thread, Kind: "subagent", Model: p.Item.Model, State: state.Status, Output: state.Message})
					}
					break
				}
				op := p.Item.operation()
				if op.Kind == "execute" {
					if msg.Method == "item/started" {
						commands[op.ID] = &commandOutput{}
					} else {
						if out := commands[op.ID]; out != nil && op.Output == "" {
							out.push(x, op.ID, "", true)
						}
						delete(commands, op.ID)
					}
				}
				if op.State == "" {
					if msg.Method == "item/completed" {
						op.State = "completed"
					} else {
						op.State = "inProgress"
					}
				}
				x.operation(op)
			}
		case "item/fileChange/patchUpdated":
			x.operation(codexItem{ID: p.ItemID, Type: "fileChange", Changes: p.Changes}.operation())
		}
		return false, nil
	}
	return x.read("", nil)
}
