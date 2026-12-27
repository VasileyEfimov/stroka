package acp

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"strings"
	"testing"

	"stroka/internal/usecase/agents"
)

// Подставляем только поток ответов клиента. Проверяем настоящие исходящие
// сообщения без сети, установки агентов и доступа к пользовательскому профилю.
func fixture(agent, lines string) (*client, *bytes.Buffer) {
	var sent bytes.Buffer
	c := &client{agent: agent, root: "/project", output: bufio.NewReader(strings.NewReader(strings.TrimSpace(lines))), input: json.NewEncoder(&sent)}
	return c, &sent
}

func TestCodexLoginAndTurns(t *testing.T) {
	c, sent := fixture("codex", `
{"id":1,"result":{}}
{"id":2,"result":{"loginId":"login","authUrl":"https://auth.openai.com/oauth/authorize?code=fake"}}
{"method":"account/login/completed","params":{"loginId":"old","success":false}}
{"method":"account/login/completed","params":{"loginId":"login","success":true}}
{"id":3,"result":{"account":{},"requiresOpenaiAuth":true}}
{"id":4,"result":{"thread":{"id":"a"}}}
{"id":5,"result":{"turn":{"id":"1"}}}
{"id":99,"method":"item/commandExecution/requestApproval","params":{"threadId":"a","command":"pwd"}}
{"method":"item/agentMessage/delta","params":{"threadId":"a","turnId":"1","itemId":"i","delta":"ОК"}}
{"method":"item/completed","params":{"threadId":"a","turnId":"1","item":{"id":"i","type":"agentMessage","text":"ОК"}}}
{"method":"turn/completed","params":{"threadId":"a","turn":{"id":"1","status":"completed"}}}
{"id":6,"result":{"turn":{"id":"2"}}}
{"method":"item/completed","params":{"threadId":"a","turnId":"2","item":{"id":"j","type":"agentMessage","text":"!"}}}
{"method":"turn/completed","params":{"threadId":"a","turn":{"id":"2","status":"completed"}}}
`)
	var url, answer string
	update := func(k, s string) {
		switch k {
		case "auth":
			url = s
		case "text":
			answer += s
		}
	}
	if err := c.Login(context.Background(), update); err != nil {
		t.Fatal(err)
	}
	if url != "https://auth.openai.com/oauth/authorize?code=fake" {
		t.Fatal(url)
	}
	for _, chat := range []string{"", "a"} {
		if err := c.Prompt(context.Background(), chat, "вопрос", update, func(cmd string, choices []agents.Choice) string {
			if cmd != "pwd" {
				t.Fatal(cmd)
			}
			return "deny"
		}); err != nil {
			t.Fatal(err)
		}
	}
	if answer != "ОК!" || !strings.Contains(sent.String(), `"decision":"decline"`) || strings.Count(sent.String(), "thread/start") != 1 {
		t.Fatal(answer, sent.String())
	}
}

func TestQwenLoginAndPermission(t *testing.T) {
	c, sent := fixture("qwen", `
{"id":1,"result":{}}
{"method":"_authenticate/update","params":{"_meta":{"authUri":"https://chat.qwen.ai/authorize?code=fake"}}}
{"id":2,"result":{}}
{"id":3,"result":{"sessionId":"abc"}}
{"method":"session/request_permission","id":"p","params":{"sessionId":"abc","toolCall":{"title":"pwd"},"options":[{"optionId":"always","kind":"allow_always"},{"optionId":"once","kind":"allow_once"}]}}
{"method":"session/update","params":{"sessionId":"abc","update":{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"Ответ"}}}}
{"id":4,"result":{"stopReason":"end_turn"}}
`)
	var url, answer string
	update := func(k, s string) {
		if k == "auth" {
			url = s
		} else if k == "text" {
			answer += s
		}
	}
	if err := c.Login(context.Background(), update); err != nil {
		t.Fatal(err)
	}
	if err := c.Prompt(context.Background(), "", "Пример", update, func(string, []agents.Choice) string { return "once" }); err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(url, "https://chat.qwen.ai/") || answer != "Ответ" || !strings.Contains(sent.String(), `"optionId":"once"`) || strings.Contains(sent.String(), "always") {
		t.Fatal(url, answer, sent.String())
	}
}

func TestQwenKeySkipsLogin(t *testing.T) {
	c, sent := fixture("qwen", `{"id":1,"result":{}}
{"id":2,"result":{"sessionId":"abc"}}`)
	c.withKey = true
	if err := c.Login(context.Background(), func(string, string) { t.Fatal("неожиданное событие") }); err != nil {
		t.Fatal(err)
	}
	if strings.Contains(sent.String(), "authenticate") {
		t.Fatal(sent.String())
	}
}

func TestRejectUnknownAuthOrigins(t *testing.T) {
	x := exchange{update: func(string, string) { t.Fatal("посторонний адрес") }}
	for _, s := range []string{"http://auth.openai.com", "https://auth.openai.com.other.test/", "https://evil@auth.openai.com/", "file:///tmp/x", "javascript:alert(1)"} {
		if x.link(s, "auth.openai.com") == nil {
			t.Fatal(s)
		}
	}
}

func TestDeepSeekNeverSendsToFallback(t *testing.T) {
	c, sent := fixture("deepseek", `{"id":1,"result":{}}
{"id":2,"result":{"sessionId":"a","configOptions":[{"id":"model","options":[{"value":"opencode/deepseek-free"}]}]}}`)
	err := c.Prompt(context.Background(), "", "Пример", nil, nil)
	if err == nil || strings.Contains(sent.String(), "session/prompt") {
		t.Fatal(err, sent.String())
	}
}

func TestHistoryScopeAndResume(t *testing.T) {
	c, sent := fixture("codex", `
{"id":1,"result":{}}
{"id":2,"result":{"data":[{"id":"a","cwd":"/project","preview":"Тема\nсекретный текст","updatedAt":100},{"id":"b","cwd":"/project-other","name":"Лишнее"},{"id":"c","cwd":"/project/nested"},{"id":"d","cwd":""}],"nextCursor":"more"}}
{"id":3,"result":{"thread":{"id":"a","cwd":"/project","turns":[{"items":[{"type":"userMessage","content":[{"type":"text","text":"Что?"}]},{"type":"reasoning","text":"скрыто"},{"type":"agentMessage","text":"Ответ"}]}]}}}
{"id":4,"result":{"turn":{"id":"1"}}}
{"method":"turn/completed","params":{"threadId":"a","turn":{"id":"1","status":"completed"}}}
`)
	page, err := c.Chats("")
	if err != nil || len(page.Chats) != 1 || page.Chats[0].Title != "Тема" || page.Cursor != "more" {
		t.Fatal(page, err)
	}
	if _, err = c.Load("b"); err == nil {
		t.Fatal("доступ к другому каталогу")
	}
	lines, err := c.Load("a")
	if err != nil || len(lines) != 2 || lines[0].Text != "Что?" || lines[1].Text != "Ответ" {
		t.Fatal(lines, err)
	}
	if err = c.Prompt(context.Background(), "a", "Продолжить", func(string, string) {}, nil); err != nil {
		t.Fatal(err)
	}
	if strings.Contains(sent.String(), "thread/start") || !strings.Contains(sent.String(), `"threadId":"a"`) {
		t.Fatal(sent.String())
	}
}

func TestACPHistory(t *testing.T) {
	c, _ := fixture("opencode", `
{"id":1,"result":{}}
{"id":2,"result":{"sessions":[{"sessionId":"a","cwd":"/project","title":"Обсуждение"},{"sessionId":"b","cwd":"/another"}]}}
{"method":"session/update","params":{"sessionId":"a","update":{"sessionUpdate":"user_message_chunk","content":{"type":"text","text":"Привет"}}}}
{"method":"session/update","params":{"sessionId":"b","update":{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"Другое"}}}}
{"method":"session/update","params":{"sessionId":"a","update":{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"Текст"}}}}
{"id":3,"result":{}}
`)
	page, err := c.Chats("")
	if err != nil || len(page.Chats) != 1 {
		t.Fatal(page, err)
	}
	lines, err := c.Load("a")
	if err != nil || len(lines) != 2 || lines[0].Kind != "question" || lines[1].Text != "Текст" {
		t.Fatal(lines, err)
	}
}

// После остановки у нового процесса нет ни списка чатов, ни загруженного
// сеанса. История нужна клиенту, но не должна попасть в новый ответ.
func TestContinueAfterStop(t *testing.T) {
	for _, agent := range []string{"opencode", "qwen", "deepseek", "codex"} {
		t.Run(agent, func(t *testing.T) {
			replies := `
{"id":1,"result":{}}
{"id":2,"result":{"sessions":[],"nextCursor":"more"}}
{"id":3,"result":{"sessions":[{"sessionId":"a","cwd":"/project"}]}}
{"method":"session/update","params":{"sessionId":"a","update":{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"Старый ответ"}}}}
{"id":4,"result":{"configOptions":[{"id":"model","currentValue":"deepseek/v4"}]}}
`
			prompt := "session/prompt"
			if agent == "deepseek" {
				replies += `{"id":5,"result":{"configOptions":[{"id":"model","currentValue":"deepseek/v4"}]}}
`
			}
			if agent == "codex" {
				prompt = "turn/start"
				replies = `
{"id":1,"result":{}}
{"id":2,"result":{"data":[],"nextCursor":"more"}}
{"id":3,"result":{"data":[{"id":"a","cwd":"/project"}]}}
{"id":4,"result":{"thread":{"id":"a","cwd":"/project"}}}
{"id":5,"result":{"turn":{"id":"t"}}}
{"method":"item/agentMessage/delta","params":{"threadId":"a","turnId":"t","delta":"Ответ"}}
{"method":"turn/completed","params":{"threadId":"a","turn":{"id":"t","status":"completed"}}}
`
			} else {
				id := "5"
				if agent == "deepseek" {
					id = "6"
				}
				replies += `{"method":"session/update","params":{"sessionId":"a","update":{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"Ответ"}}}}
{"id":` + id + `,"result":{"stopReason":"end_turn"}}
`
			}
			c, sent := fixture(agent, replies)
			var chat, answer string
			err := c.Prompt(context.Background(), "a", "Замечание\nснимок.png", func(k, v string) {
				switch k {
				case "session":
					chat = v
				case "text":
					answer += v
				}
			}, nil)
			raw := sent.String()
			if err != nil || chat != "a" || answer != "Ответ" || strings.Count(raw, prompt) != 1 ||
				strings.Count(raw, "снимок.png") != 1 || !strings.Contains(raw, `"cursor":"more"`) ||
				strings.Contains(raw, "session/new") || strings.Contains(raw, "thread/start") {
				t.Fatal(err, chat, answer, raw)
			}
		})
	}
}

func TestContinueAfterStopRejectsUnavailableChat(t *testing.T) {
	for _, tt := range []struct{ agent, replies string }{
		{"opencode", `{"id":2,"result":{"sessions":[{"sessionId":"a","cwd":"/project/other"}]}}`},
		{"qwen", `{"id":2,"result":{"sessions":[],"nextCursor":"a"}}
{"id":3,"result":{"sessions":[],"nextCursor":"b"}}
{"id":4,"result":{"sessions":[],"nextCursor":"a"}}`},
		{"codex", `{"id":2,"result":{"data":[{"id":"a","cwd":"/project"}]}}
{"id":3,"error":{"code":-32600}}`},
		{"codex", `{"id":2,"result":{"data":[{"id":"a","cwd":"/project"}]}}
{"id":3,"result":{"thread":{"id":"a","cwd":"/different"}}}`},
	} {
		c, sent := fixture(tt.agent, "{\"id\":1,\"result\":{}}\n"+tt.replies)
		err := c.Prompt(context.Background(), "a", "Замечание", func(string, string) {
			t.Fatal("недоступный чат принят")
		}, nil)
		if err == nil || c.loaded["a"] || strings.Contains(sent.String(), "Замечание") || strings.Contains(sent.String(), "session/load") || strings.Contains(sent.String(), "thread/read") {
			t.Fatal(tt.agent, err, sent.String())
		}
	}
}

func TestSettingsBeforeContinueAfterStop(t *testing.T) {
	c, sent := fixture("opencode", `
{"id":1,"result":{}}
{"id":2,"result":{"sessions":[{"sessionId":"a","cwd":"/project"}]}}
{"id":3,"result":{"configOptions":[{"id":"model","currentValue":"x","options":[{"value":"x"},{"value":"y"}]}]}}
{"id":4,"result":{"configOptions":[{"id":"model","currentValue":"y","options":[{"value":"y"}]}]}}
{"id":5,"result":{"stopReason":"end_turn"}}
`)
	opts, err := c.Settings("a", "model", "y")
	if err != nil || len(opts.Controls) != 1 || opts.Controls[0].Value != "y" {
		t.Fatal(opts, err)
	}
	err = c.Prompt(context.Background(), "a", "Замечание", func(string, string) {}, nil)
	if err != nil || strings.Count(sent.String(), "session/load") != 1 || strings.Count(sent.String(), "session/list") != 1 {
		t.Fatal(err, sent)
	}
}

func TestCodexReadOnlyHistory(t *testing.T) {
	c, sent := fixture("codex", `
{"id":1,"result":{}}
{"id":2,"result":{"data":[{"id":"live","cwd":"/project"}]}}
{"id":3,"error":{"code":-32600,"message":"secret"}}
{"id":4,"result":{"thread":{"id":"live","cwd":"/project"}}}
{"id":5,"result":{"data":[{"items":[{"type":"agentMessage","text":"Ответ"}]}],"nextCursor":"next"}}
{"id":6,"error":{"code":-32600}}
{"id":7,"result":{"thread":{"id":"live","cwd":"/project","turns":[{"items":[{"type":"agentMessage","text":"Ответ"}]}]}}}
`)
	if _, err := c.Chats(""); err != nil {
		t.Fatal(err)
	}
	lines, err := c.Load("live")
	if err != nil || len(lines) != 1 || !lines[0].ReadOnly || lines[0].Text != "Ответ" || c.loaded["live"] {
		t.Fatal(lines, err)
	}
	if err = c.Prompt(context.Background(), "live", "test", nil, nil); err == nil || strings.Contains(sent.String(), "turn/start") {
		t.Fatal(sent)
	}
}
