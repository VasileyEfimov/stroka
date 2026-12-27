package acp

import (
	"context"
	"encoding/json"
	"errors"
	"strconv"
	"time"
)

// Ответы на уточнения читает тот же цикл, что и поток текущего хода.
// Второй читатель stdout мог бы забрать фрагмент ответа или запрос разрешения.
type activeTurn struct {
	ctx        context.Context
	thread, id string
	replies    map[string]chan error
}

func (c *client) send(msg object) error {
	c.writeMu.Lock()
	defer c.writeMu.Unlock()
	return c.input.Encode(msg)
}

func (x *exchange) beginTurn(ctx context.Context, id string) {
	x.turnMu.Lock()
	defer x.turnMu.Unlock()
	x.active = &activeTurn{ctx: ctx, thread: x.session, id: id, replies: make(map[string]chan error)}
}

var errUnknown = errors.New("Нет подтверждения приёма уточнения. Проверьте чат перед повторной отправкой")

func (c *client) finishTurn() {
	c.turnMu.Lock()
	defer c.turnMu.Unlock()
	for _, reply := range c.active.replies {
		reply <- errUnknown
	}
	c.active = nil
}

func (c *client) Steer(ctx context.Context, text string) (bool, error) {
	c.turnMu.Lock()
	turn := c.active
	if turn == nil || turn.ctx != ctx || ctx.Err() != nil {
		c.turnMu.Unlock()
		return false, nil
	}
	c.steerSeq++
	id := "steer-" + strconv.Itoa(c.steerSeq)
	reply := make(chan error, 1)
	turn.replies[id] = reply
	c.turnMu.Unlock()
	params := object{"threadId": turn.thread, "expectedTurnId": turn.id, "input": []object{{"type": "text", "text": text}}}
	if err := c.send(object{"jsonrpc": "2.0", "id": id, "method": "turn/steer", "params": params}); err != nil {
		return false, errUnknown
	}
	select {
	case err := <-reply:
		return err == nil, err
	case <-ctx.Done():
		// Подтверждение и завершение основного хода могут прийти подряд.
		select {
		case err := <-reply:
			return err == nil, err
		default:
			return false, errUnknown
		}
	case <-time.After(30 * time.Second):
		return false, errUnknown
	}
}

func (c *client) acceptSteer(msg message) bool {
	if msg.Method != "" || len(msg.ID) == 0 || msg.ID[0] != '"' {
		return false
	}
	var id string
	if json.Unmarshal(msg.ID, &id) != nil {
		return false
	}
	c.turnMu.Lock()
	defer c.turnMu.Unlock()
	if c.active == nil {
		return false
	}
	reply := c.active.replies[id]
	if reply == nil {
		return false
	}
	delete(c.active.replies, id)
	var result struct{ TurnID string }
	if msg.Error != nil {
		reply <- errors.New("Codex отклонил уточнение. Сообщение сохранено")
	} else if json.Unmarshal(msg.Result, &result) != nil || result.TurnID != c.active.id {
		reply <- errUnknown
	} else {
		reply <- nil
	}
	return true
}
