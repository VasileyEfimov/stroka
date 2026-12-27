package acp

import (
	"encoding/json"
	"errors"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"time"

	"stroka/internal/usecase/agents"
)

// Клиенты разных версий могут возвращать историю всего профиля даже при
// переданном cwd. Отсекаем соседние каталоги до отправки заголовков в окно.
func sameRoot(root, cwd string) bool {
	if !filepath.IsAbs(cwd) {
		return false
	}
	a, b := filepath.Clean(root), filepath.Clean(cwd)
	if runtime.GOOS == "windows" {
		return strings.EqualFold(a, b)
	}
	return a == b
}

// OpenCode 1.19.6 перечисляет только основные чаты. При завершении task
// и повторном воспроизведении истории он отдаёт оба ID в rawOutput.
// Принимаем их только для того же вызова субагента в проверенном чате.
// Текст ответа, разметка task и название чата не определяют родство.
func (x *exchange) observeTask(parent string, t acpTool) {
	if t.ToolCallID == "" || parent == "" {
		return
	}
	if t.Kind == "think" {
		var input struct {
			Agent string `json:"subagent_type"`
		}
		if json.Unmarshal(t.RawInput, &input) == nil && input.Agent != "" {
			if x.taskCalls == nil {
				x.taskCalls = map[string]bool{}
			}
			x.taskCalls[t.ToolCallID] = true
		}
	}
	if !x.taskCalls[t.ToolCallID] || t.Status != "completed" {
		return
	}
	delete(x.taskCalls, t.ToolCallID)
	var output struct {
		Metadata struct{ SessionID, ParentSessionID string }
	}
	if json.Unmarshal(t.RawOutput, &output) != nil {
		return
	}
	child := output.Metadata.SessionID
	if output.Metadata.ParentSessionID != parent || child == "" || child == parent || x.loaded[child] {
		return
	}
	if x.taskChats == nil {
		x.taskChats = make(map[string]agents.Child)
	}
	x.taskChats[child] = agents.Child{ID: child, Parent: parent, Title: t.Title}
	delete(x.listed, child)
	x.stream.remember(parent, parent, child)
}

func (c *client) Chats(cursor string) (agents.Page, error) {
	var page agents.Page
	timer := time.AfterFunc(time.Minute, c.Close)
	defer timer.Stop()
	x := exchange{client: c}
	if err := x.initialize(); err != nil {
		return page, err
	}
	page.CanRename, page.CanDelete = c.canRename, c.canDelete
	if cursor == "" {
		clear(c.listed)
		clear(c.listedParents)
	}
	add := func(id, cwd, title string, updated int64) {
		if id == "" || id == c.prepared || c.removed[id] || !sameRoot(c.root, cwd) {
			return
		}
		c.listed[id] = true
		title = strings.TrimSpace(strings.SplitN(title, "\n", 2)[0])
		if title == "" {
			title = "Чат без названия"
		}
		if r := []rune(title); len(r) > 160 {
			title = string(r[:160]) + "…"
		}
		page.Chats = append(page.Chats, agents.Chat{ID: id, Title: title, Updated: updated})
	}
	p := object{"cwd": c.root}
	if cursor != "" {
		p["cursor"] = cursor
	}
	if c.agent == "codex" {
		p["sourceKinds"] = []string{"cli", "vscode", "appServer", "exec"}
		p["modelProviders"] = []string{}
		p["limit"] = 50
		p["sortKey"] = "updated_at"
		var result struct {
			Data []struct {
				ID, Cwd, Preview, Name string
				UpdatedAt              int64
			}
			NextCursor string
		}
		if err := x.call("thread/list", p, &result); err != nil {
			return page, err
		}
		for _, thread := range result.Data {
			title := thread.Name
			if title == "" {
				title = thread.Preview
			}
			add(thread.ID, thread.Cwd, title, thread.UpdatedAt)
		}
		page.Cursor = result.NextCursor
	} else {
		var result struct {
			Sessions []struct {
				SessionID, Cwd, Title, UpdatedAt string
				Meta                             childMeta `json:"_meta"`
			}
			NextCursor string
		}
		if err := x.call("session/list", p, &result); err != nil {
			return page, err
		}
		for _, s := range result.Sessions {
			if _, known := c.taskChats[s.SessionID]; known {
				if !sameRoot(c.root, s.Cwd) || s.Meta.Child != nil {
					delete(c.taskChats, s.SessionID)
				} else {
					continue
				}
			}
			if child := s.Meta.Child; c.openCode() && child != nil {
				if child.ID == s.SessionID && child.ID != "" && child.ParentID != "" && child.ParentID != child.ID && sameRoot(c.root, s.Cwd) {
					if c.listedParents == nil {
						c.listedParents = make(map[string]bool)
					}
					c.listedParents[child.ParentID] = true
					title := strings.TrimSpace(child.Title)
					if title == "" {
						title = s.Title
					}
					sub := agents.Child{ID: child.ID, Parent: child.ParentID, Title: title}
					if stamp, err := time.Parse(time.RFC3339, s.UpdatedAt); err == nil {
						sub.Updated = stamp.UnixMilli()
					}
					page.Children = append(page.Children, sub)
				}
				continue
			}
			t, _ := time.Parse(time.RFC3339, s.UpdatedAt)
			add(s.SessionID, s.Cwd, s.Title, t.Unix())
		}
		page.Cursor = result.NextCursor
	}
	if page.Cursor == cursor {
		page.Cursor = ""
	}
	return page, nil
}

// После остановки процесса панель помнит чат, но новый клиент ещё не
// подтвердил его каталог. Ищем точный ID в той же выдаче, что и в меню.
// Повтор курсора не должен зациклить отправку на старой версии клиента.
func (c *client) ensureChat(chat string) error {
	if chat == "" || c.loaded[chat] {
		return nil
	}
	seen := map[string]bool{}
	for cursor := ""; !c.listed[chat]; {
		if seen[cursor] {
			return errors.New("Чат не найден в истории этого пространства. Обновите список чатов или начните новый")
		}
		seen[cursor] = true
		page, err := c.Chats(cursor)
		if err != nil {
			return err
		}
		cursor = page.Cursor
	}
	// Лента уже в окне. Не запрашиваем страницы ходов Codex и не
	// передаём повторные сообщения session/load в обработчик нового ответа.
	c.session = chat
	x := exchange{client: c}
	if c.agent == "codex" {
		if _, err := x.resumeThread(chat); err != nil {
			if errors.Is(err, errInvalidRequest) {
				return errors.New("Codex не возобновил чат. Если он занят в другом клиенте, дождитесь окончания ответа и повторите отправку")
			}
			return err
		}
	} else if err := x.loadACP(); err != nil {
		return err
	}
	c.loaded[chat] = true
	return nil
}

func (c *client) Load(chat string) ([]agents.Line, error) {
	// Идентификаторы приходят только из проверенной выдачи этого процесса.
	if !c.listed[chat] && !c.loaded[chat] {
		return nil, errors.New("Обновите список чатов текущего пространства")
	}
	c.session = chat
	// Повторный session/load заменяет подписку OpenCode 2.5.1. Тогда
	// повторное поручение прежнему субагенту может зависнуть на разрешении.
	// У живой подписки сохранённая в окне лента обновляется по событиям.
	if c.loaded[chat] && (!c.openCode() || c.stream.followsChildren(chat, c.legacyHandoff)) {
		return nil, nil
	}
	lines, err := c.history(chat, nil)
	if err == nil && (len(lines) == 0 || !lines[0].ReadOnly) {
		c.loaded[chat] = true
	}
	return lines, err
}

// История субагента доступна только через родителя текущего проекта.
// Связь подтверждается данными session/list либо операции task. Не регистрируем
// дочерний чат как доступный для отправки и не меняем выбранную модель.
func (c *client) Children(parent, child string) ([]agents.Child, error) {
	if !c.openCode() || !c.loaded[parent] {
		return nil, nil
	}
	// Чтение карточки не должно сбрасывать проверенные ID открытого меню.
	listed, parents := c.listed, c.listedParents
	c.listed = make(map[string]bool)
	c.listedParents = nil
	defer func() { c.listed, c.listedParents = listed, parents }()
	byParent := make(map[string][]agents.Child)
	seen := map[string]bool{}
	for cursor := ""; !seen[cursor]; {
		seen[cursor] = true
		page, err := c.Chats(cursor)
		if err != nil {
			return nil, err
		}
		for _, sub := range page.Children {
			byParent[sub.Parent] = append(byParent[sub.Parent], sub)
		}
		cursor = page.Cursor
	}
	for _, sub := range c.taskChats {
		byParent[sub.Parent] = append(byParent[sub.Parent], sub)
	}
	// Порядок карточек при обновлении не должен зависеть от обхода map.
	for _, group := range byParent {
		slices.SortFunc(group, func(a, b agents.Child) int {
			if a.Title == b.Title {
				return strings.Compare(a.ID, b.ID)
			}
			return strings.Compare(a.Title, b.Title)
		})
	}
	// Дочернее задание может попасть на другую страницу раньше своего родителя.
	var children []agents.Child
	queue := []string{parent}
	visited := map[string]bool{parent: true}
	for len(queue) > 0 {
		id := queue[0]
		queue = queue[1:]
		for _, sub := range byParent[id] {
			if visited[sub.ID] {
				continue
			}
			visited[sub.ID] = true
			c.stream.remember(parent, id, sub.ID)
			if sub.ID == child {
				replay := c.stream.childReplay(parent, sub)
				lines, err := c.history(child, &replay)
				sub.Lines = lines
				sub.Progress = c.stream.childProgress(parent, child)
				if err == nil && sub.Progress != nil && replay.seq == sub.Progress.Seq {
					sub.Observation = replay.stage
					sub.CanReload = c.legacyHandoff && !c.stream.followsChildren(parent, true)
				}
				return []agents.Child{sub}, err
			}
			if child == "" {
				sub.Progress = c.stream.childProgress(parent, sub.ID)
				children = append(children, sub)
			}
			queue = append(queue, sub.ID)
		}
	}
	return children, nil
}

func (c *client) history(chat string, child *childReplay) ([]agents.Line, error) {
	timer := time.AfterFunc(time.Minute, c.Close)
	defer timer.Stop()
	x := exchange{client: c}
	lines := []agents.Line{}
	size := 0
	var chunk strings.Builder
	var lastID, messageID string
	appendText := func(kind, text string) error {
		size += len(text)
		if size > 6<<20 {
			return errors.New("История чата превышает 6 МиБ")
		}
		if text == "" {
			return nil
		}
		steered := kind == "steered"
		if steered {
			kind = "question"
		}
		// В старом чате ответ о запуске и поздний итог идут подряд.
		// Склеиваем фрагменты одного сообщения, сохраняя границы разных ID.
		same := messageID == "" || lastID == "" || messageID == lastID
		lastID = messageID
		if n := len(lines); same && n > 0 && lines[n-1].Kind == kind && !(c.agent == "codex" && kind == "question") {
			chunk.WriteString(text)
			lines[n-1].Text = chunk.String()
		} else {
			chunk.Reset()
			chunk.WriteString(text)
			lines = append(lines, agents.Line{Kind: kind, Text: chunk.String(), Steered: steered})
		}
		return nil
	}
	if c.agent == "codex" {
		// Внешний сеанс может быть доступен для чтения, но не для
		// возобновления. В таком случае не разрешаем turn/start.
		readOnly := false
		reset := func() { lines = nil; chunk.Reset(); size = 0 }
		if err := x.resumeCodex(chat, appendText, reset, &readOnly); err != nil {
			if errors.Is(err, errInvalidRequest) {
				return nil, errors.New("Codex пока не отдаёт историю этого чата (-32600). Если чат открыт в другом клиенте, дождитесь окончания ответа и обновите список")
			}
			return nil, err
		}
		if readOnly {
			if len(lines) == 0 {
				lines = append(lines, agents.Line{Kind: "answer", Text: "В этом чате пока нет сохранённых сообщений."})
			}
			lines[0].ReadOnly = true
			return lines, nil
		}
	} else {
		hasChildren := c.listedParents[chat]
		x.notify = func(msg message) (bool, error) {
			var p struct {
				SessionID string
				Update    struct {
					SessionUpdate, MessageID string
					Meta                     childMeta `json:"_meta"`
					acpTool
				}
			}
			if msg.Method != "session/update" || json.Unmarshal(msg.Params, &p) != nil || p.SessionID != chat {
				return false, nil
			}
			if sub := p.Update.Meta.Child; c.openCode() && sub != nil && sub.ID != chat {
				hasChildren = hasChildren || sub.ParentID == chat && sub.ID != ""
				return false, nil
			}
			if c.openCode() && (p.Update.SessionUpdate == "tool_call" || p.Update.SessionUpdate == "tool_call_update") {
				x.observeTask(chat, p.Update.acpTool)
				if child != nil {
					child.tool(p.Update.ToolCallID, p.Update.Status)
				}
			}
			var content struct{ Type, Text string }
			if json.Unmarshal(p.Update.Content, &content) != nil || content.Type != "text" {
				return false, nil
			}
			if child != nil {
				child.text(p.Update.SessionUpdate, content.Text)
			}
			if c.openCode() {
				messageID = p.Update.MessageID
			}
			switch p.Update.SessionUpdate {
			case "user_message_chunk":
				return false, appendText("question", content.Text)
			case "agent_message_chunk":
				return false, appendText("answer", content.Text)
			}
			return false, nil
		}
		if child != nil {
			err := x.call("session/load", object{"cwd": x.root, "sessionId": chat, "mcpServers": []string{}}, nil)
			return lines, err
		}
		if err := x.loadACP(); err != nil {
			return nil, err
		}
		// В старом OpenCode связь появляется только при воспроизведении task.
		// Не запрашиваем session/list повторно и не читаем переписку ребёнка.
		for _, sub := range c.taskChats {
			if sub.Parent == chat {
				hasChildren = true
				break
			}
		}
		if hasChildren {
			if len(lines) == 0 {
				lines = append(lines, agents.Line{Kind: "answer", Text: "В этом чате пока нет сохранённых сообщений."})
			}
			lines[0].HasChildren = true
		}
	}
	return lines, nil
}

func (x *exchange) loadACP() error {
	var result struct{ ConfigOptions []configOption }
	if err := x.call("session/load", object{"cwd": x.root, "sessionId": x.session, "mcpServers": []string{}}, &result); err != nil {
		return err
	}
	return x.selectModel(result.ConfigOptions)
}

type codexTurn struct {
	Items []struct {
		Type, Text string
		Content    json.RawMessage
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

// Для длинных диалогов не запрашиваем всю историю с выводом инструментов
// в одном сообщении app-server. Старые версии могут вернуть ходы сразу.
func (x *exchange) resumeCodex(chat string, appendText func(string, string) error, reset func(), readOnly *bool) error {
	result, err := x.resumeThread(chat)
	if err != nil {
		if !errors.Is(err, errInvalidRequest) {
			return err
		}
		*readOnly = true
		if err := x.call("thread/read", object{"threadId": chat, "includeTurns": false}, &result); err != nil {
			return err
		}
		if result.Thread.ID != chat || !sameRoot(x.root, result.Thread.Cwd) {
			return errProtocol
		}
	}
	turns := result.Thread.Turns
	cursor := ""
	for {
		next := ""
		if len(turns) == 0 {
			p := object{"threadId": chat, "sortDirection": "asc", "itemsView": "full", "limit": 8}
			if cursor != "" {
				p["cursor"] = cursor
			}
			var page struct {
				Data       []codexTurn
				NextCursor string
			}
			err := x.call("thread/turns/list", p, &page)
			if errors.Is(err, errInvalidRequest) {
				// Некоторые версии не отдают постранично ещё активный ход.
				// Повторно проверяем принадлежность и не дублируем уже прочитанное.
				var full threadResponse
				if err := x.call("thread/read", object{"threadId": chat, "includeTurns": true}, &full); err != nil {
					return err
				}
				if full.Thread.ID != chat || !sameRoot(x.root, full.Thread.Cwd) {
					return errProtocol
				}
				reset()
				turns = full.Thread.Turns
			} else if err != nil {
				return err
			} else {
				turns, next = page.Data, page.NextCursor
			}
		}
		for _, turn := range turns {
			kind := "question"
			for _, item := range turn.Items {
				switch item.Type {
				case "agentMessage":
					if err := appendText("answer", item.Text); err != nil {
						return err
					}
				case "userMessage":
					var parts []struct{ Type, Text string }
					if json.Unmarshal(item.Content, &parts) != nil {
						continue
					}
					var question strings.Builder
					for _, part := range parts {
						if part.Type == "text" {
							question.WriteString(part.Text)
						}
					}
					if err := appendText(kind, question.String()); err != nil {
						return err
					}
					kind = "steered"
				}
			}
		}

		if next == "" {
			return nil
		}
		if next == cursor {
			return errProtocol
		}
		cursor = next
		turns = nil
	}
}
