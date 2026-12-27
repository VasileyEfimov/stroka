package acp

import (
	"bufio"
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"strconv"
)

const (
	maxEventBytes        = 8 << 20
	maxCodexHistoryBytes = 64 << 20
)

var (
	errClientClosed = errors.New("Клиент завершился. Проверьте его установку и авторизацию в терминале")
	errClientRead   = errors.New("Не удалось прочитать ответ CLI. Проверьте подключение к клиенту.")
	errLargeEvent   = errors.New("Не удалось прочитать ответ CLI. Максимальный размер события 8 МиБ")
	errLargeHistory = errors.New("Ответ Codex слишком велик. Не удалось загрузить эту часть истории.")
)

// Каждый ответ JSON-RPC занимает строку. Маленькие сообщения разбираем
// прямо из буфера чтения. Временная память длинной строки освобождается
// после разбора, не оставаясь у живого процесса на всё время сеанса.
func (c *client) receive() (message, error) {
	var line bytes.Buffer
	for {
		part, err := c.output.ReadSlice('\n')
		switch err {
		case nil:
			part = part[:len(part)-1]
		case bufio.ErrBufferFull:
		case io.EOF:
			if line.Len()+len(part) == 0 {
				return message{}, errClientClosed
			}
		default:
			return message{}, errClientRead
		}
		size := line.Len() + len(part)
		if size > maxEventBytes {
			if c.historyRequest.Load() == 0 {
				return message{}, errLargeEvent
			}
			if size > maxCodexHistoryBytes {
				return message{}, errLargeHistory
			}
		}
		if err == bufio.ErrBufferFull {
			line.Write(part)
			continue
		}
		if line.Len() != 0 {
			line.Write(part)
			part = line.Bytes()
		}
		var msg message
		if json.Unmarshal(part, &msg) != nil {
			return message{}, errProtocol
		}
		// Внутри чтения истории могут прийти уведомления и запросы прав.
		// Увеличенный предел относится только к ожидаемому результату.
		if size > maxEventBytes && (msg.Method != "" || len(msg.Result) == 0 ||
			string(msg.ID) != strconv.FormatInt(c.historyRequest.Load(), 10)) {
			return message{}, errLargeEvent
		}
		return msg, nil
	}
}
