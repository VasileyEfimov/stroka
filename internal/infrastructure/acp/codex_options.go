package acp

import (
	"encoding/json"
	"errors"
	"slices"

	"stroka/internal/usecase/agents"
)

type modelInfo struct {
	Model, DisplayName, DefaultReasoningEffort, DefaultServiceTier string
	Hidden, IsDefault                                              bool
	SupportedReasoningEfforts                                      []struct{ ReasoningEffort, Description string }
	ServiceTiers                                                   []struct{ ID, Name, Description string }
	AdditionalSpeedTiers                                           []string
}

type codexConfig struct {
	autoReview                 bool
	models                     []modelInfo
	modes                      []agents.Choice
	model, effort, speed, mode string
	changed                    map[string]bool
}

func (x *exchange) codexOptions(chat, control, value string) (agents.Settings, error) {
	cfg := x.codexSettings[chat]
	if control == "" || cfg == nil {
		var account struct {
			Account            *struct{}
			RequiresOpenAIAuth bool
		}
		if err := x.call("account/read", object{"refreshToken": false}, &account); err != nil {
			return agents.Settings{}, err
		}
		if account.Account == nil && account.RequiresOpenAIAuth {
			return agents.Settings{NeedsLogin: true}, nil
		}
	}
	if cfg == nil {
		cfg = &codexConfig{changed: make(map[string]bool), mode: "default"}
		p := object{}
		for {
			var result struct {
				Data       []modelInfo
				NextCursor string
			}
			if err := x.call("model/list", p, &result); err != nil {
				return agents.Settings{}, err
			}
			for _, m := range result.Data {
				if m.Hidden || m.Model == "" {
					continue
				}
				cfg.models = append(cfg.models, m)
				if m.IsDefault || cfg.model == "" {
					cfg.model = m.Model
				}
			}
			if result.NextCursor == "" || p["cursor"] == result.NextCursor {
				break
			}
			p["cursor"] = result.NextCursor
		}
		var modes struct{ Data []struct{ Name, Mode string } }
		if x.call("collaborationMode/list", object{}, &modes) == nil {
			for _, m := range modes.Data {
				if m.Mode != "" {
					cfg.modes = append(cfg.modes, agents.Choice{Value: m.Mode, Name: m.Name})
				}
			}
		}
		// Декодируем только поля, которые потребуются панели. Остальной профиль остаётся в CLI.
		var defaults struct {
			Config struct {
				Model    string
				Effort   string          `json:"model_reasoning_effort"`
				Tier     string          `json:"service_tier"`
				Reviewer json.RawMessage `json:"approvals_reviewer"`
				Policy   json.RawMessage `json:"approval_policy"`
			}
		}
		if x.call("config/read", object{"cwd": x.root}, &defaults) == nil {
			if defaults.Config.Model != "" {
				cfg.model = defaults.Config.Model
			}
			cfg.effort = defaults.Config.Effort
			cfg.speed = defaults.Config.Tier
			// Отсутствие поля у старого клиента отличается от явного null.
			// Не меняем заданную проверку и настройки возобновлённого чата.
			policy := string(defaults.Config.Policy)
			cfg.autoReview = chat == "" && string(defaults.Config.Reviewer) == "null" && (policy == "null" || policy == `"on-request"`)
		}
		if resumed := x.resumed[chat]; resumed.Model != "" {
			cfg.model = resumed.Model
			cfg.effort = resumed.ReasoningEffort
			cfg.speed = resumed.ServiceTier
			if resumed.CollaborationMode.Mode != "" {
				cfg.mode = resumed.CollaborationMode.Mode
			}
		}
		x.codexSettings[chat] = cfg
	}
	if control != "" {
		if !validChoice(cfg.controls(), control, value) {
			return agents.Settings{}, errors.New("Параметр модели недоступен")
		}
		switch control {
		case "model":
			delete(x.usage, chat)
			cfg.model = value
			cfg.speed = ""
			cfg.effort = ""
		case "effort":
			cfg.effort = value
		case "mode":
			cfg.mode = value
		case "speed":
			cfg.speed = value
		}
		cfg.changed[control] = true
	}
	return agents.Settings{Controls: cfg.controls(), Usage: x.usage[chat]}, nil
}

func (x *exchange) allowsAutoReview() bool {
	var data struct {
		Requirements *struct{ AllowedApprovalsReviewers []string }
	}
	if x.call("configRequirements/read", object{}, &data) != nil {
		return false
	}
	return data.Requirements == nil || data.Requirements.AllowedApprovalsReviewers == nil || slices.Contains(data.Requirements.AllowedApprovalsReviewers, "auto_review")
}

func (c *codexConfig) controls() []agents.Control {
	models := agents.Control{ID: "model", Name: "Модель", Value: c.model}
	var selected modelInfo
	for _, m := range c.models {
		models.Options = append(models.Options, agents.Choice{Value: m.Model, Name: m.DisplayName})
		if m.Model == c.model {
			selected = m
		}
	}
	if selected.Model == "" && c.model != "" {
		models.Options = append(models.Options, agents.Choice{Value: c.model, Name: c.model})
	}
	var controls []agents.Control
	if len(models.Options) > 0 {
		controls = append(controls, models)
	}
	if len(c.modes) > 0 {
		controls = append(controls, agents.Control{ID: "mode", Name: "Режим", Value: c.mode, Options: c.modes})
	}
	if len(selected.SupportedReasoningEfforts) > 0 {
		opts := []agents.Choice{}
		for _, e := range selected.SupportedReasoningEfforts {
			opts = append(opts, agents.Choice{Value: e.ReasoningEffort, Name: e.ReasoningEffort, Description: e.Description})
		}
		if c.effort == "" {
			c.effort = selected.DefaultReasoningEffort
		}
		controls = append(controls, agents.Control{ID: "effort", Name: "Глубина рассуждения", Value: c.effort, Options: opts})
	}
	speeds := []agents.Choice{{Value: "standard", Name: "Обычная"}}
	for _, tier := range selected.ServiceTiers {
		if tier.ID != "" && tier.ID != "standard" {
			speeds = append(speeds, agents.Choice{Value: tier.ID, Name: tier.Name, Description: tier.Description})
		}
	}
	if len(selected.ServiceTiers) == 0 {
		for _, tier := range selected.AdditionalSpeedTiers {
			if tier == "fast" {
				speeds = append(speeds, agents.Choice{Value: "priority", Name: "Fast"})
			}
		}
	}
	if len(speeds) > 1 {
		if c.speed == "" {
			c.speed = selected.DefaultServiceTier
		}
		if c.speed == "" {
			c.speed = "standard"
		}
		if c.speed == "fast" {
			c.speed = "priority"
		}
		controls = append(controls, agents.Control{ID: "speed", Name: "Скорость", Value: c.speed, Options: speeds})
	}
	return controls
}

func (c *codexConfig) apply(p object) {
	// Не переопределяем настройки CLI, пока пользователь их не менял.
	if c.changed["model"] {
		p["model"] = c.model
	}
	if (c.changed["effort"] || c.changed["model"]) && c.effort != "" {
		p["effort"] = c.effort
	}
	if c.changed["speed"] || c.changed["model"] {
		if c.speed == "standard" || c.speed == "" {
			p["serviceTier"] = nil
		} else {
			p["serviceTier"] = c.speed
		}
	}
	if c.changed["mode"] {
		settings := object{"model": c.model, "developer_instructions": nil}
		if c.effort != "" {
			settings["reasoning_effort"] = c.effort
		}
		p["collaborationMode"] = object{"mode": c.mode, "settings": settings}
	}
}
