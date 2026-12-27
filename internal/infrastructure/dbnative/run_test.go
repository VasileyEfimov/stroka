package dbnative

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgproto3"

	"stroka/internal/domain/connection"
	"stroka/internal/domain/database"
)

// Заглушка на loopback принимает только одно соединение от тестируемого
// адаптера. Ни один тест не требует настоящей базы или реквизитов доступа.
func fakeServer(t *testing.T, engine string, serve func(net.Conn) error) database.Connection {
	t.Helper()
	ln, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	done := make(chan error, 1)
	go func() {
		conn, err := ln.Accept()
		if err == nil {
			defer conn.Close()
			conn.SetDeadline(time.Now().Add(5 * time.Second))
			err = serve(conn)
		}
		done <- err
	}()
	t.Cleanup(func() {
		ln.Close()
		if err := <-done; err != nil {
			t.Error(err)
		}
	})
	return database.Connection{Engine: engine, Driver: "go", Host: "127.0.0.1", Port: ln.Addr().(*net.TCPAddr).Port}
}

func TestLimits(t *testing.T) {
	out := newOutput([]string{"ключ"})
	for range database.MaxRows {
		if !out.add("x") {
			t.Fatal("Раннее усечение")
		}
	}
	if out.Truncated || out.add("ещё") || !out.Truncated || len(out.Rows) != database.MaxRows {
		t.Fatalf("Неверная граница %d", len(out.Rows))
	}
	out = newOutput([]string{"x"})
	if out.add(strings.Repeat("ж", database.MaxBytes/2)) || !out.Truncated || len(out.Rows) > 0 {
		t.Fatal("Превышен лимит байтов")
	}
}

func TestPostgres(t *testing.T) {
	const query = "SELECT 1, NULL"
	c := fakeServer(t, "postgres", func(conn net.Conn) error {
		pg := pgproto3.NewBackend(conn, conn)
		if _, err := pg.ReceiveStartupMessage(); err != nil {
			return err
		}
		pg.Send(&pgproto3.AuthenticationOk{})
		pg.Send(&pgproto3.ReadyForQuery{TxStatus: 'I'})
		if err := pg.Flush(); err != nil {
			return err
		}
		for {
			msg, err := pg.Receive()
			if err != nil {
				return err
			}
			switch m := msg.(type) {
			case *pgproto3.Parse:
				if m.Query != query+" LIMIT 501" {
					return errors.New("Неверный запрос")
				}
				pg.Send(&pgproto3.ParseComplete{})
			case *pgproto3.Bind:
				pg.Send(&pgproto3.BindComplete{})
			case *pgproto3.Describe:
				pg.Send(&pgproto3.RowDescription{Fields: []pgproto3.FieldDescription{{Name: []byte("n")}, {Name: []byte("other")}}})
			case *pgproto3.Execute:
				pg.Send(&pgproto3.DataRow{Values: [][]byte{[]byte("1"), nil}})
				pg.Send(&pgproto3.CommandComplete{CommandTag: []byte("SELECT 1")})
			case *pgproto3.Sync:
				pg.Send(&pgproto3.ReadyForQuery{TxStatus: 'I'})
				return pg.Flush()
			default:
				return fmt.Errorf("Неожиданный пакет %T", m)
			}
		}
	})
	result, err := Run(t.Context(), c, database.Query{Kind: "query", Text: query})
	if err != nil || !reflect.DeepEqual(result.Rows, [][]string{{"1", "NULL"}}) || !reflect.DeepEqual(result.Columns, []string{"n", "other"}) {
		t.Fatalf("%+v %v", result, err)
	}
}

func TestDriverConfigs(t *testing.T) {
	c := database.Connection{Host: "db.example", TLS: true, Port: 1234, Database: "db", User: "тест", Password: "' sslmode=disable host='other"}
	pg, err := postgresConfig(c)
	if err != nil || pg.Host != c.Host || pg.Password != c.Password || pg.TLSConfig.ServerName != c.Host || pg.TLSConfig.InsecureSkipVerify || len(pg.Fallbacks) > 0 {
		t.Fatal("Неверная конфигурация PostgreSQL")
	}
	sc := scyllaConfig(t.Context(), c)
	if !sc.DisableInitialHostLookup || sc.Port != c.Port || sc.Keyspace != c.Database || sc.SslOpts.ServerName != c.Host || sc.SslOpts.InsecureSkipVerify {
		t.Fatal("Неверная конфигурация ScyllaDB")
	}
	var n *int
	if scyllaValue(&n) != "NULL" {
		t.Fatal("Потерян NULL")
	}
	n = new(int)
	if scyllaValue(&n) != "0" {
		t.Fatal("Ноль не должен отображаться как NULL")
	}
}

func TestCancelDuringHandshake(t *testing.T) {
	for _, engine := range []string{"redis", "postgres", "scylla", "clickhouse"} {
		t.Run(engine, func(t *testing.T) {
			ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
			defer cancel()
			c := fakeServer(t, engine, func(conn net.Conn) error {
				if _, err := io.ReadFull(conn, make([]byte, 1)); err != nil {
					return err
				}
				cancel()
				_, err := io.Copy(io.Discard, conn)
				if err != nil && !errors.Is(err, net.ErrClosed) {
					return err
				}
				return nil
			})
			ctx = connection.WithReporter(ctx, func(string) {
				t.Error("Содержимое ручного запроса попало в событие")
			})
			q := database.Query{Kind: "query", Text: "SELECT 1"}
			if engine == "redis" {
				q.Text = "PING"
			}
			start := time.Now()
			if _, err := Run(ctx, c, q); !errors.Is(err, context.Canceled) || time.Since(start) > 2*time.Second {
				t.Fatalf("Отмена %s заняла %v, %v", engine, time.Since(start), err)
			}
		})
	}
}

func TestReportStatement(t *testing.T) {
	for _, engine := range []string{"postgres", "clickhouse", "scylla"} {
		for _, q := range []database.Query{{Kind: "tables"}, {Kind: "table", Schema: "test", Table: "a\"b"}} {
			t.Run(engine+"/"+q.Kind, func(t *testing.T) {
				ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
				defer cancel()
				c := fakeServer(t, engine, func(conn net.Conn) error {
					if _, err := io.ReadFull(conn, make([]byte, 1)); err != nil {
						return err
					}
					cancel()
					return nil
				})
				c.User, c.Password = "test-user", "test-secret"
				var reports []string
				ctx = connection.WithReporter(ctx, func(command string) { reports = append(reports, command) })
				_, err := Run(ctx, c, q)
				if !errors.Is(err, context.Canceled) {
					t.Fatalf("Отмена %v", err)
				}
				stmt, err := database.Statement(engine, q)
				if err != nil || !reflect.DeepEqual(reports, []string{stmt}) {
					t.Error("Ожидался только сгенерированный запрос до получения ответа")
				}
			})
		}
	}
}
