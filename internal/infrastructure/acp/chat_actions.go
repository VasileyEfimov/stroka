package acp

import (
	"context"
	"encoding/json"
	"errors"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

// Повторная проверка не заменяет список уже открытого меню. Между показом
// строки и подтверждением клиент мог сменить проект или удалить сеанс.
func (c *client) checkChat(ctx context.Context, chat string) error {
	listed, parents := c.listed, c.listedParents
	c.listed = make(map[string]bool)
	c.listedParents = nil
	defer func() { c.listed, c.listedParents = listed, parents }()
	seen := map[string]bool{}
	for cursor := ""; !seen[cursor]; {
		if err := ctx.Err(); err != nil {
			return err
		}
		seen[cursor] = true
		page, err := c.Chats(cursor)
		if err != nil {
			return err
		}
		if c.listed[chat] {
			return nil
		}
		cursor = page.Cursor
	}
	return errors.New("Чат не найден в истории этого каталога. Обновите список чатов")
}

func (c *client) ChangeChat(ctx context.Context, chat, action, title string) error {
	timer := time.AfterFunc(time.Minute, c.Close)
	defer timer.Stop()
	x := exchange{client: c}
	if err := x.initialize(); err != nil {
		return err
	}
	if !(action == "rename" && c.canRename || action == "delete" && c.canDelete) {
		return errNoMethod
	}
	if err := c.checkChat(ctx, chat); err != nil {
		return err
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	var err error
	switch {
	case c.agent == "codex":
		if action == "rename" {
			err = x.call("thread/name/set", object{"threadId": chat, "name": title}, nil)
		} else {
			err = x.call("thread/delete", object{"threadId": chat}, nil)
		}
	case action == "delete" && !c.legacyDelete:
		err = x.call("session/delete", object{"sessionId": chat}, nil)
	case c.agent == "qwen":
		params := object{"sessionId": chat, "cwd": c.root}
		if action == "rename" {
			params["title"] = title
		}
		var result struct{ Success bool }
		err = x.call(action+"Session", params, &result)
		if err == nil && !result.Success {
			return errors.New("Qwen не подтвердил изменение чата")
		}
	case c.openCode():
		err = c.openCodeChat(ctx, chat, action, title)
	default:
		return errNoMethod
	}
	if errors.Is(err, errNoMethod) {
		if action == "rename" {
			c.canRename = false
		} else {
			c.canDelete = false
		}
	}
	if err == nil && action == "delete" {
		c.ForgetChat(chat)
	}
	return err
}

// ForgetChat сбрасывает привязку в обоих клиентах общей истории OpenCode.
func (c *client) ForgetChat(chat string) {
	// Старый процесс OpenCode 1 после session delete ещё возвращает ID
	// из памяти без названия. Не даём выбрать его до отключения клиента.
	if c.openCode() && c.legacyDelete {
		if c.removed == nil {
			c.removed = make(map[string]bool)
		}
		c.removed[chat] = true
	}
	if c.prepared == chat {
		c.prepared = ""
	}
	for id, child := range c.taskChats {
		if child.Parent == chat {
			delete(c.taskChats, id)
		}
	}
	delete(c.listed, chat)
	delete(c.loaded, chat)
	delete(c.listedParents, chat)
	delete(c.options, chat)
	delete(c.usage, chat)
	delete(c.codexSettings, chat)
	delete(c.resumed, chat)
	if c.session == chat {
		c.session = ""
	}
	if s := c.stream; s != nil {
		s.mu.Lock()
		delete(s.openCode, chat)
		for id, root := range s.roots {
			if root == chat {
				delete(s.roots, id)
			}
		}
		s.mu.Unlock()
	}
}

// В командную строку обёрток cmd.exe нельзя помещать пользовательский текст.
func directProgram(path string) bool {
	ext := strings.ToLower(filepath.Ext(path))
	return ext != ".cmd" && ext != ".bat"
}

var sessionID = regexp.MustCompile(`^ses_[a-zA-Z0-9_-]+$`)

func (c *client) openCodeChat(ctx context.Context, chat, action, title string) error {
	if !sessionID.MatchString(chat) || c.executable == "" {
		return errors.New("Недопустимый идентификатор чата OpenCode")
	}
	args := []string{"session", "delete", chat}
	if action == "rename" {
		if !directProgram(c.executable) {
			return errNoMethod
		}
		body, err := json.Marshal(object{"title": title})
		if err != nil {
			return err
		}
		args = []string{"api", "PATCH", "/api/session/" + chat, "-H", "Content-Type: application/json", "-d", string(body)}
	}
	cmd, err := command(c.executable, args)
	if err != nil {
		return err
	}
	cmd.Dir = c.root
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	if err = cmd.Start(); err != nil {
		return errors.New("Не удалось запустить OpenCode")
	}
	stop := context.AfterFunc(ctx, func() { kill(cmd) })
	err = cmd.Wait()
	stop()
	if ctx.Err() != nil {
		return errors.New("Нет подтверждения OpenCode. Обновите список чатов")
	}
	if err != nil {
		return errors.New("OpenCode не подтвердил изменение чата. Проверьте версию клиента и обновите список")
	}
	return nil
}
