package dbnative

import (
	"bufio"
	"bytes"
	"errors"
	"fmt"
	"io"
	"strconv"
	"strings"

	"stroka/internal/domain/database"
)

var (
	errRedisProtocol = errors.New("Некорректный ответ Redis. Ожидается протокол RESP2")
	errRedisLimit    = errors.New("Ответ Redis превышает лимит")
	errRedisCommand  = errors.New("Проверьте команду Redis и парные кавычки")
)

// Один вызов отправляет ровно одну команду RESP2. Длина в байтах позволяет
// безопасно передавать пробелы, кавычки и переводы строк в аргументах.
type redisWire struct {
	r *bufio.Reader
	w io.Writer
}

func (wire redisWire) do(args ...string) (any, error) {
	var msg bytes.Buffer
	fmt.Fprintf(&msg, "*%d\r\n", len(args))
	for _, arg := range args {
		fmt.Fprintf(&msg, "$%d\r\n", len(arg))
		msg.WriteString(arg)
		msg.WriteString("\r\n")
	}
	if _, err := msg.WriteTo(wire.w); err != nil {
		return nil, connectionError(err)
	}
	budget := database.MaxBytes
	return readRESP(wire.r, &budget, 0)
}

func readRESP(r *bufio.Reader, budget *int, depth int) (any, error) {
	if depth > 16 || *budget <= 0 {
		return nil, errRedisLimit
	}
	line, err := r.ReadSlice('\n')
	if err != nil || len(line) < 3 || line[len(line)-2] != '\r' {
		return nil, errRedisProtocol
	}
	*budget -= len(line)
	if *budget < 0 {
		return nil, errRedisLimit
	}
	kind, val := line[0], string(line[1:len(line)-2])
	switch kind {
	case '+', ':':
		return val, nil
	case '-':
		code, _, _ := strings.Cut(val, " ")
		switch code {
		case "NOAUTH", "WRONGPASS":
			return nil, errors.New("Redis отклонил учётные данные")
		case "WRONGTYPE":
			return nil, errors.New("Тип значения Redis не подходит для команды")
		case "NOPERM":
			return nil, errors.New("Недостаточно прав для команды Redis")
		default:
			return nil, errors.New("Redis отклонил команду. Проверьте аргументы и права доступа")
		}
	case '$', '*':
		n, err := strconv.Atoi(val)
		if err != nil || n < -1 {
			return nil, errRedisProtocol
		}
		if n == -1 {
			return nil, nil
		}
		if n > *budget {
			return nil, errRedisLimit
		}
		if kind == '$' {
			*budget -= n
			data := make([]byte, n+2)
			if _, err := io.ReadFull(r, data); err != nil || data[n] != '\r' || data[n+1] != '\n' {
				return nil, errRedisProtocol
			}
			return string(data[:n]), nil
		}
		// Учитываем и стоимость слотов массива. Не выделяем память под
		// непроверенное число полей из заголовка.
		if n > *budget/16 {
			return nil, errRedisLimit
		}
		*budget -= n * 16
		list := make([]any, n)
		for i := range list {
			list[i], err = readRESP(r, budget, depth+1)
			if err != nil {
				return nil, err
			}
		}
		return list, nil
	default:
		return nil, errRedisProtocol
	}
}

// Команда в консоли допускает аргументы в одинарных и двойных кавычках.
func redisArgs(s string) ([]string, error) {
	var args []string
	var word strings.Builder
	var quote byte
	started := false
	for i := 0; i < len(s); i++ {
		b := s[i]
		switch {
		case b == '\\':
			i++
			if i >= len(s) {
				return nil, errRedisCommand
			}
			b = s[i]
			if quote == '"' {
				switch b {
				case 'n':
					b = '\n'
				case 'r':
					b = '\r'
				case 't':
					b = '\t'
				case 'x':
					if i+2 >= len(s) {
						return nil, errRedisCommand
					}
					n, err := strconv.ParseUint(s[i+1:i+3], 16, 8)
					if err != nil {
						return nil, errRedisCommand
					}
					b = byte(n)
					i += 2
				}
			}
			word.WriteByte(b)
		case quote != 0:
			if b == quote {
				quote = 0
			} else {
				word.WriteByte(b)
			}
		case b == '\'' || b == '"':
			quote = b
		case b == ' ' || b == '\t' || b == '\n' || b == '\r':
			if started {
				args = append(args, word.String())
				word.Reset()
				started = false
			}
			continue
		default:
			word.WriteByte(b)
		}
		started = true
	}
	if started {
		args = append(args, word.String())
	}
	if quote != 0 || len(args) == 0 || args[0] == "" {
		return nil, errRedisCommand
	}
	return args, nil
}
