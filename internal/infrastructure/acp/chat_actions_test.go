package acp

import (
	"context"
	"errors"
	"strings"
	"testing"
)

func TestChangeChatScope(t *testing.T) {
	const sessions = `{"sessions":[{"sessionId":"child","cwd":"/project","_meta":{"opencode/child-session":{"id":"child","parentID":"p"}}},{"sessionId":"prepared","cwd":"/project"},{"sessionId":"outside","cwd":"/other"}],"nextCursor":"loop"}`
	for _, id := range []string{"child", "prepared", "outside", "gone"} {
		c, sent := fixture("deepseek", `{"id":1,"result":{"agentCapabilities":{"sessionCapabilities":{"delete":{}}}}}
{"id":2,"result":`+sessions+`}
{"id":3,"result":`+sessions+`}`)
		c.prepared = "prepared"
		c.loaded = map[string]bool{id: true}
		if err := c.ChangeChat(context.Background(), id, "delete", ""); err == nil || strings.Contains(sent.String(), "session/delete") || strings.Count(sent.String(), "session/list") != 2 {
			t.Fatal(id, err, sent.String())
		}
	}
}

func TestChangeChatCodex(t *testing.T) {
	c, sent := fixture("codex", `{"id":1,"result":{}}
{"id":2,"result":{"data":[{"id":"a","cwd":"/project"},{"id":"b","cwd":"/project"}]}}
{"id":3,"result":{"data":[],"nextCursor":"second"}}
{"id":4,"result":{"data":[{"id":"a","cwd":"/project"}]}}
{"id":5,"result":{}}
{"id":6,"result":{"data":[{"id":"a","cwd":"/project"}]}}
{"id":7,"result":{}}`)
	page, err := c.Chats("")
	if err != nil || !page.CanRename || !page.CanDelete {
		t.Fatal(page, err)
	}
	c.loaded["a"] = true
	c.session = "a"
	if err = c.ChangeChat(context.Background(), "a", "rename", "Тема"); err != nil {
		t.Fatal(err)
	}
	if err = c.ChangeChat(context.Background(), "a", "delete", ""); err != nil {
		t.Fatal(err)
	}
	if _, err = c.Load("a"); err == nil || !c.listed["b"] || c.session != "" {
		t.Fatal("неверное состояние после удаления")
	}
	for _, want := range []string{`"method":"thread/name/set","params":{"name":"Тема","threadId":"a"}`, `"method":"thread/delete","params":{"threadId":"a"}`, `"cursor":"second"`} {
		if !strings.Contains(sent.String(), want) {
			t.Fatal(want, sent.String())
		}
	}
}

func TestChangeChatACP(t *testing.T) {
	for _, agent := range []string{"qwen", "opencode", "deepseek"} {
		c, sent := fixture(agent, `{"id":1,"result":{"agentInfo":{"version":"2.5.1"},"agentCapabilities":{"sessionCapabilities":{"delete":{}}}}}
{"id":2,"result":{"sessions":[{"sessionId":"ses_test","cwd":"/project"}]}}
{"id":3,"error":{"code":-32601}}`)
		if err := c.ChangeChat(context.Background(), "ses_test", "delete", ""); !errors.Is(err, errNoMethod) || c.canDelete || !c.canRename {
			t.Fatal(agent, err)
		}
		if !strings.Contains(sent.String(), `"method":"session/delete","params":{"sessionId":"ses_test"}`) {
			t.Fatal(sent.String())
		}
	}
	c, sent := fixture("qwen", `{"id":1,"result":{}}
{"id":2,"result":{"sessions":[{"sessionId":"chat","cwd":"/project"}]}}
{"id":3,"result":{"success":true}}
{"id":4,"result":{"sessions":[{"sessionId":"chat","cwd":"/project"}]}}
{"id":5,"result":{"success":false}}`)
	if err := c.ChangeChat(context.Background(), "chat", "rename", "Тема"); err != nil {
		t.Fatal(err)
	}
	if err := c.ChangeChat(context.Background(), "chat", "delete", ""); err == nil {
		t.Fatal("отказ Qwen принят за удаление")
	}
	if !strings.Contains(sent.String(), `"method":"renameSession","params":{"cwd":"/project","sessionId":"chat","title":"Тема"}`) || !strings.Contains(sent.String(), `"method":"deleteSession"`) {
		t.Fatal(sent.String())
	}
}

func TestOpenCodeChatArguments(t *testing.T) {
	for _, id := range []string{"ses_a/b", "ses_a?x", "ses_a%20", "ses_a&b", "--help", "ses_"} {
		if sessionID.MatchString(id) {
			t.Fatal(id)
		}
	}
	for _, path := range []string{"opencode.CMD", "opencode.bat"} {
		if directProgram(path) {
			t.Fatal(path)
		}
	}
	c, _ := fixture("opencode", `{"id":1,"result":{"agentInfo":{"version":"1.19.6"}}}
{"id":2,"result":{"sessions":[]}}
{"id":3,"result":{"sessions":[{"sessionId":"ses_old","cwd":"/project"},{"sessionId":"ses_other","cwd":"/project"}]}}`)
	page, err := c.Chats("")
	if err != nil || page.CanRename || !page.CanDelete {
		t.Fatal(page, err)
	}
	c.ForgetChat("ses_old")
	page, err = c.Chats("")
	if err != nil || len(page.Chats) != 1 || page.Chats[0].ID != "ses_other" {
		t.Fatal(page, err)
	}
}
