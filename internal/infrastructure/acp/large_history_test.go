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
	"unicode/utf8"
)

// Настоящие каналы процесса важны: у Scanner в старых фикстурах был
// другой предел, а после первого запроса stdout читает фоновая горутина.
func TestLargeCodexHistory(t *testing.T) {
	if os.Getenv("STROKA_TEST_CODEX_HISTORY") == "1" {
		scan := bufio.NewScanner(os.Stdin)
		for scan.Scan() {
			var req struct {
				ID     int
				Method string
				Params struct {
					ThreadID, Cursor, ItemsView, SortDirection string
					DeferImages                                bool
					Limit                                      int
				}
			}
			if json.Unmarshal(scan.Bytes(), &req) != nil {
				os.Exit(1)
			}
			switch req.Method {
			case "initialize":
				fmt.Printf(`{"id":%d,"result":{}}`+"\n", req.ID)
			case "initialized":
			case "thread/list":
				fmt.Printf(`{"id":%d,"result":{"data":[{"id":"chat","cwd":"/project"}]}}`+"\n", req.ID)
			case "thread/resume":
				fmt.Printf(`{"id":%d,"result":{"thread":{"id":"chat","cwd":"/project"}}}`+"\n", req.ID)
			case "thread/turns/list":
				if req.Params.ThreadID != "chat" || req.Params.ItemsView != "full" ||
					req.Params.SortDirection != "desc" || !req.Params.DeferImages || req.Params.Limit != 4 {
					os.Exit(2)
				}
				if req.Params.Cursor == "" {
					fmt.Printf(`{"id":%d,"result":{"data":[{"items":[{"type":"userMessage","content":[{"type":"text","text":"Вопрос"},{"type":"image","url":"data:image/png;base64,%s"}]},{"type":"commandExecution","aggregatedOutput":"%s"},{"type":"agentMessage","text":"Ответ"},{"type":"userMessage","content":[{"type":"text","text":"Уточнение"}]}]}],"nextCursor":"next"}}`+"\n", req.ID, strings.Repeat("x", 9<<20), strings.Repeat("y", 1<<20))
				} else if req.Params.Cursor == "next" {
					fmt.Printf(`{"id":%d,"result":{"data":[{"items":[{"type":"agentMessage","text":"Начало"}]}]}}`+"\n", req.ID)
				} else {
					os.Exit(3)
				}
			case "turn/start":
				if req.Params.ThreadID != "chat" {
					os.Exit(4)
				}
				fmt.Printf(`{"id":%d,"result":{"turn":{"id":"live"}}}`+"\n", req.ID)
				fmt.Println(`{"method":"item/agentMessage/delta","params":{"threadId":"chat","turnId":"live","itemId":"answer","delta":"Новый ответ"}}`)
				fmt.Println(`{"method":"turn/completed","params":{"threadId":"chat","turn":{"id":"live","status":"completed"}}}`)
			default:
				os.Exit(5)
			}
		}
		os.Exit(0)
	}
	for _, background := range []bool{false, true} {
		t.Run(fmt.Sprintf("background=%v", background), func(t *testing.T) {
			cmd, err := command(os.Args[0], []string{"-test.run=^TestLargeCodexHistory$"})
			if err != nil {
				t.Fatal(err)
			}
			cmd.Env = append(os.Environ(), "STROKA_TEST_CODEX_HISTORY=1")
			c, err := start(cmd, "codex", "/project")
			if err != nil {
				t.Fatal(err)
			}
			defer c.Close()
			timer := time.AfterFunc(20*time.Second, c.Close)
			defer timer.Stop()
			if background {
				c.WatchBackground(nil, nil)
			}
			if _, err = c.Chats(""); err != nil {
				t.Fatal(err)
			}
			lines, err := c.Load("chat")
			if err != nil {
				t.Fatal(err)
			}
			if len(lines) != 4 {
				t.Fatalf("Сообщений %d, ожидалось 4", len(lines))
			}
			for i, want := range []string{"Начало", "Вопрос", "Ответ", "Уточнение"} {
				if lines[i].Text != want || lines[i].Steered != (i == 3) {
					t.Fatalf("Потеря или подмена сообщения %d", i)
				}
			}
			var answer, chat string
			err = c.Prompt(context.Background(), "chat", "Дальше", func(kind, text string) {
				switch kind {
				case "text":
					answer += text
				case "session":
					chat = text
				}
			}, nil)
			if err != nil || chat != "chat" || answer != "Новый ответ" {
				t.Fatal(err, chat, answer)
			}
		})
	}
}

func TestCodexHistoryLastMessages(t *testing.T) {
	c, sent := fixture("codex", `
{"id":1,"result":{"thread":{"id":"a","cwd":"/project"}}}
{"id":2,"result":{"data":[{"items":[{"type":"agentMessage","text":"Конец"}]},{"items":[{"type":"agentMessage","text":"Середина"}]}],"nextCursor":"older"}}
{"id":3,"result":{"data":[{"items":[{"type":"agentMessage","text":"`+strings.Repeat("x", historyTextLimit)+`"}]}],"nextCursor":"unused"}}
`)
	c.listed, c.loaded = map[string]bool{"a": true}, map[string]bool{}
	lines, err := c.Load("a")
	if err != nil || len(lines) != 2 || !c.loaded["a"] || !lines[0].HistoryTruncated ||
		lines[0].Text != "Середина" || lines[1].Text != "Конец" || lines[1].HistoryTruncated ||
		strings.Contains(sent.String(), "unused") || c.historyRequest.Load() != 0 {
		t.Fatal(err, len(lines), sent)
	}
}

func TestCodexHistoryUTF8Limit(t *testing.T) {
	for _, suffix := range []string{"", "!"} {
		c, _ := fixture("codex", `{"id":1,"result":{"thread":{"id":"a","cwd":"/project","turns":[{"items":[{"type":"agentMessage","text":"`+strings.Repeat("ж", historyTextLimit/2)+suffix+`"}]}]}}}`)
		lines, err := c.history("a", nil)
		if err != nil || len(lines) != 1 || lines[0].HistoryTruncated != (suffix != "") ||
			len(lines[0].Text) != historyTextLimit-len(suffix) || !utf8.ValidString(lines[0].Text) || !strings.HasSuffix(lines[0].Text, "ж"+suffix) {
			t.Fatal(err, len(lines), suffix)
		}
	}
}

func TestCodexLegacyHistory(t *testing.T) {
	c, sent := fixture("codex", `
{"id":1,"error":{"code":-32600}}
{"id":2,"result":{"thread":{"id":"a","cwd":"/project"}}}
{"id":3,"error":{"code":-32601}}
{"id":4,"result":{"thread":{"id":"a","cwd":"/project","turns":[{"items":[{"type":"commandExecution","aggregatedOutput":"`+strings.Repeat("x", maxEventBytes)+`"},{"type":"agentMessage","text":"Первый"}]},{"items":[{"type":"agentMessage","text":"Последний"}]}]}}}
`)
	c.listed, c.loaded = map[string]bool{"a": true}, map[string]bool{}
	lines, err := c.Load("a")
	if err != nil || len(lines) != 2 || !lines[0].ReadOnly || c.loaded["a"] || lines[0].HistoryTruncated ||
		lines[0].Text != "Первый" || lines[1].Text != "Последний" || !strings.Contains(sent.String(), `"includeTurns":true`) {
		t.Fatal(err, len(lines), sent)
	}
}

func TestCodexHistoryRejectsWrongThreadOrCycle(t *testing.T) {
	for _, replies := range []string{
		`{"id":2,"error":{"code":-32602}}
{"id":3,"result":{"thread":{"id":"a","cwd":"/other"}}}`,
		`{"id":2,"error":{"code":-32600}}
{"id":3,"result":{"thread":{"id":"b","cwd":"/project"}}}`,
		`{"id":2,"result":{"nextCursor":"one"}}
{"id":3,"result":{"nextCursor":"two"}}
{"id":4,"result":{"nextCursor":"one"}}`,
	} {
		c, sent := fixture("codex", `{"id":1,"result":{"thread":{"id":"a","cwd":"/project"}}}
`+replies)
		c.listed, c.loaded = map[string]bool{"a": true}, map[string]bool{}
		lines, err := c.Load("a")
		if err != errProtocol || lines != nil || c.loaded["a"] || c.historyRequest.Load() != 0 {
			t.Fatal(err, len(lines), sent)
		}
	}
}
