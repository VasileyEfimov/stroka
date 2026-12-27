package dbnative

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"stroka/internal/domain/database"
)

// TestLoopbackDrivers запускается только по явному запросу на изолированном
// стенде с проброшенными портами. Менять данные или создавать таблицы не
// требуется.
func TestLoopbackDrivers(t *testing.T) {
	if os.Getenv("STROKA_TEST_PG_PORT") == "" && os.Getenv("STROKA_TEST_CH_PORT") == "" {
		t.Skip("нужен тестовый порт PostgreSQL или ClickHouse на 127.0.0.1")
	}
	password := os.Getenv("STROKA_TEST_DB_PASSWORD")
	t.Setenv("STROKA_TEST_DB_PASSWORD", "")
	for _, test := range []struct {
		engine, portEnv, user, db, schema, table, many, slow, active, typed string
		columnTypes                                                         []string
	}{
		{"postgres", "STROKA_TEST_PG_PORT", "postgres", "postgres", "pg_catalog", "pg_type",
			"SELECT generate_series(1, 2000) AS value",
			"SELECT pg_sleep(3) AS stroka_cancel_probe",
			"SELECT pid FROM pg_stat_activity WHERE state = 'active' AND query LIKE 'SELECT pg_sleep(3) AS stroka_cancel_probe%'",
			"SELECT 42::int4 AS n, 'abc'::text AS label, true AS ok, NULL::float8 AS value WHERE false",
			[]string{"int4", "text", "bool", "float8"}},
		{"clickhouse", "STROKA_TEST_CH_PORT", "default", "default", "system", "one",
			"SELECT number FROM numbers(2000)",
			"SELECT sleep(3) AS stroka_cancel_probe",
			"SELECT query_id FROM system.processes WHERE query LIKE 'SELECT sleep(3) AS stroka_cancel_probe%'",
			"SELECT toUInt32(42) AS n, 'abc' AS label, CAST(NULL AS Nullable(String)) AS value WHERE 0",
			[]string{"UInt32", "String", "Nullable(String)"}},
	} {
		if os.Getenv(test.portEnv) == "" {
			continue
		}
		t.Run(test.engine, func(t *testing.T) {
			port, err := strconv.Atoi(os.Getenv(test.portEnv))
			if err != nil || port < 1 || port > 65535 {
				t.Fatal("неверный порт стенда")
			}
			conn := database.Connection{Engine: test.engine, Host: "127.0.0.1", Port: port, User: test.user, Database: test.db, Password: password}
			ctx, cancel := context.WithTimeout(t.Context(), 90*time.Second)
			defer cancel()
			conn.Driver = "go"
			query := func(q database.Query) database.Result {
				t.Helper()
				result, err := Run(ctx, conn, q)
				if err != nil {
					t.Fatal(err)
				}
				return result
			}
			for n := 1; n <= 2; n++ {
				start := time.Now()
				res := query(database.Query{Kind: "query", Text: "SELECT 42 AS value"})
				t.Logf("SELECT 42, запуск %d: %s", n, time.Since(start))
				if len(res.Rows) != 1 || res.Rows[0][0] != "42" {
					t.Fatal("неверная выборка")
				}
			}
			typed := query(database.Query{Kind: "query", Text: test.typed})
			if len(typed.Rows) != 0 || !slices.Equal(typed.ColumnTypes, test.columnTypes) {
				t.Fatalf("типы пустой выборки: %v", typed.ColumnTypes)
			}
			t.Logf("типы пустой выборки: %v", typed.ColumnTypes)
			meta := query(database.Query{Kind: "tables"})
			if len(meta.Columns) != 4 || len(meta.ColumnTypes) != 4 || !slices.Equal(meta.Columns[2:], []string{"size_bytes", "rows_estimate"}) {
				t.Fatal("ожидались имена, размер и оценка числа строк")
			}
			// В пустом стенде нет пользовательских объектов. Проверяем те же
			// вычисления на системных таблицах, меняя только отбор каталога.
			sql, err := database.Statement(test.engine, database.Query{Kind: "tables"})
			if err != nil {
				t.Fatal(err)
			}
			prefix, _, ok := strings.Cut(sql, "\nWHERE ")
			if !ok {
				t.Fatal("не найден отбор системных таблиц")
			}
			where := "database = 'system' AND name = 'one'"
			if test.engine == "postgres" {
				where = "t.table_schema = 'pg_catalog' AND t.table_name IN ('pg_type', 'pg_tables')"
			}
			objects := query(database.Query{Kind: "query", Text: prefix + " WHERE " + where})
			if len(objects.Rows) == 0 || (test.engine == "postgres" && len(objects.Rows) != 2) {
				t.Fatal("не найдены объекты для проверки размеров")
			}
			for _, row := range objects.Rows {
				t.Logf("каталог %s.%s: байт %s, строк %s", row[0], row[1], row[2], row[3])
				for _, field := range row[2:] {
					if _, err := strconv.ParseUint(field, 10, 64); field != "NULL" && err != nil {
						t.Error("ожидалось число или NULL")
					}
				}
				if row[1] == "pg_type" && (row[2] == "NULL" || row[2] == "0") {
					t.Error("не прочитан размер pg_type")
				}
				if row[1] == "pg_tables" && (row[2] != "NULL" || row[3] != "NULL") {
					t.Error("у представления не должно быть размера или оценки строк")
				}
			}
			res := query(database.Query{Kind: "table", Schema: test.schema, Table: test.table})
			t.Logf("%s.%s: %d столбцов, %d строк", test.schema, test.table, len(res.Columns), len(res.Rows))
			if len(res.Rows) == 0 || len(res.Columns) == 0 || len(res.ColumnTypes) != len(res.Columns) {
				t.Fatal("пустая системная таблица")
			}
			many := query(database.Query{Kind: "query", Text: test.many})
			if !many.Truncated || len(many.Rows) != database.MaxRows {
				t.Fatalf("нет ограничения выборки: %d", len(many.Rows))
			}

			// Два запуска с одинаковым SQL различаем по серверным PID или query_id.
			// Простое закрытие HTTP не остановит sleep(3) и не пройдёт проверку.
			type completion struct {
				err  error
				when time.Time
			}
			launch := func() (context.CancelFunc, <-chan completion) {
				slow, stop := context.WithCancel(ctx)
				done := make(chan completion, 1)
				go func() {
					_, err := Run(slow, conn, database.Query{Kind: "query", Text: test.slow})
					done <- completion{err, time.Now()}
				}()
				return stop, done
			}
			waitFor := func(n int) [][]string {
				t.Helper()
				start := time.Now()
				for {
					rows := query(database.Query{Kind: "query", Text: test.active}).Rows
					if len(rows) == n {
						return rows
					}
					if time.Since(start) > 2*time.Second {
						t.Fatalf("активных запросов %d, ожидалось %d", len(rows), n)
					}
					time.Sleep(25 * time.Millisecond)
				}
			}
			stopFirst, firstDone := launch()
			defer stopFirst()
			first := waitFor(1)[0][0]
			stopSecond, secondDone := launch()
			defer stopSecond()
			waitFor(2)
			logMemory(t)
			start := time.Now()
			stopFirst()
			if waitFor(1)[0][0] == first {
				t.Fatal("остановлен соседний запрос вместо выбранного")
			}
			observed := time.Since(start)
			completed := <-firstDone
			if !errors.Is(completed.err, context.Canceled) {
				t.Fatalf("отмена: %v", completed.err)
			}
			t.Logf("возврат после отмены: %s, запрос исчез из списка активных через %s, соседний продолжает работу", completed.when.Sub(start), observed)
			stopSecond()
			waitFor(0)
			if completed := <-secondDone; !errors.Is(completed.err, context.Canceled) {
				t.Fatalf("отмена второго запроса: %v", completed.err)
			}
		})
	}
}

// В Linux фиксируем RSS процесса тестов и его дочерних процессов в одной
// точке долгого запроса. Для других систем измерение пропускается.
func logMemory(t *testing.T) {
	pids := []string{"self"}
	files, _ := filepath.Glob("/proc/self/task/*/children")
	for _, file := range files {
		data, _ := os.ReadFile(file)
		pids = append(pids, strings.Fields(string(data))...)
	}
	for _, pid := range pids {
		status, _ := os.ReadFile(filepath.Join("/proc", pid, "status"))
		for _, line := range strings.Split(string(status), "\n") {
			if strings.HasPrefix(line, "VmRSS:") {
				t.Logf("процесс %s, %s", pid, line)
			}
		}
	}
}
