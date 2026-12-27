package acp

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"

	"stroka/internal/usecase/agents"
)

type testOpenCode struct{ *client }

func (testOpenCode) Available() map[string]bool                           { return nil }
func (f testOpenCode) Open(string, string, string) (agents.Client, error) { return f.client, nil }

// Отдельный процесс воспроизводит обмен по настоящим каналам stdin/stdout.
// Проверяем именно простой после end_turn, когда UI уже получил результат.
func TestOpenCodeAfterTurn(t *testing.T) {
	if os.Getenv("STROKA_TEST_LATE_PERMISSION") == "1" {
		scan := bufio.NewScanner(os.Stdin)
		for scan.Scan() {
			var m message
			if json.Unmarshal(scan.Bytes(), &m) != nil {
				os.Exit(1)
			}
			switch m.Method {
			case "initialize":
				fmt.Println(`{"id":1,"result":{}}`)
			case "session/new":
				fmt.Println(`{"id":2,"result":{"sessionId":"main"}}`)
			case "session/prompt":
				fmt.Println(`{"method":"session/update","params":{"sessionId":"main","update":{"sessionUpdate":"agent_message_chunk","_meta":{"opencode/child-session":{"id":"a","parentID":"main"}},"content":{"type":"text","text":"отдельно"}}}}`)
				fmt.Println(`{"method":"session/update","params":{"sessionId":"main","update":{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"готово"}}}}`)
				fmt.Println(`{"id":3,"result":{"stopReason":"end_turn"}}`)
			case "test/late":
				fmt.Println(`{"id":41,"method":"session/request_permission","params":{"sessionId":"main","toolCall":{"title":"Чужой","_meta":{"opencode/child-session":{"id":"a","parentID":"other"}}},"options":[{"kind":"allow_once","optionId":"unknown"}]}}`)
			case "session/list":
				fmt.Println(`{"id":4,"result":{"sessions":[]}}`)
			case "":
				switch string(m.ID) {
				case "41":
					if !strings.Contains(string(m.Result), `"cancelled"`) {
						os.Exit(2)
					}
					fmt.Println(`{"id":42,"method":"session/request_permission","params":{"sessionId":"main","toolCall":{"title":"pwd","_meta":{"opencode/child-session":{"id":"a","title":"Аналитик","parentID":"main"}}},"options":[{"kind":"allow_once","optionId":"tool-42"}]}}`)
				case "42":
					if !strings.Contains(string(m.Result), `"optionId":"tool-42"`) {
						os.Exit(3)
					}
					fmt.Println(`{"id":43,"method":"session/request_permission","params":{"sessionId":"a","toolCall":{"title":"ls","_meta":{"opencode/child-session":{"id":"a","parentID":"main"}}},"options":[{"kind":"reject_once","optionId":"reject"}]}}`)
				}
			}
		}
		os.Exit(0)
	}
	cmd, err := command(os.Args[0], []string{"-test.run=^TestOpenCodeAfterTurn$"})
	if err != nil {
		t.Fatal(err)
	}
	cmd.Env = append(os.Environ(), "STROKA_TEST_LATE_PERMISSION=1")
	dir := t.TempDir()
	c, err := start(cmd, "opencode", dir)
	if err != nil {
		t.Fatal(err)
	}
	m := agents.New(testOpenCode{c})
	defer m.Shutdown()
	timer := time.AfterFunc(10*time.Second, c.Close)
	defer timer.Stop()
	events := make(chan agents.Event, 16)
	next := func() agents.Event {
		t.Helper()
		select {
		case e := <-events:
			return e
		case <-time.After(4 * time.Second):
			t.Fatal("Нет события от OpenCode")
		}
		return agents.Event{}
	}
	root := dir + string(os.PathSeparator)
	r, err := m.Run("turn", "opencode", root, "проверь", "", func(e agents.Event) {
		if strings.HasPrefix(e.Kind, "permission") {
			events <- e
		}
	})
	if err != nil || r.Text != "готово" || r.Chat != "main" || !r.HasChildren {
		t.Fatal(r, err)
	}
	if err = c.send(object{"method": "test/late"}); err != nil {
		t.Fatal(err)
	}
	e := next()
	if e.Kind != "permission" || e.Chat != "main" || e.Agent != "opencode" || e.Root != root || !strings.Contains(e.Text, "Аналитик") || len(e.Choices) != 1 || !e.Choices[0].AutoApprove {
		t.Fatal(e)
	}
	// Пока пользователь думает, чтение истории не должно ждать решения.
	if _, err = m.Chats("list", "opencode", root, ""); err != nil {
		t.Fatal(err)
	}
	if m.Answer("turn", e.Ticket, "once") || m.Answer(e.ID, e.Ticket, "always") || m.Answer(e.ID, e.Ticket+1, "once") || !m.Answer(e.ID, e.Ticket, "once") || m.Answer(e.ID, e.Ticket, "once") {
		t.Fatal("неверная область решения")
	}
	if closed := next(); closed.Kind != "permissionClosed" || closed.ID != e.ID {
		t.Fatal(closed)
	}
	q := next()
	if q.ID == e.ID || q.Chat != "main" || !strings.Contains(q.Text, "ls") || len(q.Choices) != 1 || q.Choices[0].AutoApprove {
		t.Fatal(q)
	}
	if err = m.Reset("opencode", root); err != nil {
		t.Fatal(err)
	}
	if closed := next(); closed.Kind != "permissionClosed" || closed.ID != q.ID || m.Answer(q.ID, q.Ticket, "deny") {
		t.Fatal(closed)
	}
}

func TestOpenCodeChildrenAndRefresh(t *testing.T) {
	const rows = `{"sessions":[
 {"sessionId":"main","cwd":"/project","title":"Проект"},
 {"sessionId":"plain","cwd":"/project","title":"subagents/похожее имя"},
 {"sessionId":"nested","cwd":"/project","_meta":{"opencode/child-session":{"id":"nested","parentID":"a"}}},
 {"sessionId":"a","cwd":"/project","_meta":{"opencode/child-session":{"id":"a","parentID":"main","title":"Аналитик"}}},
 {"sessionId":"b","cwd":"/other","_meta":{"opencode/child-session":{"id":"b","parentID":"main"}}},
 {"sessionId":"c","cwd":"/project","_meta":{"opencode/child-session":{"id":"c","parentID":"plain"}}}]}`
	page := func(id int) string {
		return fmt.Sprintf(`{"id":%d,"result":%s}`+"\n", id, strings.ReplaceAll(rows, "\n", ""))
	}
	c, sent := fixture("opencode", `{"id":1,"result":{}}
`+page(2)+`{"id":3,"result":{}}
`+page(4)+page(5)+page(6)+`{"method":"session/update","params":{"sessionId":"a","update":{"sessionUpdate":"user_message_chunk","content":{"type":"text","text":"задача"}}}}
{"method":"session/update","params":{"sessionId":"a","update":{"sessionUpdate":"agent_message_chunk","_meta":{"opencode/child-session":{"id":"a","parentID":"main"}},"content":{"type":"text","text":"результат"}}}}
{"id":7,"result":{"configOptions":[]}}
{"method":"session/update","params":{"sessionId":"main","update":{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"обновлено"}}}}
{"id":8,"result":{}}`)
	p, err := c.Chats("")
	if err != nil || len(p.Chats) != 2 || p.Chats[1].ID != "plain" || c.listed["a"] {
		t.Fatal(p, err)
	}
	if _, err = c.Load("main"); err != nil {
		t.Fatal(err)
	}
	subs, err := c.Children("main", "")
	if err != nil || len(subs) != 2 || subs[1].Parent != "a" || subs[0].Title != "Аналитик" || len(subs[0].Lines) != 0 {
		t.Fatal(subs, err)
	}
	if subs, err = c.Children("main", "c"); err != nil || len(subs) != 0 {
		t.Fatal(subs, err)
	}
	subs, err = c.Children("main", "a")
	if err != nil || len(subs) != 1 || len(subs[0].Lines) != 2 || subs[0].Lines[1].Text != "результат" || c.session != "main" || c.loaded["a"] {
		t.Fatal(subs, err)
	}
	if _, err = c.Load("a"); err == nil {
		t.Fatal("открыт дочерний чат для отправки")
	}
	lines, err := c.Load("main")
	if err != nil || len(lines) != 1 || !lines[0].HasChildren || lines[0].Text != "обновлено" || strings.Contains(sent.String(), "session/prompt") || strings.Contains(sent.String(), "set_config_option") {
		t.Fatal(lines, err, sent)
	}
}

func TestCodexHistoryWithSteers(t *testing.T) {
	c, _ := fixture("codex", `{"id":1,"result":{"thread":{"id":"t","cwd":"/project","turns":[{"items":[{"type":"userMessage","content":[{"type":"text","text":"а"},{"type":"text","text":"б"}]},{"type":"agentMessage","text":"ответ"},{"type":"userMessage","content":[{"type":"text","text":"в"}]},{"type":"userMessage","content":[{"type":"text","text":"г"}]}]},{"items":[{"type":"userMessage","content":[{"type":"text","text":"д"}]}]}]}}}`)
	c.listed = map[string]bool{"t": true}
	c.loaded = map[string]bool{}
	lines, err := c.Load("t")
	if err != nil || len(lines) != 5 || lines[0].Text != "аб" || lines[0].Steered || lines[1].Text != "ответ" || !lines[2].Steered || !lines[3].Steered || lines[4].Steered {
		t.Fatal(lines, err)
	}
}

// В 1.19.6 session/list выдаёт только основные сеансы, а session/load
// воспроизводит task двумя событиями, включая отдельный rawOutput.
func TestOpenCodeChildFromTaskReplay(t *testing.T) {
	c, sent := fixture("opencode", `{"id":1,"result":{}}
{"id":2,"result":{"sessions":[{"sessionId":"p","cwd":"/project"}]}}
{"method":"session/update","params":{"sessionId":"p","update":{"sessionUpdate":"tool_call","toolCallId":"call","kind":"think","rawInput":{"subagent_type":"general"}}}}
{"method":"session/update","params":{"sessionId":"p","update":{"sessionUpdate":"tool_call_update","toolCallId":"other","status":"completed","rawOutput":{"metadata":{"parentSessionId":"p","sessionId":"x"}}}}}
{"method":"session/update","params":{"sessionId":"p","update":{"sessionUpdate":"tool_call_update","toolCallId":"call","title":"Проверка","status":"completed","content":[],"rawOutput":{"metadata":{"parentSessionId":"p","sessionId":"a"}}}}}
{"id":3,"result":{}}
{"id":4,"result":{"sessions":[{"sessionId":"p","cwd":"/project"}]}}
{"id":5,"result":{"sessions":[{"sessionId":"p","cwd":"/project"}]}}
{"method":"session/update","params":{"sessionId":"a","update":{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"Готово"}}}}
{"id":6,"result":{}}
{"id":7,"result":{"sessions":[{"sessionId":"a","cwd":"/other"}]}}`)
	if _, err := c.Chats(""); err != nil {
		t.Fatal(err)
	}
	if lines, err := c.Load("p"); err != nil || len(lines) == 0 || !lines[0].HasChildren {
		t.Fatal(lines, err)
	}
	list, err := c.Children("p", "")
	if err != nil || len(list) != 1 || list[0].ID != "a" || list[0].Title != "Проверка" {
		t.Fatal(list, err)
	}
	child, err := c.Children("p", "a")
	if err != nil || len(child) != 1 || len(child[0].Lines) != 1 || child[0].Lines[0].Text != "Готово" || c.session != "p" {
		t.Fatal(child, err)
	}
	if rows, err := c.Children("p", "a"); err != nil || len(rows) != 0 || strings.Count(sent.String(), "session/load") != 2 {
		t.Fatal(rows, err, sent)
	}
}

func TestOpenCodeChildrenAcrossPages(t *testing.T) {
	c, sent := fixture("deepseek", `{"id":1,"result":{}}
{"id":2,"result":{"sessions":[{"sessionId":"p","cwd":"/project"}]}}
{"id":3,"result":{"sessions":[{"sessionId":"b","cwd":"/project","_meta":{"opencode/child-session":{"id":"b","parentID":"a"}}}],"nextCursor":"page2"}}
{"id":4,"result":{"sessions":[{"sessionId":"a","cwd":"/project","_meta":{"opencode/child-session":{"id":"a","parentID":"p"}}}],"nextCursor":"page3"}}
{"id":5,"result":{"sessions":[],"nextCursor":"page2"}}`)
	if _, err := c.Chats(""); err != nil {
		t.Fatal(err)
	}
	c.loaded["p"] = true
	c.session = "p"
	rows, err := c.Children("p", "")
	if err != nil || len(rows) != 2 || rows[0].ID != "a" || rows[1].ID != "b" || !c.listed["p"] || strings.Contains(sent.String(), "set_config_option") || strings.Count(sent.String(), `"cursor":"page2"`) != 1 {
		t.Fatal(rows, err, sent)
	}
}

func TestCodexChildApprovalScope(t *testing.T) {
	c, sent := fixture("codex", "")
	turns := make(liveCodexTurns)
	defer turns.close()
	in := &incoming{id: "4", thread: "main"}
	receive := func(line string) message {
		t.Helper()
		var msg message
		if err := json.Unmarshal([]byte(line), &msg); err != nil {
			t.Fatal(err)
		}
		turns.observe(in, msg)
		return msg
	}
	receive(`{"id":4,"result":{"turn":{"id":"root"}}}`)
	receive(`{"method":"turn/started","params":{"threadId":"unrelated","turn":{"id":"other","rootTurnId":"old"}}}`)
	receive(`{"method":"turn/started","params":{"threadId":"worker","turn":{"id":"task","rootTurnId":"root"}}}`)
	for _, line := range []string{
		`{"threadId":"unrelated","turnId":"other"}`,
		`{"threadId":"worker","turnId":"old"}`,
		`{"threadId":"worker"}`,
	} {
		if turns.permission(c, message{Params: json.RawMessage(line)}, nil) != nil {
			t.Fatal(line)
		}
	}
	asked := 0
	ask := func(done <-chan struct{}, chat, title string, choices []agents.Choice) string {
		if chat != "main" || !strings.HasPrefix(title, "Субагент · worker\n") {
			t.Fatal(chat, title)
		}
		asked++
		switch asked {
		case 1:
			if len(choices) != 2 || choices[0].Value != "once" || !choices[0].AutoApprove || choices[1].Value != "cancel" || choices[1].AutoApprove {
				t.Fatal(choices)
			}
			return "once"
		case 2:
			return "deny"
		default:
			return agents.Skip
		}
	}
	request := receive(`{"id":0,"method":"item/commandExecution/requestApproval","params":{"threadId":"worker","turnId":"task","command":"pwd","availableDecisions":["accept","cancel"]}}`)
	reply := func(msg message) {
		t.Helper()
		fn := turns.permission(c, msg, ask)
		if fn == nil || fn() != nil {
			t.Fatal(msg.Method)
		}
	}
	reply(request)
	// Ответ основного агента пришёл раньше запроса прав на файлы.
	receive(`{"method":"turn/completed","params":{"threadId":"main","turn":{"id":"root"}}}`)
	reply(receive(`{"id":94,"method":"item/fileChange/requestApproval","params":{"threadId":"worker","turnId":"task","grantRoot":"dir"}}`))
	reply(receive(`{"id":95,"method":"item/permissions/requestApproval","params":{"threadId":"worker","turnId":"task","permissions":{"network":{"enabled":true}}}}`))
	queued := turns.permission(c, request, ask)
	receive(`{"method":"turn/completed","params":{"threadId":"worker","turn":{"id":"task"}}}`)
	if queued == nil || queued() != nil || turns.permission(c, request, ask) != nil {
		t.Fatal("устаревший запрос")
	}
	wire := sent.String()
	if asked != 3 || strings.Count(wire, "jsonrpc") != 3 || !strings.Contains(wire, `"decision":"accept"`) ||
		!strings.Contains(wire, `"decision":"decline"`) || !strings.Contains(wire, `"permissions":{}`) {
		t.Fatal(asked, wire)
	}
}

// Клиент ждёт разрешения между ходами. Если читать только внутри RPC,
// ответ так и не появится до следующего действия пользователя.
func TestQwenAfterTurn(t *testing.T) {
	if os.Getenv("STROKA_TEST_QWEN_BACKGROUND") == "1" {
		scan := bufio.NewScanner(os.Stdin)
		var listed, rejected bool
		for scan.Scan() {
			var m message
			if json.Unmarshal(scan.Bytes(), &m) != nil {
				os.Exit(1)
			}
			switch m.Method {
			case "initialize":
				fmt.Println(`{"id":1,"result":{}}`)
			case "session/new":
				fmt.Println(`{"id":2,"result":{"sessionId":"main"}}`)
			case "session/prompt":
				if string(m.ID) != "3" {
					os.Exit(2)
				}
				fmt.Println(`{"method":"session/update","params":{"sessionId":"main","update":{"sessionUpdate":"agent_message_chunk","_meta":{"parentToolCallId":"sub"},"content":{"type":"text","text":"вложенный"}}}}`)
				fmt.Println(`{"method":"session/update","params":{"sessionId":"main","update":{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"первый"}}}}`)
				fmt.Println(`{"id":3,"result":{"stopReason":"end_turn"}}`)
				fmt.Println(`{"id":0,"method":"_qwencode/start_turn","params":{"sessionId":"foreign","source":"background_notification","taskId":"a","turnId":"t"}}`)
			case "session/list":
				listed = true
			case "":
				switch string(m.ID) {
				case "0":
					if string(m.Result) != `{"accepted":false}` {
						os.Exit(3)
					}
					fmt.Println(`{"id":1,"method":"_qwencode/start_turn","params":{"sessionId":"main","source":"background_notification","taskId":"a","turnId":"t"}}`)
				case "1":
					if string(m.Result) != `{"accepted":true}` {
						os.Exit(4)
					}
					fmt.Println(`{"id":2,"method":"session/request_permission","params":{"sessionId":"main","toolCall":{"title":"pwd"},"options":[{"kind":"allow_once","optionId":"ok"}]}}`)
				case "2":
					if !strings.Contains(string(m.Result), `"optionId":"ok"`) {
						os.Exit(5)
					}
					for _, chunk := range [][3]string{{"other", "a", "нет"}, {"t", "b", "нет"}, {"t", "a", "вто"}, {"t", "a", "рой"}} {
						fmt.Printf(`{"method":"session/update","params":{"sessionId":"main","update":{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"%s"},"_meta":{"source":"background_notification_response","backgroundTask":{"turnId":"%s","taskId":"%s"}}}}}`+"\n", chunk[2], chunk[0], chunk[1])
					}
					for _, id := range []string{"old", "t", "t"} {
						fmt.Printf(`{"method":"_qwencode/end_turn","params":{"sessionId":"main","source":"background_notification","turnId":"%s","reason":"end_turn"}}`+"\n", id)
					}
					fmt.Println(`{"id":3,"method":"_qwencode/start_turn","params":{"sessionId":"main","source":"background_notification","taskId":"a","turnId":"t"}}`)
				case "3":
					if string(m.Result) != `{"accepted":false}` {
						os.Exit(6)
					}
					rejected = true
				}
			}
			if listed && rejected {
				fmt.Println(`{"id":4,"result":{"sessions":[]}}`)
				listed = false
			}
		}
		os.Exit(0)
	}
	cmd, err := command(os.Args[0], []string{"-test.run=^TestQwenAfterTurn$"})
	if err != nil {
		t.Fatal(err)
	}
	cmd.Env = append(os.Environ(), "STROKA_TEST_QWEN_BACKGROUND=1")
	dir := t.TempDir()
	c, err := start(cmd, "qwen", dir)
	if err != nil {
		t.Fatal(err)
	}
	m := agents.New(testOpenCode{c})
	defer m.Shutdown()
	timer := time.AfterFunc(10*time.Second, c.Close)
	defer timer.Stop()
	events := make(chan agents.Event, 8)
	r, err := m.Run("user", "qwen", dir, "проверь", "", func(e agents.Event) {
		if e.Kind == "permission" || e.Kind == "backgroundAnswer" {
			events <- e
		}
	})
	if err != nil || r.Chat != "main" || r.Text != "первый" {
		t.Fatal(r, err)
	}
	for _, kind := range []string{"permission", "backgroundAnswer"} {
		select {
		case e := <-events:
			if e.Kind != kind || e.Chat != "main" || e.Agent != "qwen" || e.Root != dir {
				t.Fatal(e)
			}
			if kind == "permission" {
				if len(e.Choices) != 1 || !e.Choices[0].AutoApprove || !m.Answer(e.ID, e.Ticket, "once") || m.Answer(e.ID, e.Ticket, "once") {
					t.Fatal(e)
				}
			} else if e.Text != "второй" || e.ID != "t" {
				t.Fatal(e)
			}
		case <-time.After(4 * time.Second):
			t.Fatal("Нет события Qwen", kind)
		}
	}
	if _, err := m.Chats("list", "qwen", dir, ""); err != nil || len(events) != 0 {
		t.Fatal(err, len(events))
	}
}

func TestOpenCodeAnnouncesChildAtStart(t *testing.T) {
	for _, agent := range []string{"opencode", "deepseek"} {
		replies := `{"id":1,"result":{}}
{"id":2,"result":{"sessionId":"p","configOptions":[{"id":"model","currentValue":"deepseek/v4"}]}}
`
		id := 3
		if agent == "deepseek" {
			replies += `{"id":3,"result":{"configOptions":[{"id":"model","currentValue":"deepseek/v4"}]}}
`
			id++
		}
		replies += fmt.Sprintf(`{"method":"session/update","params":{"sessionId":"p","update":{"sessionUpdate":"agent_message_chunk","_meta":{"opencode/child-session":{"id":"b","parentID":"other"}}}}}
{"method":"session/update","params":{"sessionId":"p","update":{"sessionUpdate":"tool_call","toolCallId":"t","kind":"think","status":"in_progress","rawInput":{"subagent_type":"developer"}}}}
{"method":"session/update","params":{"sessionId":"p","update":{"sessionUpdate":"agent_message_chunk","_meta":{"opencode/child-session":{"id":"a","parentID":"p"}}}}}
{"method":"session/update","params":{"sessionId":"p","update":{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"Ответ"}}}}
{"id":%d,"result":{"stopReason":"end_turn"}}`, id)
		c, sent := fixture(agent, replies)
		var order []string
		err := c.Prompt(context.Background(), "", "тест", func(k, v string) {
			switch k {
			case "session", "children", "text":
				order = append(order, k+":"+v)
			case "operation":
				order = append(order, k)
			}
		}, nil)
		if err != nil || strings.Join(order, " ") != "session:p children:p operation text:Ответ" || strings.Contains(sent.String(), "session/list") {
			t.Fatal(agent, err, order, sent)
		}
	}
}

func TestOpenCodeNoFalseChildren(t *testing.T) {
	c, sent := fixture("opencode", `{"id":1,"result":{}}
{"id":2,"result":{"sessions":[{"sessionId":"p","cwd":"/project"},{"sessionId":"c","cwd":"/other","_meta":{"opencode/child-session":{"id":"c","parentID":"p"}}}]}}
{"method":"session/update","params":{"sessionId":"p","update":{"sessionUpdate":"user_message_chunk","content":{"type":"text","text":"Субагенты"}}}}
{"id":3,"result":{}}
{"method":"session/update","params":{"sessionId":"p","update":{"sessionUpdate":"tool_call","toolCallId":"t","kind":"think","title":"subagent"}}}
{"id":4,"result":{"stopReason":"end_turn"}}`)
	if _, err := c.Chats(""); err != nil {
		t.Fatal(err)
	}
	lines, err := c.Load("p")
	if err != nil || len(lines) != 1 || lines[0].HasChildren {
		t.Fatal(lines, err)
	}
	err = c.Prompt(context.Background(), "p", "тест", func(k, v string) {
		if k == "children" {
			t.Fatal("Лишний раздел", v)
		}
	}, nil)
	if err != nil || strings.Count(sent.String(), "session/list") != 1 {
		t.Fatal(err, sent)
	}
}

// В 2.5.1 есть два разных события. Имя приходит до параметров,
// а при отказе заголовок и параметры могут уже отсутствовать.
func TestOpenCodeNamedSubagentLaunches(t *testing.T) {
	c, _ := fixture("opencode", `{"id":1,"result":{}}
{"id":2,"result":{"sessionId":"p"}}
{"method":"session/update","params":{"sessionId":"p","update":{"sessionUpdate":"tool_call","toolCallId":"a","kind":"think","name":"subagent","status":"pending","rawInput":{}}}}
{"method":"session/update","params":{"sessionId":"p","update":{"sessionUpdate":"tool_call_update","toolCallId":"a","kind":"think","status":"in_progress","rawInput":{"agent":"general","description":"Проверка","prompt":"скрыто"}}}}
{"method":"session/update","params":{"sessionId":"p","update":{"sessionUpdate":"tool_call","toolCallId":"b","kind":"think","name":"subagent","status":"pending"}}}
{"method":"session/update","params":{"sessionId":"p","update":{"sessionUpdate":"tool_call_update","toolCallId":"a","status":"failed"}}}
{"method":"session/update","params":{"sessionId":"p","update":{"sessionUpdate":"tool_call_update","toolCallId":"b","status":"failed"}}}
{"id":3,"result":{"stopReason":"end_turn"}}`)
	var events []string
	var calls []operation
	err := c.Prompt(context.Background(), "", "тест", func(k, v string) {
		switch k {
		case "children", "childrenFailed":
			events = append(events, fmt.Sprintf("%s:%s:%d", k, v, len(calls)))
		case "operation":
			var op operation
			if json.Unmarshal([]byte(v), &op) != nil || op.Kind != "subagent" || strings.Contains(v, "скрыто") {
				t.Fatal(v)
			}
			calls = append(calls, op)
		}
	}, nil)
	if err != nil || len(calls) != 5 || calls[1].Agent != "general" || calls[1].Task != "Проверка" || strings.Join(events, " ") != "children:p:0 childrenFailed:p:4" {
		t.Fatal(err, calls, events)
	}
}
