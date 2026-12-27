package dbnative

import (
	"bufio"
	"context"
	"crypto/tls"
	"encoding/json"
	"errors"
	"net"
	"strconv"
	"strings"
	"unicode/utf8"

	"stroka/internal/domain/connection"
	"stroka/internal/domain/database"
)

func redis(ctx context.Context, c database.Connection, q database.Query) (database.Result, error) {
	var result database.Result
	index := 0
	var err error
	if c.Database != "" {
		index, err = strconv.Atoi(c.Database)
		if err != nil || index < 0 {
			return result, errors.New("Для Redis нужен неотрицательный номер базы")
		}
	}
	var args []string
	switch q.Kind {
	case "query":
		args, err = redisArgs(q.Text)
		if err != nil {
			return result, err
		}
	case "tables", "table":
	default:
		return result, errors.New("Неизвестная операция Redis")
	}
	dialer := &net.Dialer{Timeout: connectTimeout}
	var conn net.Conn
	if c.TLS {
		conn, err = (&tls.Dialer{NetDialer: dialer, Config: tlsConfig(c)}).DialContext(ctx, "tcp", address(c))
	} else {
		conn, err = dialer.DialContext(ctx, "tcp", address(c))
	}
	if err != nil {
		return result, connectionError(err)
	}
	defer conn.Close()
	stop := context.AfterFunc(ctx, func() { conn.Close() })
	defer stop()
	wire := redisWire{bufio.NewReaderSize(conn, 64<<10), conn}
	if c.User != "" || c.Password != "" {
		auth := []string{"AUTH"}
		if c.User != "" {
			auth = append(auth, c.User)
		}
		if _, err = wire.do(append(auth, c.Password)...); err != nil {
			return result, err
		}
	}
	if index != 0 {
		if _, err = wire.do("SELECT", strconv.Itoa(index)); err != nil {
			return result, err
		}
	}

	switch q.Kind {
	case "tables":
		result, err = redisScan(ctx, wire, "SCAN", strconv.Itoa(index))
	case "table":
		result, err = redisKey(ctx, wire, q.Table)
	case "query":
		var data any
		data, err = wire.do(args...)
		if err == nil {
			result = redisValues(data)
		}
	}
	if errors.Is(err, errRedisLimit) {
		result.Truncated = true
		err = nil
	}
	return result, err
}

// Через preview проходят только команды просмотра, созданные самим
// клиентом. AUTH, параметры сеанса и команды консоли идут напрямую в do.
func (wire redisWire) preview(ctx context.Context, args ...string) (any, error) {
	var text strings.Builder
	for i, arg := range args {
		if i != 0 {
			text.WriteByte(' ')
		}
		if arg == "" || strings.ContainsAny(arg, " \t\r\n\\\"'\x00") {
			arg = strconv.Quote(arg)
		}
		text.WriteString(arg)
	}
	connection.Report(ctx, text.String())
	return wire.do(args...)
}

func redisKey(ctx context.Context, wire redisWire, key string) (database.Result, error) {
	kind, err := wire.preview(ctx, "TYPE", key)
	if err != nil {
		return database.Result{}, err
	}
	last := strconv.Itoa(database.MaxRows)
	var data any
	switch kind {
	case "none":
		return database.Result{Message: "Ключ не найден"}, nil
	case "string":
		data, err = wire.preview(ctx, "GET", key)
	case "list":
		data, err = wire.preview(ctx, "LRANGE", key, "0", last)
	case "stream":
		data, err = wire.preview(ctx, "XRANGE", key, "-", "+", "COUNT", strconv.Itoa(database.MaxRows+1))
	case "hash":
		return redisScan(ctx, wire, "HSCAN", key)
	case "set":
		return redisScan(ctx, wire, "SSCAN", key)
	case "zset":
		return redisScan(ctx, wire, "ZSCAN", key)
	default:
		return database.Result{}, errors.New("Предпросмотр этого типа ключа Redis не поддерживается")
	}
	if err != nil {
		return database.Result{}, err
	}
	return redisValues(data), nil
}

func redisValues(data any) database.Result {
	out := newOutput([]string{"Значение"})
	list, ok := data.([]any)
	if !ok {
		list = []any{data}
	}
	for _, v := range list {
		if !out.add(redisText(v)) {
			break
		}
	}
	return out.Result
}

func redisText(v any) string {
	switch value := redisDisplay(v).(type) {
	case nil:
		return "NULL"
	case string:
		return value
	default:
		data, _ := json.Marshal(value)
		return string(data)
	}
}

// В XRANGE и XREAD значения полей лежат во вложенных массивах.
// Преобразуем двоичные строки до JSON, иначе Marshal заменит байты
// вне UTF-8 на U+FFFD. Вложенные null должны остаться значениями JSON.
func redisDisplay(v any) any {
	switch value := v.(type) {
	case string:
		return textValue([]byte(value))
	case []any:
		list := make([]any, len(value))
		for i, item := range value {
			list[i] = redisDisplay(item)
		}
		return list
	default:
		return v
	}
}

// SCAN может вернуть пустую страницу при ненулевом курсоре и повторить
// ключ. Ограничиваем число страниц на случай непрерывных изменений базы.
func redisScan(ctx context.Context, wire redisWire, cmd, key string) (database.Result, error) {
	headings := map[string][]string{
		"SCAN": {"База", "Ключ"}, "HSCAN": {"Поле", "Значение"},
		"SSCAN": {"Элемент"}, "ZSCAN": {"Элемент", "Оценка"},
	}
	out := newOutput(headings[cmd])
	cursor := "0"
	seen := make(map[string]bool)
	for page := 0; page < 50; page++ {
		args := []string{cmd}
		if cmd != "SCAN" {
			args = append(args, key)
		}
		data, err := wire.preview(ctx, append(args, cursor, "COUNT", "100")...)
		if err != nil {
			return out.Result, err
		}
		pair, ok := data.([]any)
		if !ok || len(pair) != 2 {
			return database.Result{}, errRedisProtocol
		}
		cursor, ok = pair[0].(string)
		if !ok {
			return database.Result{}, errRedisProtocol
		}
		if _, err = strconv.ParseUint(cursor, 10, 64); err != nil {
			return database.Result{}, errRedisProtocol
		}
		values, ok := pair[1].([]any)
		if !ok {
			return database.Result{}, errRedisProtocol
		}
		for i := 0; i < len(values); i++ {
			field, ok := values[i].(string)
			if !ok {
				return database.Result{}, errRedisProtocol
			}
			var row []string
			switch cmd {
			case "SCAN":
				// Нельзя открыть другой ключ из-за замены не-UTF-8 байтов
				// при передаче имени через JSON.
				if !utf8.ValidString(field) {
					out.Message = "Ключи с именами вне UTF-8 пропущены"
					continue
				}
				row = []string{key, field}
			case "SSCAN":
				row = []string{redisText(field)}
			default:
				i++
				if i >= len(values) {
					return database.Result{}, errRedisProtocol
				}
				row = []string{redisText(field), redisText(values[i])}
			}
			if seen[field] {
				continue
			}
			seen[field] = true
			if !out.add(row...) {
				return out.Result, nil
			}
		}
		if cursor == "0" {
			return out.Result, nil
		}
	}
	out.Truncated = true
	return out.Result, nil
}
