package acp

import (
	"bufio"
	"encoding/json"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"

	"stroka/internal/usecase/agents"
)

// После повторного session/load родителя OpenCode 2.5.1 теряет подписку
// на ранее созданного ребёнка, в том числе запрос разрешения на втором ходе.
// Имитируем оба поручения, возврат из меню и поздний ответ через stdin/stdout.
func TestOpenCodeRepeatChild(t *testing.T) {
	if os.Getenv("STROKA_TEST_REPEAT_CHILD") == "1" {
		scan := bufio.NewScanner(os.Stdin)
		round := 0
		for scan.Scan() {
			var m message
			if json.Unmarshal(scan.Bytes(), &m) != nil {
				os.Exit(1)
			}
			switch m.Method {
			case "initialize":
				if !strings.Contains(string(m.Params), `"opencode/child-session-updates":true`) {
					os.Exit(2)
				}
				fmt.Println(`{"id":1,"result":{}}`)
				continue
			case "session/new":
				fmt.Println(`{"id":2,"result":{"sessionId":"p"}}`)
				continue
			case "session/prompt":
				round++
				if round > 2 {
					os.Exit(3)
				}
				fmt.Println(`{"method":"session/update","params":{"sessionId":"p","update":{"sessionUpdate":"tool_call","name":"subagent","toolCallId":"launch","status":"pending"}}}`)
				fmt.Println(`{"method":"opencode/session/child_update","params":{"rootSessionId":"p","parentSessionId":"p","childSessionId":"a","type":"status","status":"running"}}`)
				fmt.Println(`{"method":"session/update","params":{"sessionId":"p","update":{"sessionUpdate":"tool_call_update","toolCallId":"launch","status":"completed","rawOutput":{"metadata":{"sessionID":"a","status":"running"}}}}}`)
				fmt.Println(`{"method":"session/update","params":{"sessionId":"p","update":{"sessionUpdate":"agent_message_chunk","messageId":"m","content":{"type":"text","text":"Жду"}}}}`)
				fmt.Printf("{\"id\":%s,\"result\":{\"stopReason\":\"end_turn\"}}\n", m.ID)
				if round == 2 {
					fmt.Println(`{"id":0,"method":"session/request_permission","params":{"sessionId":"p","toolCall":{"title":"pwd","_meta":{"opencode/child-session":{"id":"a","parentID":"p"}}},"options":[{"optionId":"once","kind":"allow_once"}]}}`)
					continue
				}
			case "":
				if string(m.ID) != "0" || !strings.Contains(string(m.Result), `"optionId":"once"`) {
					os.Exit(4)
				}
			default:
				os.Exit(5)
			}
			fmt.Println(`{"method":"opencode/session/child_update","params":{"rootSessionId":"p","parentSessionId":"p","childSessionId":"a","type":"update","update":{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"Только ребёнку"}}}}`)
			fmt.Println(`{"method":"opencode/session/child_update","params":{"rootSessionId":"p","parentSessionId":"p","childSessionId":"a","type":"status","status":"completed"}}`)
			fmt.Println(`{"method":"session/update","params":{"sessionId":"p","update":{"sessionUpdate":"agent_message_chunk","messageId":"late","content":{"type":"text","text":"Продолжение"}}}}`)
		}
		os.Exit(0)
	}
	cmd, err := command(os.Args[0], []string{"-test.run=^TestOpenCodeRepeatChild$"})
	if err != nil {
		t.Fatal(err)
	}
	cmd.Env = append(os.Environ(), "STROKA_TEST_REPEAT_CHILD=1")
	dir := t.TempDir()
	c, err := start(cmd, "opencode", dir)
	if err != nil {
		t.Fatal(err)
	}
	m := agents.New(testOpenCode{c})
	defer m.Shutdown()
	timer := time.AfterFunc(10*time.Second, c.Close)
	defer timer.Stop()
	events := make(chan agents.Event, 30)
	next := func(kind, text string) agents.Event {
		t.Helper()
		select {
		case e := <-events:
			if e.Kind != kind || !strings.Contains(e.Text, text) || e.Root != dir || e.Agent != "opencode" || e.Chat != "p" {
				t.Fatal(e)
			}
			return e
		case <-time.After(3 * time.Second):
			t.Fatal("Нет события", kind)
		}
		return agents.Event{}
	}
	chat := ""
	for _, id := range []string{"первое", "повторное"} {
		var dispatched bool
		r, err := m.Run(id, "opencode", dir, id, chat, func(e agents.Event) {
			if e.Agent != "" {
				events <- e
			} else if e.Kind == "operation" && strings.Contains(e.Text, `"state":"dispatched"`) {
				dispatched = true
			}
		})
		if err != nil || r.Chat != "p" || r.Text != "Жду" || !dispatched || !r.HasChildren {
			t.Fatal(err, r, dispatched)
		}
		if next("childStatus", "running").ID != "a" {
			t.Fatal("Другой субагент")
		}
		if chat != "" {
			e := next("permission", "pwd")
			if !m.Answer(e.ID, e.Ticket, "once") {
				t.Fatal("Разрешение потеряно")
			}
			next("permissionClosed", "")
		}
		next("childStatus", "completed")
		if next("backgroundChunk", "Продолжение").ID != "late" {
			t.Fatal("Другой ответ")
		}
		chat = r.Chat
		if lines, err := m.Load("return", "opencode", dir, chat); err != nil || lines != nil {
			t.Fatal(lines, err)
		}
	}
}

func TestOpenCodeBackgroundScope(t *testing.T) {
	s := &clientStream{roots: map[string]string{"p": "p", "q": "q"}, openCode: map[string]*openCodeFollow{
		"p": {parents: map[string]string{}}, "q": {parents: map[string]string{}},
	}}
	var seen []string
	send := func(method, params string) bool {
		m := message{Method: method, Params: json.RawMessage(params)}
		return s.openCodeMessage(&m, func(kind, chat, id, text string) {
			if kind == "childStatus" {
				var progress agents.ChildProgress
				if json.Unmarshal([]byte(text), &progress) != nil || progress.Seq == 0 || progress.Updated == 0 || strings.Contains(text, "секрет") {
					t.Fatal(text)
				}
				text = progress.State
			}
			seen = append(seen, strings.Join([]string{kind, chat, id, text}, "/"))
		})
	}
	const child = "opencode/session/child_update"
	send(child, `{"rootSessionId":"p","parentSessionId":"q","childSessionId":"a","type":"status","status":"failed"}`)
	send(child, `{"rootSessionId":"p","parentSessionId":"p","childSessionId":"a","type":"status","status":"created"}`)
	send(child, `{"rootSessionId":"q","parentSessionId":"q","childSessionId":"a","type":"status","status":"failed"}`)
	send(child, `{"rootSessionId":"p","parentSessionId":"a","childSessionId":"b","type":"status","status":"failed","error":{"message":"секрет"}}`)
	const update = "session/update"
	const chunk = `{"sessionId":"p","update":{"sessionUpdate":"agent_message_chunk","messageId":"m","content":{"type":"text","text":"фрагмент"}}}`
	s.current = &incoming{replay: "p"}
	if send(update, chunk) {
		t.Fatal("Перехват истории")
	}
	s.current = &incoming{replay: "q"}
	send(update, chunk)
	s.prompt = "q"
	send(update, chunk)
	send(update, `{"sessionId":"p","update":{"sessionUpdate":"agent_message_chunk","messageId":"m","content":{"type":"text","text":"секрет"},"_meta":{"opencode/child-session":{"id":"a","parentID":"p"}}}}`)
	send(update, `{"sessionId":"p","update":{"sessionUpdate":"tool_call","toolCallId":"1","name":"subagent","rawInput":{"prompt":"секрет"}}}`)
	send(update, `{"sessionId":"p","update":{"sessionUpdate":"tool_call_update","toolCallId":"1","status":"completed","rawOutput":{"metadata":{"sessionID":"old","status":"running"}}}}`)
	if len(seen) != 7 || strings.Join(seen[:4], ",") != "childStatus/p/a/created,childStatus/p/b/failed,backgroundChunk/p/m/фрагмент,backgroundChunk/p/m/фрагмент" ||
		!strings.HasPrefix(seen[4], "backgroundOperation/p/1/") || seen[5] != "childStatus/p/old/unknown" || !strings.Contains(seen[6], "dispatched") || strings.Contains(strings.Join(seen, ""), "секрет") {
		t.Fatal(seen)
	}
	s.prompt = "p"
	if send(update, chunk) {
		t.Fatal("Перехват основного хода")
	}
	c := client{agent: "deepseek", stream: s}
	c.ForgetChat("p")
	send(update, chunk)
	if len(seen) != 7 || s.followsChildren("p", false) {
		t.Fatal(seen)
	}
}

func TestOpenCodeReusedChild(t *testing.T) {
	f := &openCodeFollow{parents: map[string]string{}, started: 100}
	s := &clientStream{roots: map[string]string{"p": "p"}, prompt: "p", openCode: map[string]*openCodeFollow{"p": f}}
	send := func(update string) {
		data := json.RawMessage(`{"sessionId":"p","update":` + update + `}`)
		s.openCodeMessage(&message{Method: "session/update", Params: data}, func(kind, chat, id, text string) {
			if kind != "childStatus" || chat != "p" || strings.Contains(text, "секрет") {
				t.Fatal(kind, chat, id, text)
			}
		})
	}
	launch := func(id string) {
		send(`{"sessionUpdate":"tool_call","toolCallId":"t","name":"subagent","status":"pending","rawInput":{}}`)
		send(`{"sessionUpdate":"tool_call_update","toolCallId":"t","status":"in_progress","rawInput":{"sessionID":"old","prompt":"секрет"}}`)
		send(`{"sessionUpdate":"tool_call_update","toolCallId":"t","status":"completed","rawOutput":{"metadata":{"sessionID":"` + id + `","status":"running"}}}`)
	}
	launch("old")
	sub := agents.Child{ID: "old", Parent: "p", Updated: 101}
	read := s.childReplay("p", sub)
	if read.seq == 0 || s.childProgress("p", "old").Stage != "reused" || s.followsChildren("p", true) || !s.followsChildren("p", false) {
		t.Fatal("Потерян повторный запуск или сброшена подписка современной версии")
	}
	read.text("user_message_chunk", "старый запрос")
	read.text("agent_message_chunk", "прошлый ответ")
	if read.stage != "" {
		t.Fatal(read.stage)
	}
	read.text("user_message_chunk", "секрет")
	if read.stage != "question" {
		t.Fatal(read.stage)
	}
	read.tool("a", "pending")
	read.tool("b", "in_progress")
	read.tool("b", "completed")
	read.text("agent_message_chunk", "промежуточный текст")
	if read.stage != "tool" {
		t.Fatal(read.stage)
	}
	read.tool("a", "completed")
	if read.stage != "toolDone" {
		t.Fatal(read.stage)
	}
	read.text("agent_message_chunk", "итог")
	if read.stage != "answer" {
		t.Fatal(read.stage)
	}
	read.text("user_message_chunk", "другое поручение")
	if read.stage != "" {
		t.Fatal(read.stage)
	}
	sub.Updated = 99
	if s.childReplay("p", sub).seq != 0 {
		t.Fatal("Снимок раньше поручения")
	}
	sub.Updated = 101
	launch("old")
	if s.childProgress("p", "old").Seq == read.seq {
		t.Fatal("Повторный запуск принял старый снимок")
	}
	launch("other")
	if s.childProgress("p", "other").Stage == "reused" {
		t.Fatal("Подмена ID в результате")
	}
	p := openCodeChild{RootSessionID: "p", ChildSessionID: "old", ParentSessionID: "p"}
	if !s.observeChild(p) {
		t.Fatal("Потеряно живое событие")
	}
	s.publishChild(p, agents.ChildProgress{State: "completed"}, func(string, string, string, string) {})
	if !s.followsChildren("p", true) || s.childReplay("p", sub).seq != 0 {
		t.Fatal("Подписка уступила истории")
	}
}

func TestOpenCodeParentMessagesAfterHandoff(t *testing.T) {
	c, sent := fixture("opencode", `{"id":1,"result":{"agentInfo":{"version":"2.5.1"}}}
{"id":2,"result":{"sessions":[{"sessionId":"p","cwd":"/project"}]}}
{"method":"session/update","params":{"sessionId":"p","update":{"sessionUpdate":"agent_message_chunk","messageId":"m","content":{"type":"text","text":"Жду"}}}}
{"method":"session/update","params":{"sessionId":"p","update":{"sessionUpdate":"agent_message_chunk","messageId":"m","content":{"type":"text","text":" ответ"}}}}
{"method":"session/update","params":{"sessionId":"p","update":{"sessionUpdate":"agent_message_chunk","messageId":"n","content":{"type":"text","text":"Результат"}}}}
{"id":3,"result":{}}`)
	if _, err := c.Chats(""); err != nil {
		t.Fatal(err)
	}
	lines, err := c.Load("p")
	if err != nil || !c.legacyHandoff || len(lines) != 2 || lines[0].Text != "Жду ответ" || lines[1].Text != "Результат" || strings.Contains(sent.String(), "session/prompt") {
		t.Fatal(lines, err, sent)
	}
}
