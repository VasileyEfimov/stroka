package acp

import (
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"unicode/utf8"

	"stroka/internal/usecase/agents"
)

// В content встречаются и большие изображения. Сохраняем только текст
// пользователя, не копируем data URL и произвольное содержимое инструментов.
type questionText string

func (q *questionText) UnmarshalJSON(data []byte) error {
	var parts []struct{ Type, Text string }
	if len(data) == 0 || data[0] != '[' || json.Unmarshal(data, &parts) != nil {
		return nil
	}
	var text strings.Builder
	for _, part := range parts {
		if part.Type == "text" {
			text.WriteString(part.Text)
		}
	}
	*q = questionText(text.String())
	return nil
}

type codexTurn struct {
	Items []struct {
		Type, Text string
		Content    questionText
	}
}

type threadResponse struct {
	resumedConfig
	Thread struct {
		ID, Cwd string
		Turns   []codexTurn
	}
}

func (x *exchange) resumeThread(chat string) (threadResponse, error) {
	var result threadResponse
	if err := x.call("thread/resume", object{"threadId": chat, "excludeTurns": true}, &result); err != nil {
		return threadResponse{}, err
	}
	if result.Thread.ID != chat || !sameRoot(x.root, result.Thread.Cwd) {
		return threadResponse{}, errProtocol
	}
	if x.resumed == nil {
		x.resumed = make(map[string]resumedConfig)
	}
	x.resumed[chat] = result.resumedConfig
	return result, nil
}

// Последние ходы нужны в первую очередь. Идём от конца к началу
// до границы окна и не читаем оставшиеся страницы после неё.
type codexTail struct {
	lines     []agents.Line
	size      int
	truncated bool
}

func (h *codexTail) add(turns []codexTurn) {
	for _, turn := range turns {
		first := -1
		for i, item := range turn.Items {
			if item.Type == "userMessage" {
				first = i
				break
			}
		}
		for i := len(turn.Items) - 1; i >= 0; i-- {
			item := turn.Items[i]
			var line agents.Line
			switch item.Type {
			case "agentMessage":
				line = agents.Line{Kind: "answer", Text: item.Text}
			case "userMessage":
				line = agents.Line{Kind: "question", Text: string(item.Content), Steered: i != first}
			default:
				continue
			}
			if line.Text == "" {
				continue
			}
			if len(line.Text) > historyTextLimit-h.size {
				h.truncated = true
				// Не режем границы сообщений. Исключение — единственное последнее
				// сообщение крупнее окна. Его конец копируем с целого символа UTF-8.
				if len(h.lines) == 0 {
					tail := line.Text[len(line.Text)-historyTextLimit:]
					for !utf8.RuneStart(tail[0]) {
						tail = tail[1:]
					}
					line.Text = strings.Clone(tail)
					h.lines = append(h.lines, line)
				}
				return
			}
			h.size += len(line.Text)
			h.lines = append(h.lines, line)
		}
	}
}

func (x *exchange) codexHistory(chat string) ([]agents.Line, error) {
	result, err := x.resumeThread(chat)
	readOnly := errors.Is(err, errInvalidRequest)
	if readOnly {
		// Только проверенный thread/resume разрешает продолжение через turn/start.
		result, err = x.readThread(chat, false)
	}
	if err != nil {
		return nil, historyError(err)
	}
	tail := codexTail{lines: []agents.Line{}}
	if len(result.Thread.Turns) != 0 {
		// Старый Codex может вернуть все ходы в прямом порядке даже с excludeTurns.
		slices.Reverse(result.Thread.Turns)
		tail.add(result.Thread.Turns)
	} else if err = x.readTurns(chat, &tail); err != nil {
		return nil, historyError(err)
	}
	slices.Reverse(tail.lines)
	if readOnly && len(tail.lines) == 0 {
		tail.lines = []agents.Line{{Kind: "answer", Text: "В этом чате пока нет сохранённых сообщений."}}
	}
	if len(tail.lines) > 0 {
		tail.lines[0].ReadOnly = readOnly
		tail.lines[0].HistoryTruncated = tail.truncated
	}
	return tail.lines, nil
}

func historyError(err error) error {
	if errors.Is(err, errInvalidRequest) {
		return errors.New("Codex пока не отдаёт историю этого чата (-32600). Если чат открыт в другом клиенте, дождитесь окончания ответа и обновите список")
	}
	return err
}

func (x *exchange) readThread(chat string, includeTurns bool) (threadResponse, error) {
	var result threadResponse
	if err := x.call("thread/read", object{"threadId": chat, "includeTurns": includeTurns}, &result); err != nil {
		return threadResponse{}, err
	}
	if result.Thread.ID != chat || !sameRoot(x.root, result.Thread.Cwd) {
		return threadResponse{}, errProtocol
	}
	return result, nil
}

func (x *exchange) readTurns(chat string, tail *codexTail) error {
	seen := make(map[string]bool)
	for cursor := ""; !seen[cursor]; {
		seen[cursor] = true
		// summary может потерять уточнения и промежуточные ответы. Даже при
		// deferImages старый CLI присылает изображения внутри полного хода.
		p := object{"threadId": chat, "sortDirection": "desc", "itemsView": "full", "deferImages": true, "limit": 4}
		if cursor != "" {
			p["cursor"] = cursor
		}
		var page struct {
			Data       []codexTurn
			NextCursor string
		}
		err := x.call("thread/turns/list", p, &page)
		if errors.Is(err, errInvalidRequest) || errors.Is(err, errNoMethod) || errors.Is(err, errInvalidParams) {
			// Старый клиент или ещё активный ход. Полная выдача заменяет уже
			// прочитанные страницы только после повторной проверки ID и каталога.
			full, err := x.readThread(chat, true)
			if err != nil {
				return err
			}
			*tail = codexTail{lines: []agents.Line{}}
			slices.Reverse(full.Thread.Turns)
			tail.add(full.Thread.Turns)
			return nil
		}
		if err != nil {
			return err
		}
		tail.add(page.Data)
		if tail.truncated || page.NextCursor == "" {
			return nil
		}
		cursor = page.NextCursor
	}
	return errProtocol
}
