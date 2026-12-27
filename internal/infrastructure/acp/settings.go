package acp

import (
	"encoding/json"
	"errors"
	"strings"
	"time"

	"stroka/internal/usecase/agents"
)

type configChoice struct {
	Value, Name, Description string
	Options                  []configChoice
}

func (c *client) Settings(chat, control, value string) (agents.Settings, error) {
	timer := time.AfterFunc(45*time.Second, c.Close)
	defer timer.Stop()
	x := exchange{client: c}
	if err := x.initialize(); err != nil {
		return agents.Settings{}, err
	}
	if err := c.ensureChat(chat); err != nil {
		return agents.Settings{}, err
	}
	if c.agent == "codex" {
		return x.codexOptions(chat, control, value)
	}
	if chat == "" {
		if c.prepared == "" {
			if err := x.newSession(); err != nil {
				return agents.Settings{}, err
			}
			c.prepared = c.session
		}
		chat = c.prepared
	}
	controls := c.controls(chat)
	if control != "" {
		if !validChoice(controls, control, value) {
			return agents.Settings{}, errors.New("Параметр недоступен для текущего клиента")
		}
		var result struct{ ConfigOptions []configOption }
		if err := x.call("session/set_config_option", object{"sessionId": chat, "configId": control, "value": value}, &result); err != nil {
			return agents.Settings{}, err
		}
		if len(result.ConfigOptions) == 0 {
			return agents.Settings{}, errProtocol
		}
		if control == "model" {
			delete(c.usage, chat)
		}
		c.options[chat] = result.ConfigOptions
		controls = c.controls(chat)
	}
	return agents.Settings{Controls: controls, Usage: c.usage[chat]}, nil
}

// Только для нового сеанса Qwen с обычным режимом. Вариант auto
// поручает оценку действий клиенту. Не включаем yolo и не меняем план.
func (x *exchange) preferAutoMode() {
	controls := x.controls(x.session)
	if !validChoice(controls, "mode", "auto") {
		return
	}
	for _, control := range controls {
		if control.ID != "mode" || control.Value != "default" {
			continue
		}
		var result struct{ ConfigOptions []configOption }
		if x.call("session/set_config_option", object{"sessionId": x.session, "configId": "mode", "value": "auto"}, &result) == nil && len(result.ConfigOptions) > 0 {
			x.options[x.session] = result.ConfigOptions
		}
		return
	}
}

func validChoice(controls []agents.Control, id, value string) bool {
	for _, cfg := range controls {
		if cfg.ID != id {
			continue
		}
		for _, o := range cfg.Options {
			if o.Value == value {
				return true
			}
		}
	}
	return false
}

func (c *client) controls(chat string) []agents.Control {
	var controls []agents.Control
	for _, cfg := range c.options[chat] {
		current, ok := cfg.CurrentValue.(string)
		if !ok {
			continue
		}
		opt := agents.Control{ID: cfg.ID, Name: cfg.Name, Value: current}
		var add func([]configChoice)
		add = func(entries []configChoice) {
			for _, o := range entries {
				if len(o.Options) > 0 {
					add(o.Options)
					continue
				}
				if c.agent == "deepseek" && cfg.ID == "model" && !strings.HasPrefix(o.Value, "deepseek/") {
					continue
				}
				if o.Value != "" {
					opt.Options = append(opt.Options, agents.Choice{Value: o.Value, Name: o.Name, Description: o.Description})
				}
			}
		}
		add(cfg.Options)
		if len(opt.Options) > 0 {
			controls = append(controls, opt)
		}
	}
	return controls
}

// При пересчёте контекста важен размер последнего обращения к модели.
// Накопленные расходы всех ходов в этом индикаторе дали бы ложное переполнение.
func (x *exchange) observe(msg message) {
	var id string
	var usage agents.Usage
	switch msg.Method {
	case "thread/tokenUsage/updated":
		var p struct {
			ThreadID   string
			TokenUsage struct {
				ModelContextWindow int64
				Last               struct{ TotalTokens int64 }
			}
		}
		if json.Unmarshal(msg.Params, &p) != nil {
			return
		}
		id = p.ThreadID
		usage = agents.Usage{Used: p.TokenUsage.Last.TotalTokens, Size: p.TokenUsage.ModelContextWindow}
	case "session/update":
		var p struct {
			SessionID string
			Update    struct {
				SessionUpdate string
				Used, Size    int64
				ConfigOptions []configOption
			}
		}
		if json.Unmarshal(msg.Params, &p) != nil {
			return
		}
		id = p.SessionID
		if p.Update.SessionUpdate == "config_option_update" && len(p.Update.ConfigOptions) > 0 {
			x.options[id] = p.Update.ConfigOptions
		}
		if p.Update.SessionUpdate != "usage_update" {
			return
		}
		usage = agents.Usage{Used: p.Update.Used, Size: p.Update.Size}
	default:
		return
	}
	if id == "" || usage.Size <= 0 || usage.Used < 0 {
		return
	}
	x.usage[id] = &usage
	if x.update != nil && id == x.session {
		raw, _ := json.Marshal(usage)
		x.update("usage", string(raw))
	}
}
