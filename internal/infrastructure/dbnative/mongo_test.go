package dbnative

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"strings"
	"testing"
	"time"

	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"

	"stroka/internal/domain/connection"
	"stroka/internal/domain/database"
)

func TestMongoConfig(t *testing.T) {
	c := database.Connection{Engine: "mongo", Host: "db.example", Port: 27017, Database: "test", TLS: true, User: "user", Password: "a/?&@override", AuthSource: "accounts"}
	opts := mongoOptions(c)
	if opts.Auth.AuthSource != "accounts" || opts.Auth.Password != c.Password ||
		opts.TLSConfig.ServerName != c.Host || opts.TLSConfig.InsecureSkipVerify ||
		len(opts.Hosts) != 1 || opts.Hosts[0] != "db.example:27017" || !*opts.Direct {
		t.Fatal("Параметры авторизации или TLS искажены")
	}
	c.AuthSource = ""
	if mongoOptions(c).Auth.AuthSource != "admin" {
		t.Fatal("Неверная база авторизации по умолчанию")
	}
	if strings.Contains(mongoError(mongo.CommandError{Code: 18, Message: c.Password}).Error(), c.Password) {
		t.Fatal("В сообщении об ошибке присутствует пароль")
	}
}

func TestMongoCommand(t *testing.T) {
	for _, bad := range []string{"", "[]", "{}", "{\"ping\":1}{\"ping\":1}", "{\"ping\":1,\"$db\":\"other\"}", "{\"ping\":{\"$oid\":\"invalid\"}}"} {
		if _, err := mongoCommand(bad); err == nil {
			t.Errorf("Принята неверная команда %q", bad)
		}
	}
	cmd, err := mongoCommand("{\"find\":\"items\",\"filter\":{\"_id\":{\"$oid\":\"0123456789abcdef01234567\"}}}")
	if err != nil || len(cmd) < 2 || cmd[0].Key != "find" || cmd[1].Key != "filter" {
		t.Fatalf("Порядок полей %+v, %v", cmd, err)
	}
	doc, err := bson.Marshal(cmd)
	if err != nil {
		t.Fatal(err)
	}
	if _, ok := bson.Raw(doc).Lookup("filter", "_id").ObjectIDOK(); !ok {
		t.Fatal("Не распознан ObjectId")
	}
}

func TestMongoCursor(t *testing.T) {
	docs := make([]any, database.MaxRows+1)
	for i := range docs {
		docs[i] = bson.D{{Key: "_id", Value: bson.NewObjectID()}, {Key: "tags", Value: bson.A{"α", i}}}
	}
	cursor, err := mongo.NewCursorFromDocuments(docs, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	result, err := mongoDocuments(t.Context(), cursor)
	if err != nil || !result.Truncated || len(result.Rows) != database.MaxRows || !strings.Contains(result.Rows[0][0], "$oid") {
		t.Fatalf("Длина %d, усечение %v, ошибка %v", len(result.Rows), result.Truncated, err)
	}
	huge, err := bson.Marshal(bson.D{{Key: "data", Value: strings.Repeat("x", database.MaxBytes)}})
	if err != nil {
		t.Fatal(err)
	}
	out := newOutput([]string{"doc"})
	if err := mongoDocument(out, huge); err != nil || !out.Truncated || len(out.Rows) != 0 {
		t.Fatal("Не ограничен размер документа")
	}
}

func TestMongoCancel(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
	defer cancel()
	c := fakeServer(t, "mongo", func(conn net.Conn) error {
		if _, err := conn.Read(make([]byte, 16)); err != nil {
			return err
		}
		cancel()
		_, err := io.Copy(io.Discard, conn)
		return err
	})
	ctx = connection.WithReporter(ctx, func(string) {
		t.Error("Содержимое ручной команды MongoDB попало в событие")
	})
	start := time.Now()
	if _, err := Run(ctx, c, database.Query{Kind: "query", Text: "{\"ping\":1}"}); !errors.Is(err, context.Canceled) || time.Since(start) > 2*time.Second {
		t.Errorf("Ошибка отмены %v", err)
	}
}

// TestLoopbackMongo использует только системные коллекции временного стенда.
// В тесте нет создания пользователя, вставок и изменения схемы.
func TestLoopbackMongo(t *testing.T) {
	c := loopbackConnection(t, "mongo", "STROKA_TEST_MONGO_PORT")
	ctx, cancel := context.WithTimeout(t.Context(), 45*time.Second)
	defer cancel()
	run := func(query database.Query) database.Result {
		t.Helper()
		start := time.Now()
		result, err := Run(ctx, c, query)
		if err != nil {
			t.Fatalf("%v: %v", query, err)
		}
		t.Logf("%s %s, строк %d за %s", query.Kind, query.Text, len(result.Rows), time.Since(start))
		return result
	}
	for range 2 {
		res := run(database.Query{Kind: "query", Text: "{\"ping\":1}"})
		if len(res.Rows) != 1 || !strings.Contains(res.Rows[0][0], "\"ok\"") {
			t.Fatal("Нет ответа ping")
		}
	}
	all := run(database.Query{Kind: "tables"})
	if len(all.Rows) == 0 {
		t.Fatal("Список доступных коллекций пуст")
	}
	c.Database = "local"
	tables := run(database.Query{Kind: "tables"})
	found := false
	for _, row := range tables.Rows {
		if row[0] != "local" {
			t.Error("Список не ограничен выбранной базой")
		}
		if row[1] == "startup_log" {
			found = true
		}
	}
	if !found {
		t.Fatal("Отсутствует local.startup_log")
	}
	for _, q := range []database.Query{
		{Kind: "table", Schema: "local", Table: "startup_log"},
		{Kind: "query", Text: "{\"find\":\"startup_log\",\"filter\":{},\"limit\":1}"},
		{Kind: "query", Text: "{\"aggregate\":\"startup_log\",\"pipeline\":[{\"$limit\":1}],\"cursor\":{}}"},
	} {
		res := run(q)
		if len(res.Rows) == 0 || !json.Valid([]byte(res.Rows[0][0])) || !strings.Contains(res.Rows[0][0], "\"_id\"") {
			t.Errorf("Нет документов %v", q)
		}
	}
}

func TestReportMongo(t *testing.T) {
	for _, tc := range []struct {
		db   string
		q    database.Query
		want string
	}{
		{"", database.Query{Kind: "tables"}, "db.adminCommand({listDatabases: 1, nameOnly: true, authorizedDatabases: true})"},
		{"items", database.Query{Kind: "tables"}, "db.getSiblingDB(\"items\").runCommand({listCollections: 1, nameOnly: true, authorizedCollections: true, cursor: {batchSize: 64}})"},
		{"items", database.Query{Kind: "table", Schema: "items", Table: "orders"}, "db.getSiblingDB(\"items\").getCollection(\"orders\").find({}).limit(501).batchSize(64)"},
	} {
		t.Run(tc.q.Kind+"/"+tc.db, func(t *testing.T) {
			ln, err := net.Listen("tcp4", "127.0.0.1:0")
			if err != nil {
				t.Fatal(err)
			}
			defer ln.Close()
			c := database.Connection{Host: "127.0.0.1", Port: ln.Addr().(*net.TCPAddr).Port, Engine: "mongo", Database: tc.db, AuthSource: "accounts", User: "tester", Password: "secret"}
			ctx, cancel := context.WithTimeout(t.Context(), time.Second)
			defer cancel()
			count := 0
			ctx = connection.WithReporter(ctx, func(command string) {
				count++
				if command != tc.want {
					t.Error("Команда просмотра MongoDB не соответствует операции")
				}
				cancel()
			})
			if _, err := Run(ctx, c, tc.q); !errors.Is(err, context.Canceled) || count != 1 {
				t.Errorf("Не получено событие до ответа MongoDB, %v", err)
			}
		})
	}
}
