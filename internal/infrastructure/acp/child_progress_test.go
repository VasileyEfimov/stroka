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

func TestOpenCodeChildActivity(t *testing.T) {
	f := &openCodeFollow{parents: map[string]string{}}
	s := &clientStream{roots: map[string]string{"p": "p"}, openCode: map[string]*openCodeFollow{"p": f}}
	var updates []agents.ChildProgress
	emit := func(kind, chat, id, text string) {
		var progress agents.ChildProgress
		if kind != "childStatus" || chat != "p" || id != "a" || strings.Contains(text, "секрет") || json.Unmarshal([]byte(text), &progress) != nil {
			t.Fatal(kind, chat, id, text)
		}
		updates = append(updates, progress)
	}
	send := func(status, kind, meta string) {
		p := openCodeChild{RootSessionID: "p", ParentSessionID: "p", ChildSessionID: "a", Type: "status", Status: status}
		if kind != "" {
			p.Type = "update"
			p.Update = json.RawMessage(fmt.Sprintf(`{"sessionUpdate":"%s","content":{"text":"секрет"},"_meta":{"opencode/child-session":{"id":"a","parentID":"p"}%s}}`, kind, meta))
		}
		data, err := json.Marshal(p)
		if err != nil {
			t.Fatal(err)
		}
		s.openCodeMessage(&message{Method: "opencode/session/child_update", Params: data}, emit)
	}
	send("running", "", "")
	first := s.childProgress("p", "a")
	send("", "session_info_update", `,"opencode/retry":{"attempt":2,"error":{"status":429,"message":"секрет"},"nextRetryAt":"2026-12-24T11:00:00Z"}`)
	p := s.childProgress("p", "a")
	if p.Stage != "retry" || p.HTTP != 429 || p.Attempt != 2 || p.RetryAt == 0 || p.Seq <= first.Seq || first.Stage != "" {
		t.Fatal(first, p)
	}
	send("", "session_info_update", `,"opencode/retry":null`)
	send("", "agent_thought_chunk", "")
	send("", "tool_call", "")
	send("", "agent_message_chunk", "")
	send("completed", "", "")
	send("", "tool_call_update", "")
	if len(updates) != 7 || updates[2].Stage != "resumed" || updates[2].HTTP != 0 || updates[3].Stage != "thinking" || updates[4].Stage != "tool" || updates[5].Stage != "answer" || updates[6].State != "completed" {
		t.Fatal(updates)
	}
	s.disconnectChildren(emit)
	if len(updates) != 7 {
		t.Fatal("Потерян результат завершённого задания")
	}
}

// Проверяем настоящий обмен по двум каналам. Отзыв нулевого запроса
// должен освободить очередь, в том числе когда основное RPC уже вернулось.
func TestOpenCodeChildCancelPermission(t *testing.T) {
	if os.Getenv("STROKA_TEST_CHILD_CANCEL") == "1" {
		scan := bufio.NewScanner(os.Stdin)
		status := func(id, state string) {
			fmt.Printf(`{"method":"opencode/session/child_update","params":{"rootSessionId":"p","parentSessionId":"p","childSessionId":"%s","type":"status","status":"%s"}}`+"\n", id, state)
		}
		ask := func(id int) {
			fmt.Printf(`{"id":%d,"method":"session/request_permission","params":{"sessionId":"p","toolCall":{"title":"pwd"},"options":[{"optionId":"once","kind":"allow_once"}]}}`+"\n", id)
		}
		for scan.Scan() {
			var m message
			if json.Unmarshal(scan.Bytes(), &m) != nil {
				os.Exit(1)
			}
			switch m.Method {
			case "initialize":
				fmt.Println(`{"id":1,"result":{}}`)
			case "session/new":
				fmt.Println(`{"id":2,"result":{"sessionId":"p"}}`)
			case "session/prompt":
				status("a", "running")
				fmt.Println(`{"id":3,"result":{"stopReason":"end_turn"}}`)
				ask(0)
			case "test/revoke":
				ask(1)
				fmt.Println(`{"method":"$/cancel_request","params":{"requestId":1}}`)
				fmt.Println(`{"method":"$/cancel_request","params":{"requestId":0}}`)
				ask(2)
			case "":
				if string(m.ID) != "2" || !strings.Contains(string(m.Result), `"optionId":"once"`) {
					os.Exit(2)
				}
				status("a", "completed")
				status("b", "running")
				fmt.Println(`{"method":"session/update","params":{"sessionId":"p","update":{"sessionUpdate":"agent_thought_chunk","content":{"type":"text","text":"секрет"}}}}`)
				fmt.Println(`{"method":"session/update","params":{"sessionId":"p","update":{"sessionUpdate":"agent_message_chunk","messageId":"late","content":{"type":"text","text":"Продолжаю"}}}}`)
			case "test/exit":
				os.Exit(0)
			default:
				os.Exit(4)
			}
		}
		os.Exit(0)
	}
	cmd, err := command(os.Args[0], []string{"-test.run=^TestOpenCodeChildCancelPermission$"})
	if err != nil {
		t.Fatal(err)
	}
	cmd.Env = append(os.Environ(), "STROKA_TEST_CHILD_CANCEL=1")
	dir := t.TempDir()
	c, err := start(cmd, "opencode", dir)
	if err != nil {
		t.Fatal(err)
	}
	m := agents.New(testOpenCode{c})
	defer m.Shutdown()
	events := make(chan agents.Event, 30)
	next := func(kind, part string) agents.Event {
		t.Helper()
		select {
		case e := <-events:
			if e.Kind != kind || !strings.Contains(e.Text, part) || e.Chat != "p" {
				t.Fatal(e)
			}
			return e
		case <-time.After(4 * time.Second):
			t.Fatal("Нет события", kind, part)
		}
		return agents.Event{}
	}
	_, err = m.Run("request", "opencode", dir, "Проверь", "", func(e agents.Event) {
		if e.Agent != "" {
			events <- e
		}
	})
	if err != nil {
		t.Fatal(err)
	}
	next("childStatus", "running")
	canceled := next("permission", "pwd")
	if err = c.send(object{"method": "test/revoke"}); err != nil {
		t.Fatal(err)
	}
	if next("permissionClosed", "").ID != canceled.ID || m.Answer(canceled.ID, 1, "once") {
		t.Fatal("Отозванное разрешение осталось доступным")
	}
	form := next("permission", "pwd")
	if !m.Answer(form.ID, 1, "once") {
		t.Fatal("Следующее разрешение заблокировано")
	}
	next("permissionClosed", "")
	next("childStatus", "completed")
	next("childStatus", "running")
	if e := next("backgroundActivity", ""); e.Text != "" {
		t.Fatal(e)
	}
	next("backgroundChunk", "Продолжаю")
	if err = c.send(object{"method": "test/exit"}); err != nil {
		t.Fatal(err)
	}
	if next("childOffline", "offline").ID != "b" || c.stream.childProgress("p", "a").State != "completed" {
		t.Fatal("Повреждено состояние соседнего задания")
	}
}
