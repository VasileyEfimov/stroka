package dbnative

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"

	"stroka/internal/domain/connection"
	"stroka/internal/domain/database"
)

// Логи драйвера могут содержать текст команд и ответы сервера, в том числе
// при включении подробного вывода через переменные окружения MongoDB.
type mongoLog struct{}

func (mongoLog) Info(int, string, ...any)    {}
func (mongoLog) Error(error, string, ...any) {}

func mongoOptions(c database.Connection) *options.ClientOptions {
	// Пользователь задаёт конкретный сервер. Не подставляем реквизиты
	// в URI и не переходим на другие адреса из ответа replica set.
	opts := options.Client().
		SetAppName("Stroka").
		SetHosts([]string{address(c)}).
		SetDirect(true).
		SetMaxPoolSize(1).
		SetConnectTimeout(connectTimeout).
		SetServerSelectionTimeout(connectTimeout).
		SetRetryReads(false).
		SetRetryWrites(false).
		SetLoggerOptions(options.Logger().SetSink(mongoLog{}))
	if c.TLS {
		opts.SetTLSConfig(tlsConfig(c))
	}
	if c.User != "" {
		source := c.AuthSource
		if source == "" {
			source = "admin"
		}
		opts.SetAuth(options.Credential{AuthSource: source, Username: c.User, Password: c.Password, PasswordSet: true})
	}
	return opts
}

func mongoRun(ctx context.Context, c database.Connection, q database.Query) (database.Result, error) {
	if c.Password != "" && c.User == "" {
		return database.Result{}, errors.New("Укажите пользователя MongoDB")
	}
	var command bson.D
	switch q.Kind {
	case "query":
		var err error
		command, err = mongoCommand(q.Text)
		if err != nil {
			return database.Result{}, err
		}
	case "table":
		if q.Schema == "" || q.Table == "" {
			return database.Result{}, errors.New("Выберите базу и коллекцию MongoDB")
		}
	case "tables":
	default:
		return database.Result{}, errors.New("Неизвестная операция MongoDB")
	}
	if _, ok := ctx.Deadline(); !ok {
		timeoutCtx, cancel := context.WithTimeout(ctx, time.Minute)
		defer cancel()
		ctx = timeoutCtx
	}
	ctx, endOperation := context.WithCancel(ctx)
	defer endOperation()
	client, err := mongo.Connect(mongoOptions(c).SetDialer(operationDialer{ctx}))
	if err != nil {
		return database.Result{}, connectionError(err)
	}
	defer func() {
		closeCtx, cancel := context.WithTimeout(context.Background(), time.Second)
		defer cancel()
		client.Disconnect(closeCtx)
	}()

	if q.Kind == "tables" {
		return mongoCollections(ctx, client, c.Database)
	}

	var cursor *mongo.Cursor
	if q.Kind == "table" {
		collection := client.Database(q.Schema).Collection(q.Table)
		connection.Report(ctx, fmt.Sprintf("db.getSiblingDB(%q).getCollection(%q).find({}).limit(%d).batchSize(%d)", q.Schema, q.Table, mongoReadLimit, mongoBatchSize))
		cursor, err = collection.Find(ctx, bson.D{}, options.Find().SetBatchSize(mongoBatchSize).SetLimit(mongoReadLimit))
	} else {
		db := c.Database
		if db == "" {
			db = "test"
		}
		target := client.Database(db)
		if mongoCursorCommand(command) {
			cursor, err = target.RunCommandCursor(ctx, command)
		} else {
			raw, err := target.RunCommand(ctx, command).Raw()
			if err != nil {
				return database.Result{}, mongoError(err)
			}
			out := newOutput([]string{"Ответ (Extended JSON)"})
			if err := mongoDocument(out, raw); err != nil {
				return database.Result{}, err
			}
			return out.Result, nil
		}
	}
	if err != nil {
		return database.Result{}, mongoError(err)
	}
	return mongoDocuments(ctx, cursor)
}

func mongoCommand(text string) (bson.D, error) {
	// Имя команды определяется первым ключом документа. bson.D сохраняет
	// порядок, а json.Valid не пропускает второй объект после первого.
	var cmd bson.D
	data := []byte(text)
	if !json.Valid(data) || bson.UnmarshalExtJSON(data, false, &cmd) != nil || len(cmd) == 0 || cmd[0].Key == "" {
		return nil, errors.New("Введите одну команду MongoDB в формате Extended JSON")
	}
	for _, field := range cmd {
		switch field.Key {
		case "$db", "lsid", "txnNumber", "autocommit", "startTransaction":
			return nil, errors.New("Базу и параметры сеанса MongoDB задаёт подключение")
		}
	}
	return limitMongoRead(cmd)
}

func mongoError(err error) error {
	var cmd mongo.CommandError
	switch {
	case errors.Is(err, context.Canceled):
		return context.Canceled
	case errors.Is(err, context.DeadlineExceeded):
		return context.DeadlineExceeded
	case errors.As(err, &cmd):
		switch cmd.Code {
		case 13:
			return errors.New("Недостаточно прав для этой команды MongoDB")
		case 18:
			return errors.New("MongoDB отклонила учётные данные. Проверьте пользователя, пароль и базу авторизации")
		default:
			return fmt.Errorf("MongoDB отклонила команду (код %d)", cmd.Code)
		}
	default:
		return connectionError(err)
	}
}
