package dbnative

import (
	"context"
	"errors"
	"os"
	"strconv"
	"strings"
	"testing"
	"time"

	"stroka/internal/domain/database"
)

// Тесты запускаются только для выделенных пустых стендов с проброшенными
// на 127.0.0.1 портами. Используют команды чтения без подготовки данных.
func TestLoopbackRedis(t *testing.T) {
	c := loopbackConnection(t, "redis", "STROKA_TEST_REDIS_PORT")
	c.Database = "1"
	ctx, cancel := context.WithTimeout(t.Context(), 15*time.Second)
	defer cancel()
	for i := 1; i <= 2; i++ {
		start := time.Now()
		reply, err := Run(ctx, c, database.Query{Kind: "query", Text: "PING"})
		if err != nil || len(reply.Rows) != 1 || reply.Rows[0][0] != "PONG" {
			t.Fatalf("PING: %v, %v", reply, err)
		}
		t.Logf("PING, запуск %d: %s", i, time.Since(start))
	}
	scan, err := Run(ctx, c, database.Query{Kind: "tables"})
	if err != nil || len(scan.Columns) != 2 || len(scan.Rows) != 0 {
		t.Fatalf("ожидался пустой SCAN: %v", err)
	}
	key, err := Run(ctx, c, database.Query{Kind: "table", Table: "stroka_missing"})
	if err != nil || key.Message == "" {
		t.Fatalf("ожидалось сообщение об отсутствии ключа: %v", err)
	}

	// XREAD без группы потребителей блокирует только чтение в этом
	// соединении. Второе соединение проверяет, что команда уже на сервере.
	slow, stop := context.WithCancel(ctx)
	defer stop()
	done := make(chan error, 1)
	go func() {
		_, err := Run(slow, c, database.Query{Kind: "query", Text: "XREAD BLOCK 5000 STREAMS stroka_missing 0"})
		done <- err
	}()
	for {
		result, err := Run(ctx, c, database.Query{Kind: "query", Text: "CLIENT LIST"})
		if err != nil || len(result.Rows) != 1 {
			t.Fatalf("проверка XREAD: %v", err)
		}
		if strings.Contains(result.Rows[0][0], "cmd=xread") {
			break
		}
		select {
		case err := <-done:
			t.Fatalf("XREAD завершился до отмены: %v", err)
		case <-time.After(10 * time.Millisecond):
		}
	}
	start := time.Now()
	stop()
	if err := <-done; !errors.Is(err, context.Canceled) {
		t.Fatalf("отмена XREAD: %v", err)
	}
	t.Logf("возврат после отмены XREAD: %s", time.Since(start))
}

func TestLoopbackScylla(t *testing.T) {
	c := loopbackConnection(t, "scylla", "STROKA_TEST_SCYLLA_PORT")
	c.Database = "system"
	ctx, cancel := context.WithTimeout(t.Context(), 45*time.Second)
	defer cancel()
	for i := 1; i <= 2; i++ {
		start := time.Now()
		reply, err := Run(ctx, c, database.Query{Kind: "query", Text: "SELECT release_version FROM system.local"})
		if err != nil || len(reply.Rows) != 1 || reply.Rows[0][0] == "" {
			t.Fatalf("версия CQL: %v, %v", reply, err)
		}
		t.Logf("версия %s, запрос %d: %s", reply.Rows[0][0], i, time.Since(start))
	}
	tables, err := Run(ctx, c, database.Query{Kind: "tables"})
	if err != nil || len(tables.Columns) != 2 || len(tables.Rows) == 0 {
		t.Fatalf("список таблиц: %v", err)
	}
	local, err := Run(ctx, c, database.Query{Kind: "table", Schema: "system", Table: "local"})
	if err != nil || len(local.Columns) < 2 || len(local.Rows) == 0 {
		t.Fatalf("просмотр system.local: %v", err)
	}
	t.Logf("найдено таблиц: %d, столбцов system.local: %d", len(tables.Rows), len(local.Columns))
}

func loopbackConnection(t *testing.T, engine, env string) database.Connection {
	t.Helper()
	raw := os.Getenv(env)
	if raw == "" {
		t.Skipf("порт стенда не задан в %s", env)
	}
	port, err := strconv.Atoi(raw)
	if err != nil || port < 1 || port > 65535 {
		t.Fatal("неверный порт стенда")
	}
	return database.Connection{Engine: engine, Driver: "go", Host: "127.0.0.1", Port: port}
}
