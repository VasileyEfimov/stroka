package acp

import (
	"encoding/json"
	"strconv"
	"strings"

	"stroka/internal/i18n"
	"stroka/internal/usecase/agents"
)

type networkRule struct {
	Host   string `json:"host"`
	Action string `json:"action"`
}

type approval struct {
	language                                                     string
	ThreadID, SessionID, TurnID, Command, Reason, Cwd, GrantRoot string
	AvailableDecisions                                           []json.RawMessage
	ProposedExecpolicyAmendment                                  []string
	ProposedNetworkPolicyAmendments                              []networkRule
	NetworkApprovalContext                                       *struct{ Host, Protocol string }
	AdditionalPermissions, Permissions                           json.RawMessage
	ToolCall                                                     struct {
		Title    string
		Meta     childMeta `json:"_meta"`
		RawInput json.RawMessage
	}
	Options []struct{ Kind, OptionID, Name string }
}

// Переводим только собственные подписи Stroka до добавления аргументов
// команды, адресов и текстов внешнего клиента.
func (p approval) t(key string) string { return i18n.T(p.language, key) }

// Каждому показанному варианту соответствует готовый ответ именно на этот
// запрос. Из WebView нельзя подставить другое правило или произвольный optionId.
type approvals struct {
	language string
	choices  []agents.Choice
	answers  map[string]any
	autoOnce bool
}

func (a *approvals) add(key, name, description string, answer any) {
	if a.answers == nil {
		a.answers = make(map[string]any)
	}
	if _, ok := a.answers[key]; ok {
		if key == "once" {
			a.autoOnce = false
		}
		key += "-" + strconv.Itoa(len(a.choices))
	}
	a.choices = append(a.choices, agents.Choice{Value: key, Name: i18n.T(a.language, name), Description: description})
	a.answers[key] = answer
}

func (a *approvals) choose(ask agents.Ask, title string, skip any) any {
	if len(a.choices) > 0 && strings.TrimSpace(title) != "" {
		// Разрешение отмечаем только после разбора всего списка. В конце
		// мог оказаться ещё один разовый вариант или неизвестное решение.
		if a.autoOnce {
			for i := range a.choices {
				a.choices[i].AutoApprove = a.choices[i].Value == "once"
			}
		}
		if answer, ok := a.answers[ask(title, a.choices)]; ok {
			return answer
		}
	}
	return skip
}

func (p approval) hasExtraRights() bool {
	return len(p.AdditionalPermissions) > 0 && string(p.AdditionalPermissions) != "null" ||
		len(p.Permissions) > 0 && string(p.Permissions) != "null"
}

func (p approval) acpPermission(ask agents.Ask) any {
	a := approvals{language: p.language, autoOnce: !p.hasExtraRights()}
	ids := make(map[string]bool, len(p.Options))
	for _, kind := range []struct{ wire, key, name string }{
		{"allow_once", "once", "Разрешить один раз"},
		{"allow_always", "always", "Разрешить всегда"},
		{"reject_once", "deny", "Отклонить"},
		{"reject_always", "never", "Всегда отклонять"},
	} {
		for _, o := range p.Options {
			if o.Kind == kind.wire && o.OptionID != "" {
				if strings.TrimSpace(o.OptionID) != "" {
					ids[o.OptionID] = true
				}
				a.add(kind.key, kind.name, o.Name, object{"outcome": "selected", "optionId": o.OptionID})
			}
		}
	}
	// Все варианты должны быть известны и иметь разные непустые optionId.
	if len(ids) != len(p.Options) {
		a.autoOnce = false
	}
	title := strings.TrimSpace(p.ToolCall.Title)
	if title != "" {
		title = strings.TrimSpace(title + "\n" + string(p.ToolCall.RawInput))
	}
	return a.choose(ask, title, object{"outcome": "cancelled"})
}

type amendment struct {
	Exec *struct {
		Prefix []string `json:"execpolicy_amendment"`
	} `json:"acceptWithExecpolicyAmendment"`
	Network *struct {
		Rule networkRule `json:"network_policy_amendment"`
	} `json:"applyNetworkPolicyAmendment"`
}

func (a *approvals) prefix(prefix []string) {
	if len(prefix) == 0 || strings.TrimSpace(prefix[0]) == "" {
		return
	}
	// JSON сохраняет границы аргументов даже при наличии пробелов и переводов строк.
	args, _ := json.Marshal(prefix)
	a.add("always", "Разрешить всегда", i18n.T(a.language, "Префикс команды")+" "+string(args),
		object{"acceptWithExecpolicyAmendment": object{"execpolicy_amendment": prefix}})
}

func (a *approvals) network(rule networkRule) {
	if strings.TrimSpace(rule.Host) == "" {
		return
	}
	decision := object{"applyNetworkPolicyAmendment": object{"network_policy_amendment": rule}}
	switch rule.Action {
	case "allow":
		a.add("always", "Разрешить всегда", i18n.T(a.language, "Сетевой узел")+" "+rule.Host, decision)
	case "deny":
		a.add("never", "Всегда отклонять", i18n.T(a.language, "Сетевой узел")+" "+rule.Host, decision)
	}
}

func (p approval) codexPermission(ask agents.Ask, file bool) any {
	title := strings.TrimSpace(p.Command)
	if file {
		title = strings.TrimSpace(p.t("Разрешить изменение файлов?") + " " + p.GrantRoot)
	} else if net := p.NetworkApprovalContext; net != nil {
		title = p.t("Доступ к сети") + " · " + net.Protocol + " · " + net.Host
	}
	if title == "" {
		return "decline"
	}
	title = strings.TrimSpace(title + "\n" + p.Cwd + "\n" + p.Reason)
	if len(p.AdditionalPermissions) > 0 && string(p.AdditionalPermissions) != "null" {
		title += "\n" + p.t("Дополнительные права") + " · " + string(p.AdditionalPermissions)
	}
	a := approvals{language: p.language, autoOnce: !p.hasExtraRights()}
	skip := "decline"
	if p.AvailableDecisions == nil {
		a.add("once", "Разрешить один раз", "", "accept")
		a.add("session", "Разрешить на сеанс", "", "acceptForSession")
		if !file {
			a.prefix(p.ProposedExecpolicyAmendment)
			for _, rule := range p.ProposedNetworkPolicyAmendments {
				a.network(rule)
			}
		}
		a.add("deny", "Отклонить", "", "decline")
	} else {
		// При явном списке Codex нельзя расширять его по необязательным
		// proposed* или подменять разрешение на сеанс постоянным правилом.
		for _, raw := range p.AvailableDecisions {
			var decision string
			if json.Unmarshal(raw, &decision) == nil {
				switch decision {
				case "accept":
					a.add("once", "Разрешить один раз", "", decision)
				case "acceptForSession":
					a.add("session", "Разрешить на сеанс", "", decision)
				case "decline":
					a.add("deny", "Отклонить", "", decision)
				case "cancel":
					a.add("cancel", "Остановить ход", "", decision)
				}
				continue
			}
			var change amendment
			if file || json.Unmarshal(raw, &change) != nil {
				continue
			}
			if change.Exec != nil && change.Network == nil {
				a.prefix(change.Exec.Prefix)
			}
			if change.Network != nil && change.Exec == nil {
				a.network(change.Network.Rule)
			}
		}
		if a.answers["deny"] == nil && a.answers["cancel"] != nil {
			skip = "cancel"
		}
		if len(a.choices) != len(p.AvailableDecisions) {
			a.autoOnce = false
		}
	}
	return a.choose(ask, title, skip)
}

// Запрос дополнительных прав относится ко всему ходу или сеансу.
// При пропуске и отказе профиль пуст. Выбор из формы не меняет его состав.
func (p approval) codexProfile(ask agents.Ask) any {
	denied := object{"permissions": object{}}
	var profile map[string]json.RawMessage
	if json.Unmarshal(p.Permissions, &profile) != nil || len(profile) == 0 {
		return denied
	}
	for key := range profile {
		if key != "network" && key != "fileSystem" {
			return denied
		}
	}
	title := strings.TrimSpace(p.t("Дополнительные права") + " · " + p.Cwd + "\n" + p.Reason + "\n" + string(p.Permissions))
	a := approvals{language: p.language}
	a.add("turn", "Разрешить на текущий ход", "", object{"permissions": p.Permissions, "scope": "turn"})
	a.add("session", "Разрешить на сеанс", "", object{"permissions": p.Permissions, "scope": "session"})
	a.add("deny", "Отклонить", "", denied)
	return a.choose(ask, title, denied)
}

func (p approval) codexDecision(method string, ask agents.Ask) any {
	switch method {
	case "item/commandExecution/requestApproval", "item/fileChange/requestApproval":
		return object{"decision": p.codexPermission(ask, method == "item/fileChange/requestApproval")}
	case "item/permissions/requestApproval":
		return p.codexProfile(ask)
	}
	return nil
}

func (x *exchange) reply(msg message) error {
	p := approval{language: x.language}
	var result any
	if x.ask != nil && x.session != "" && json.Unmarshal(msg.Params, &p) == nil {
		if x.agent == "codex" && x.stream == nil && p.ThreadID == x.session && (x.active == nil || p.TurnID == "" || p.TurnID == x.active.id) {
			result = p.codexDecision(msg.Method, x.ask)
		} else if (x.agent == "qwen" || x.openCode()) && p.SessionID == x.session && msg.Method == "session/request_permission" {
			result = object{"outcome": p.acpPermission(x.ask)}
		}
	}
	return x.respond(msg, result)
}

func (c *client) respond(msg message, result any) error {
	response := object{"jsonrpc": "2.0", "id": msg.ID}
	if result == nil {
		response["error"] = object{"code": -32601, "message": "Метод недоступен"}
	} else {
		response["result"] = result
	}
	return c.send(response)
}
