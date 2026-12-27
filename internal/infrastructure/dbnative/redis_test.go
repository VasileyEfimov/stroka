package dbnative

import (
	"bufio"
	"bytes"
	"errors"
	"fmt"
	"io"
	"net"
	"reflect"
	"strings"
	"testing"

	"stroka/internal/domain/connection"
	"stroka/internal/domain/database"
)

func TestRedisScan(t *testing.T) {
	c := fakeServer(t, "redis", func(conn net.Conn) error {
		in := bufio.NewReader(conn)
		for _, step := range []struct {
			args  []any
			reply string
		}{
			{[]any{"AUTH", "test", "abc\r\ndef"}, "+OK\r\n"},
			{[]any{"SELECT", "2"}, "+OK\r\n"},
			{[]any{"SCAN", "0", "COUNT", "100"}, "*2\r\n$1\r\n9\r\n*0\r\n"},
			{[]any{"SCAN", "9", "COUNT", "100"}, "*2\r\n$1\r\n0\r\n*3\r\n$1\r\na\r\n$1\r\na\r\n$3\r\nb c\r\n"},
		} {
			budget := 4096
			got, err := readRESP(in, &budget, 0)
			if err != nil || !reflect.DeepEqual(got, step.args) {
				return errors.New("Получена непредусмотренная команда Redis")
			}
			if _, err := io.WriteString(conn, step.reply); err != nil {
				return err
			}
		}
		return nil
	})
	c.Database = "2"
	c.User, c.Password = "test", "abc\r\ndef"
	var reports []string
	ctx := connection.WithReporter(t.Context(), func(command string) { reports = append(reports, command) })
	result, err := Run(ctx, c, database.Query{Kind: "tables"})
	if !reflect.DeepEqual(reports, []string{"SCAN 0 COUNT 100", "SCAN 9 COUNT 100"}) {
		t.Error("В события попали параметры подключения или неверный курсор SCAN")
	}
	if err != nil || !reflect.DeepEqual(result.Rows, [][]string{{"2", "a"}, {"2", "b c"}}) {
		t.Fatalf("%+v %v", result, err)
	}
}

func TestRedisKey(t *testing.T) {
	var sent bytes.Buffer
	w := redisWire{bufio.NewReader(strings.NewReader("+hash\r\n*2\r\n$1\r\n0\r\n*2\r\n$1\r\na\r\n$1\r\nb\r\n")), &sent}
	result, err := redisKey(t.Context(), w, "key")
	if err != nil || !reflect.DeepEqual(result.Rows, [][]string{{"a", "b"}}) || !strings.Contains(sent.String(), "HSCAN") {
		t.Fatalf("%+v %v", result, err)
	}
}

func TestRESP(t *testing.T) {
	args, err := redisArgs("MGET  'a b' \"С\\x20Д\"  \"\" c\\ d")
	if err != nil || !reflect.DeepEqual(args, []string{"MGET", "a b", "С Д", "", "c d"}) {
		t.Fatalf("%q %v", args, err)
	}
	for _, bad := range []string{"", "GET 'x", "GET \"\\xZZ\"", "GET x\\"} {
		if _, err := redisArgs(bad); err == nil {
			t.Fatalf("Принята неверная команда %q", bad)
		}
	}
	for _, reply := range []string{
		"$999999999\r\n", "*999999999\r\n", "$3\r\na", "-ERR password=secret\r\n",
		"*1\r\n*2\r\n", "~2\r\n", strings.Repeat("*1\r\n", 20),
	} {
		t.Run(fmt.Sprintf("bytes=%d", len(reply)), func(t *testing.T) {
			budget := database.MaxBytes
			_, err := readRESP(bufio.NewReader(strings.NewReader(reply)), &budget, 0)
			if err == nil || strings.Contains(err.Error(), "secret") {
				t.Fatalf("Неверная ошибка %v", err)
			}
		})
	}
}

func TestRedisNestedBinary(t *testing.T) {
	// Поля потока содержат недопустимый UTF-8, пустые и отсутствующие значения.
	fields := []any{"байты", "\x00\xff", "nil", nil, "empty", ""}
	record := []any{"10-0", fields}
	for _, tc := range []struct {
		name  string
		reply []any
		want  string
	}{
		{"XRANGE", []any{record}, "[\"10-0\",[\"байты\",\"0x00ff\",\"nil\",null,\"empty\",\"\"]]"},
		{"XREAD", []any{[]any{"stream", []any{record}}}, "[\"stream\",[[\"10-0\",[\"байты\",\"0x00ff\",\"nil\",null,\"empty\",\"\"]]]]"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got := redisValues(tc.reply)
			if !reflect.DeepEqual(got.Rows, [][]string{{tc.want}}) {
				t.Fatalf("Неверное представление %q", got.Rows)
			}
		})
	}
}

func TestReportRedisKey(t *testing.T) {
	var reports []string
	ctx := connection.WithReporter(t.Context(), func(command string) { reports = append(reports, command) })
	wire := redisWire{bufio.NewReader(strings.NewReader("+string\r\n$6\r\nsecret\r\n")), io.Discard}
	_, err := redisKey(ctx, wire, "key 1")
	if err != nil || !reflect.DeepEqual(reports, []string{"TYPE \"key 1\"", "GET \"key 1\""}) {
		t.Error("Ожидались TYPE и GET без значения ключа")
	}
}
