package acp

import (
	"context"
	"encoding/json"
	"io"
	"strings"
	"testing"
	"time"
)

func TestSettingsCodex(t *testing.T) {
	c, sent := fixture("codex", `
{"id":1,"result":{}}
{"id":2,"result":{"requiresOpenaiAuth":true,"account":null}}
{"id":3,"result":{"requiresOpenaiAuth":true,"account":{"type":"chatgpt","email":"private"}}}
{"id":4,"result":{"data":[{"model":"a","displayName":"A","isDefault":true}],"nextCursor":"page"}}
{"id":5,"result":{"data":[{"model":"b","defaultReasoningEffort":"low","supportedReasoningEfforts":[{"reasoningEffort":"high"},{"reasoningEffort":"low"}],"serviceTiers":[{"id":"priority","name":"Fast"}]}]}}
{"id":6,"result":{"data":[{"name":"Default","mode":"default"},{"name":"Plan","mode":"plan"}]}}
{"id":7,"result":{"config":{"model":"a","other":"private"}}}
{"id":8,"result":{"account":{}}}
{"id":9,"result":{"thread":{"id":"a"}}}
{"id":10,"result":{"turn":{"id":"t"}}}
{"method":"thread/tokenUsage/updated","params":{"threadId":"other","tokenUsage":{"last":{"totalTokens":15},"modelContextWindow":100}}}
{"method":"thread/tokenUsage/updated","params":{"threadId":"a","tokenUsage":{"last":{"totalTokens":23},"total":{"totalTokens":5678},"modelContextWindow":100}}}
{"method":"item/started","params":{"threadId":"a","turnId":"t","item":{"id":"cmd","type":"commandExecution","command":"go test","status":"inProgress"}}}
{"method":"item/completed","params":{"threadId":"a","turnId":"t","item":{"id":"cmd","type":"commandExecution","command":"go test","status":"completed","exitCode":0,"aggregatedOutput":"ok"}}}
{"method":"item/completed","params":{"threadId":"a","turnId":"t","item":{"id":"agent","type":"subAgentActivity","agentThreadId":"child","agentPath":"reviewer","kind":"started","model":"a"}}}
{"method":"item/completed","params":{"threadId":"a","turnId":"t","item":{"id":"wait","type":"collabAgentToolCall","prompt":"private","agentsStates":{"child":{"message":"Done","status":"completed"}}}}}
{"method":"item/completed","params":{"threadId":"a","turnId":"t","item":{"id":"file","type":"fileChange","status":"completed","changes":[{"path":"file.go","diff":"@@ -1 +1 @@\n-a\n+b","kind":{"type":"update"}}]}}}
{"method":"turn/completed","params":{"threadId":"a","turn":{"id":"t","status":"completed"}}}
`)
	if info, err := c.Settings("", "", ""); err != nil || !info.NeedsLogin {
		t.Fatal(info, err)
	}
	for _, step := range [][2]string{{"", ""}, {"model", "b"}, {"effort", "high"}, {"mode", "plan"}, {"speed", "priority"}} {
		info, err := c.Settings("", step[0], step[1])
		data, _ := json.Marshal(info)
		if err != nil || info.NeedsLogin || strings.Contains(string(data), "private") {
			t.Fatal(info, err)
		}
		if step[0] != "" && !validChoice(info.Controls, step[0], step[1]) {
			t.Fatal(info.Controls)
		}
	}
	if _, err := c.Settings("", "speed", "invalid"); err == nil {
		t.Fatal("неизвестное значение принято")
	}
	var ops []operation
	var usage []string
	err := c.Prompt(context.Background(), "", "привет", func(kind, text string) {
		switch kind {
		case "operation":
			var o operation
			if json.Unmarshal([]byte(text), &o) != nil || strings.Contains(text, "private") {
				t.Fatal(text)
			}
			ops = append(ops, o)
		case "usage":
			usage = append(usage, text)
		}
	}, nil)
	if err != nil || len(usage) != 1 || usage[0] != `{"used":23,"size":100}` {
		t.Fatal(err, usage)
	}
	if len(ops) != 5 || ops[0].ID != ops[1].ID || ops[1].Output != "ok" || ops[2].Agent != "reviewer" || ops[2].ID != ops[3].ID || ops[3].Output != "Done" || ops[4].Files[0].Path != "file.go" {
		t.Fatal(ops)
	}
	for _, key := range []string{`"model":"b"`, `"mode":"plan"`, `"effort":"high"`, `"serviceTier":"priority"`, `"cursor":"page"`} {
		if !strings.Contains(sent.String(), key) {
			t.Fatal(key, sent)
		}
	}
}

func TestCodexFileReads(t *testing.T) {
	for _, tt := range []struct {
		actions string
		read    bool
	}{
		{`[]`, false},
		{`[{"type":"read"}]`, true},
		{`[{"type":"read"},{"type":"read"}]`, true},
		{`[{"type":"read"},{"type":"unknown"}]`, false},
		{`[{"type":"search"},{"type":"read"}]`, false},
	} {
		var item codexItem
		if err := json.Unmarshal([]byte(`{"type":"commandExecution","status":"completed","command":"cat a","commandActions":`+tt.actions+`}`), &item); err != nil {
			t.Fatal(err)
		}
		if op := item.operation(); op.FileRead != tt.read || op.Kind != "execute" || op.Title != "cat a" {
			t.Fatal(tt.actions, op)
		}
		item.Status = "inProgress"
		if item.operation().FileRead {
			t.Fatal("незавершённую команду нельзя объединять")
		}
	}
	if op := (codexItem{Type: "imageView", Path: "image.png"}).operation(); op.Kind != "read" || !strings.Contains(op.Title, "image.png") {
		t.Fatal(op)
	}
}

func TestSettingsACP(t *testing.T) {
	c, sent := fixture("qwen", `
{"id":1,"result":{}}
{"id":2,"result":{"sessionId":"a","configOptions":[{"id":"mode","currentValue":"default","options":[{"value":"default"},{"value":"plan"}]}]}}
{"id":3,"result":{"configOptions":[{"id":"mode","currentValue":"plan","options":[{"value":"plan"}]},{"id":"model","currentValue":"a","options":[{"group":"g","options":[{"value":"a","name":"Model"}]}]}]}}
{"method":"session/update","params":{"sessionId":"a","update":{"sessionUpdate":"usage_update","used":54,"size":100}}}
{"method":"session/update","params":{"sessionId":"a","update":{"sessionUpdate":"tool_call","toolCallId":"t","title":"Task","rawInput":{"subagent_type":"developer","description":"Fix","prompt":"private"}}}}
{"method":"session/update","params":{"sessionId":"a","update":{"sessionUpdate":"tool_call_update","toolCallId":"t","status":"completed","content":[{"type":"content","content":{"type":"text","text":"done"}}]}}}
{"method":"session/update","params":{"sessionId":"a","update":{"sessionUpdate":"tool_call","toolCallId":"f","kind":"edit","content":[{"type":"diff","path":"app.js","oldText":"old","newText":"new"}]}}}
{"id":4,"result":{"stopReason":"end_turn"}}
`)
	if _, err := c.Settings("", "", ""); err != nil {
		t.Fatal(err)
	}
	info, err := c.Settings("", "mode", "plan")
	if err != nil || !validChoice(info.Controls, "model", "a") || info.Controls[0].Value != "plan" {
		t.Fatal(info, err)
	}
	var ops string
	if err := c.Prompt(context.Background(), "", "Hi", func(k, v string) { ops += v }, nil); err != nil {
		t.Fatal(err)
	}
	if strings.Count(sent.String(), "session/new") != 1 || strings.Contains(ops, "private") {
		t.Fatal(ops, sent)
	}
	for _, key := range []string{`"used":54`, `"agent":"developer"`, `"output":"done"`, `"before":"old"`, `"after":"new"`} {
		if !strings.Contains(ops, key) {
			t.Fatal(key, ops)
		}
	}
	info, err = c.Settings("a", "", "")
	if err != nil || info.Usage == nil || info.Usage.Used != 54 {
		t.Fatal(err, info)
	}
}

func TestSteeringScopedAndSerialized(t *testing.T) {
	c, _ := fixture("codex", "")
	r, w := io.Pipe()
	defer r.Close()
	defer w.Close()
	c.input = json.NewEncoder(w)
	c.session = "a"
	x := exchange{client: c}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	x.beginTurn(ctx, "t")
	if ok, err := c.Steer(context.Background(), "чужой запрос"); ok || err != nil {
		t.Fatal(ok, err)
	}
	done := make(chan bool, 1)
	dec := json.NewDecoder(r)
	for i := 0; i < 2; i++ {
		go func() { ok, err := c.Steer(ctx, "продолжай"); done <- ok && err == nil }()
		var req message
		if dec.Decode(&req) != nil || req.Method != "turn/steer" || !strings.Contains(string(req.Params), `"expectedTurnId":"t"`) {
			t.Fatal(req)
		}
		if i == 0 {
			if !c.acceptSteer(message{ID: req.ID, Result: json.RawMessage(`{"turnId":"t"}`)}) || !<-done {
				t.Fatal("нет подтверждения")
			}
		} else {
			x.finishTurn()
			if <-done {
				t.Fatal("поздний ответ")
			}
		}
	}
}

func TestOperationOutputAndResources(t *testing.T) {
	var ops []operation
	x := exchange{update: func(kind, text string) {
		var op operation
		if kind != "operation" || json.Unmarshal([]byte(text), &op) != nil {
			t.Fatal(kind, text)
		}
		ops = append(ops, op)
	}}
	var cmd commandOutput
	cmd.push(&x, "cmd", "a", false)
	cmd.push(&x, "cmd", "b", false)
	cmd.push(&x, "cmd", "c", true)
	text := ""
	for _, op := range ops {
		text += op.Delta
	}
	if text != "abc" {
		t.Fatal(text)
	}
	x.messageContent(json.RawMessage(`{"type":"resource","resource":{"uri":"file:///test/a.bin","blob":"AQ=="}}`))
	file := ops[len(ops)-1].Attachment
	if file == nil || file.Name != "a.bin" || file.Content != "AQ==" || file.Format != "base64" {
		t.Fatal(file)
	}
	x.operation(operation{ID: "long", Output: strings.Repeat("x", 70000)})
	if !strings.HasSuffix(ops[len(ops)-1].Output, "Вывод сокращён") {
		t.Fatal("слишком большой вывод")
	}
}
