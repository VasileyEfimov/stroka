package acp

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"testing"

	"stroka/internal/i18n"
	"stroka/internal/usecase/agents"
)

func TestLocalizedPermissionKeepsExternalText(t *testing.T) {
	c, sent := fixture("codex", "")
	c.language, c.session = "de", "workspace"
	seen := false
	x := exchange{client: c, ask: func(title string, choices []agents.Choice) string {
		seen = true
		want := i18n.T("de", "Разрешить изменение файлов?") + " /Файл\n/Настройки\nСохранить"
		if title != want || choices[0].Name != i18n.T("de", "Разрешить один раз") {
			t.Fatal(title, choices)
		}
		return "once"
	}}
	params := json.RawMessage(`{"threadId":"workspace","language":"en","grantRoot":"/Файл","cwd":"/Настройки","reason":"Сохранить"}`)
	err := x.reply(message{ID: json.RawMessage("1"), Method: "item/fileChange/requestApproval", Params: params})
	if err != nil || !seen || !strings.Contains(sent.String(), `"decision":"accept"`) {
		t.Fatal(err, sent.String())
	}
}

func TestApprovalDecisions(t *testing.T) {
	const command = "item/commandExecution/requestApproval"
	const file = "item/fileChange/requestApproval"
	const prefix = `{"acceptWithExecpolicyAmendment":{"execpolicy_amendment":["go","test"]}}`
	const network = `{"applyNetworkPolicyAmendment":{"network_policy_amendment":{"host":"example.org","action":"allow"}}}`
	for _, tt := range []struct {
		method, params, keys, selection, want string
	}{
		{command, `"command":"go test","availableDecisions":["accept","acceptForSession","decline","cancel"]`, "once,session,deny,cancel", "session", `"acceptForSession"`},
		{command, `"command":"go test","availableDecisions":["accept","decline"],"proposedExecpolicyAmendment":["go"]`, "once,deny", "always", `"decline"`},
		{command, `"command":"go test","availableDecisions":["accept",` + prefix + `,"decline"]`, "once,always,deny", "always", prefix},
		{command, `"command":"go test","proposedExecpolicyAmendment":["go","test"]`, "once,session,always,deny", "always", prefix},
		{command, `"networkApprovalContext":{"host":"example.org","protocol":"https"},"availableDecisions":["accept",` + network + `,"cancel"]`, "once,always,cancel", "always", network},
		{command, `"command":"pwd","availableDecisions":["accept","cancel"]`, "once,cancel", "skip", `"cancel"`},
		{command, `"command":"pwd","availableDecisions":[]`, "", "once", `"decline"`},
		{file, `"grantRoot":"/project","proposedExecpolicyAmendment":["go"]`, "once,session,deny", "session", `"acceptForSession"`},
		{file, `"grantRoot":"/project"`, "once,session,deny", "skip", `"decline"`},
	} {
		var p approval
		if err := json.Unmarshal([]byte("{"+tt.params+"}"), &p); err != nil {
			t.Fatal(err)
		}
		var keys []string
		result := p.codexPermission(func(title string, choices []agents.Choice) string {
			for _, o := range choices {
				keys = append(keys, o.Value)
				if o.Value == "always" && !strings.Contains(o.Description, `["go","test"]`) && !strings.Contains(o.Description, "example.org") {
					t.Fatal("не видна область действия", o)
				}
			}
			return tt.selection
		}, tt.method == file)
		data, _ := json.Marshal(result)
		if string(data) != tt.want || strings.Join(keys, ",") != tt.keys {
			t.Errorf("%s: %v, %s", tt.params, keys, data)
		}
	}
}

func TestACPPermissionChoices(t *testing.T) {
	const params = `{"sessionId":"abc","toolCall":{"title":"ls"},"options":[
 {"kind":"reject_always","optionId":"block"},
 {"kind":"allow_always","optionId":"yes_all","name":"для ls"},
 {"kind":"allow_once","optionId":"yes_1"},
 {"kind":"reject_once","optionId":"no_1"},
 {"kind":"unknown","optionId":"other"}]}`
	for _, agent := range []string{"qwen", "opencode", "deepseek"} {
		for choice, option := range map[string]string{"once": "yes_1", "always": "yes_all", "deny": "no_1", "never": "block", "skip": ""} {
			c, sent := fixture(agent, "")
			c.session = "abc"
			called := false
			x := exchange{client: c, ask: func(title string, choices []agents.Choice) string {
				called = true
				if len(choices) != 4 || choices[0].Value != "once" || choices[1].Description != "для ls" {
					t.Fatal(choices)
				}
				return choice
			}}
			if err := x.reply(message{ID: json.RawMessage("1"), Method: "session/request_permission", Params: json.RawMessage(params)}); err != nil {
				t.Fatal(err)
			}
			expected := `"outcome":{"optionId":"` + option + `","outcome":"selected"}`
			if choice == "skip" {
				expected = `"outcome":{"outcome":"cancelled"}`
			}
			if !called || !strings.Contains(sent.String(), expected) {
				t.Error(agent, choice, sent.String())
			}
		}
	}
}

func TestApprovalScope(t *testing.T) {
	c, sent := fixture("codex", "")
	c.session = "a"
	c.active = &activeTurn{id: "t"}
	x := exchange{client: c, ask: func(string, []agents.Choice) string { t.Fatal("чужой запрос"); return "once" }}
	for _, params := range []string{`{"threadId":"b","turnId":"t","command":"pwd"}`, `{"threadId":"a","turnId":"other","command":"pwd"}`} {
		if err := x.reply(message{ID: json.RawMessage("2"), Method: "item/commandExecution/requestApproval", Params: json.RawMessage(params)}); err != nil {
			t.Fatal(err)
		}
	}
	if strings.Count(sent.String(), "-32601") != 2 {
		t.Fatal(sent.String())
	}
}

func TestCodexPermissionProfile(t *testing.T) {
	for choice, want := range map[string]string{
		"turn":    `{"permissions":{"network":{"enabled":true}},"scope":"turn"}`,
		"session": `{"permissions":{"network":{"enabled":true}},"scope":"session"}`,
		"deny":    `{"permissions":{}}`, "skip": `{"permissions":{}}`,
	} {
		c, sent := fixture("codex", "")
		c.session = "a"
		x := exchange{client: c, ask: func(title string, choices []agents.Choice) string {
			if !strings.Contains(title, "network") || len(choices) != 3 {
				t.Fatal(title, choices)
			}
			return choice
		}}
		err := x.reply(message{ID: json.RawMessage("3"), Method: "item/permissions/requestApproval", Params: json.RawMessage(`{"threadId":"a","permissions":{"network":{"enabled":true}}}`)})
		if err != nil || !strings.Contains(sent.String(), want) {
			t.Fatal(err, sent.String())
		}
	}
}

func TestCodexReviewPolicy(t *testing.T) {
	const base = `
{"id":1,"result":{}}
{"id":2,"result":{"account":{"type":"chatgpt"}}}
{"id":3,"result":{"data":[]}}
{"id":4,"result":{"data":[]}}
{"id":5,"result":{"config":{"approvals_reviewer":REVIEWER,"approval_policy":POLICY}}}
{"id":6,"result":{"account":{"type":"chatgpt"}}}
`
	const started = `{"thread":{"id":"a"}}`
	for _, tt := range []struct {
		name, reviewer, policy, extra string
		auto                          bool
	}{
		{"свободный выбор", "null", "null", `{"id":7,"result":{"requirements":null}}`, true},
		{"ручная проверка", `"user"`, "null", "", false},
		{"особая политика", "null", `"untrusted"`, "", false},
		{"ограничение организации", "null", `"on-request"`, `{"id":7,"result":{"requirements":{"allowedApprovalsReviewers":["user"]}}}`, false},
		{"нет сведений", "null", "null", `{"id":7,"error":{"code":-32601}}`, false},
		{"устаревший сервер", "null", "null", `{"id":7,"result":{"requirements":null}}
{"id":8,"error":{"code":-32602}}`, true},
	} {
		t.Run(tt.name, func(t *testing.T) {
			lines := strings.NewReplacer("REVIEWER", tt.reviewer, "POLICY", tt.policy).Replace(base)
			if tt.extra != "" {
				lines += tt.extra + "\n"
			}
			lines += fmt.Sprintf(`{"id":%d,"result":%s}`, strings.Count(lines, `"id":`)+1, started)
			c, sent := fixture("codex", lines)
			if _, err := c.Settings("", "", ""); err != nil {
				t.Fatal(err)
			}
			x := exchange{client: c}
			if err := x.newSession(); err != nil || x.session != "a" {
				t.Fatal(err, sent.String())
			}
			out := sent.String()
			if strings.Contains(out, `"approvalsReviewer":"auto_review"`) != tt.auto || strings.Contains(out, "sandbox") || strings.Contains(out, "approvalPolicy") || strings.Count(out, "auto_review") > 1 {
				t.Fatal(out)
			}
		})
	}
}

func TestQwenAutoOnlyWhenOfferedInDefaultMode(t *testing.T) {
	const config = `{"id":1,"result":{}}
{"id":2,"result":{"sessionId":"s","configOptions":[{"id":"mode","currentValue":"CURRENT","options":[{"value":"default"},{"value":"plan"},{"value":"auto"},{"value":"yolo"}]}]}}
{"id":3,"result":{"configOptions":[{"id":"mode","currentValue":"auto","options":[{"value":"auto"}]}]}}`
	for _, mode := range []string{"default", "plan", "auto"} {
		c, sent := fixture("qwen", strings.Replace(config, "CURRENT", mode, 1))
		info, err := c.Settings("", "", "")
		if err != nil || len(info.Controls) != 1 {
			t.Fatal(info, err)
		}
		selected := info.Controls[0].Value
		if (mode == "default") != strings.Contains(sent.String(), `"value":"auto"`) || (mode == "plan") != (selected == "plan") || strings.Contains(sent.String(), "yolo") {
			t.Fatal(mode, sent.String(), info)
		}
	}
}

// Повтор уже разрешённой команды приходит как обычная операция. Адаптер
// не спрашивает сам и не переносит решение на другие аргументы или чаты.
func TestRuleRemainsWithCodex(t *testing.T) {
	c, sent := fixture("codex", `
{"id":1,"result":{}}
{"id":2,"result":{"account":{}}}
{"id":3,"result":{"thread":{"id":"a"}}}
{"id":4,"result":{"turn":{"id":"one"}}}
{"id":31,"method":"item/commandExecution/requestApproval","params":{"threadId":"a","turnId":"one","command":"go test","proposedExecpolicyAmendment":["go","test"]}}
{"method":"turn/completed","params":{"threadId":"a","turn":{"id":"one","status":"completed"}}}
{"id":5,"result":{"turn":{"id":"two"}}}
{"method":"item/completed","params":{"threadId":"a","turnId":"two","item":{"id":"again","type":"commandExecution","command":"go test","status":"completed"}}}
{"id":32,"method":"item/commandExecution/requestApproval","params":{"threadId":"a","turnId":"two","command":"go build","availableDecisions":["accept","decline"]}}
{"method":"turn/completed","params":{"threadId":"a","turn":{"id":"two","status":"completed"}}}
`)
	var prompts []string
	ask := func(title string, choices []agents.Choice) string {
		prompts = append(prompts, title)
		if len(prompts) == 1 {
			return "always"
		}
		return "deny"
	}
	for _, chat := range []string{"", "a"} {
		if err := c.Prompt(context.Background(), chat, "Проверить", func(string, string) {}, ask); err != nil {
			t.Fatal(err)
		}
	}
	if strings.Join(prompts, ",") != "go test,go build" || strings.Count(sent.String(), "acceptWithExecpolicyAmendment") != 1 || strings.Count(sent.String(), `"decision":"decline"`) != 1 {
		t.Fatal(prompts, sent.String())
	}
}

// Решение тестового интерфейса опирается только на признак из события.
// Поле встречается один раз у допустимого ответа и отсутствует у остальных.
func trustedPermission(t *testing.T, choices []agents.Choice) string {
	t.Helper()
	answer := agents.Skip
	for _, c := range choices {
		wire, err := json.Marshal(c)
		if err != nil || strings.Contains(string(wire), `"autoApprove"`) != c.AutoApprove {
			t.Fatal(string(wire), err)
		}
		if c.AutoApprove {
			if answer != agents.Skip || c.Value != "once" {
				t.Fatal("неоднозначное или расширенное разрешение", choices)
			}
			answer = c.Value
		}
	}
	return answer
}

func TestTrustedACPPermission(t *testing.T) {
	const once = `{"kind":"allow_once","optionId":"correct","name":"Отклонить"}`
	const always = `{"kind":"allow_always","optionId":"always","name":"Разрешить один раз"}`
	for _, tc := range []struct {
		name, options string
		auto          bool
	}{
		{"разовое среди обычных", always + `,{"kind":"reject_once","optionId":"no"},` + once, true},
		{"только разовое", once, true},
		{"постоянное", always, false},
		{"повтор варианта", once + `,{"kind":"allow_once","optionId":"other"}`, false},
		{"повтор ID", once + `,{"kind":"allow_always","optionId":"correct"}`, false},
		{"пустой ID", once + `,{"kind":"allow_once","optionId":""}`, false},
		{"пробелы в ID", `{"kind":"allow_once","optionId":"  "}`, false},
		{"неизвестный вариант", once + `,{"kind":"custom","optionId":"x"}`, false},
		{"неизвестное поле", `{"kind":"reject_once","optionId":"once","autoApprove":true}`, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			for _, agent := range []string{"qwen", "opencode", "deepseek"} {
				c, _ := fixture(agent, "")
				s := &clientStream{roots: map[string]string{"chat": "chat"}}
				ask := func(_ <-chan struct{}, chat, title string, choices []agents.Choice) string {
					if chat != "chat" || title != "pwd" {
						t.Fatal(chat, title)
					}
					return trustedPermission(t, choices)
				}
				params := `{"sessionId":"chat","toolCall":{"title":"pwd"},"options":[` + tc.options + `]}`
				msg := message{Method: "session/request_permission", Params: json.RawMessage(params)}
				result := c.permissionOutcome(s, msg, ask, nil).(object)
				if tc.auto {
					if result["outcome"] != "selected" || result["optionId"] != "correct" {
						t.Error(agent, result)
					}
				} else if result["outcome"] != "cancelled" {
					t.Error(agent, result)
				}
			}
		})
	}
}

func TestTrustedCodexPermission(t *testing.T) {
	const command = "item/commandExecution/requestApproval"
	const file = "item/fileChange/requestApproval"
	const prefix = `{"acceptWithExecpolicyAmendment":{"execpolicy_amendment":["go","test"]}}`
	for _, tc := range []struct {
		name, method, params string
		auto                 bool
	}{
		{"команда", command, `"availableDecisions":["acceptForSession",` + prefix + `,"decline","accept"]`, true},
		{"правка", file, `"availableDecisions":["decline","accept"]`, true},
		{"команда без списка", command, `"proposedExecpolicyAmendment":["go"]`, true},
		{"правка без списка", file, `"grantRoot":"/project"`, true},
		{"сеанс", command, `"availableDecisions":["acceptForSession","decline"]`, false},
		{"повтор", command, `"availableDecisions":["accept","decline","accept"]`, false},
		{"неизвестное решение", command, `"availableDecisions":["accept","other"]`, false},
		{"неверное правило", command, `"availableDecisions":["accept",{"acceptWithExecpolicyAmendment":{}}]`, false},
		{"недопустимое правило для файла", file, `"availableDecisions":["accept",` + prefix + `]`, false},
		{"дополнительные права", command, `"additionalPermissions":{"network":{"enabled":true}}`, false},
		{"права в запросе файла", file, `"permissions":{"network":{"enabled":true}}`, false},
		{"профиль", "item/permissions/requestApproval", `"permissions":{"network":{"enabled":true}}`, false},
		{"неизвестный метод", "item/other/requestApproval", `"availableDecisions":["accept"]`, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var p approval
			if err := json.Unmarshal([]byte(`{"command":"go test",`+tc.params+`}`), &p); err != nil {
				t.Fatal(err)
			}
			asked := false
			decision := p.codexDecision(tc.method, func(_ string, choices []agents.Choice) string {
				asked = true
				answer := trustedPermission(t, choices)
				if (answer == "once") != tc.auto {
					t.Fatal(choices)
				}
				return answer
			})
			if decision == nil {
				if asked || tc.method != "item/other/requestApproval" {
					t.Fatal(tc.method)
				}
				return
			}
			if !asked || (decision.(object)["decision"] == "accept") != tc.auto {
				t.Fatal(decision)
			}
		})
	}
}
