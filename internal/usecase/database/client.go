package database

import (
	"context"
	"errors"
	"strings"

	"stroka/internal/domain/database"
)

type Client struct {
	Native func(context.Context, database.Connection, database.Query) (database.Result, error)
}

func (c Client) Run(ctx context.Context, p database.Connection, q database.Query) (database.Result, error) {
	switch q.Kind {
	case "tables":
	case "table":
		if q.Table == "" && p.Engine != "redis" {
			return database.Result{}, errors.New("выберите таблицу")
		}
	case "query":
		if strings.TrimSpace(q.Text) == "" {
			return database.Result{}, errors.New("введите запрос")
		}
	default:
		return database.Result{}, errors.New("неизвестная операция БД")
	}
	return c.Native(ctx, p, q)
}

// TableSQL готовит запрос до обращения к серверу. Редактор показывает
// тот же оператор с экранированными именами и лимитом, что и драйвер.
func (c Client) TableSQL(engine, schema, table string) (string, error) {
	switch engine {
	case "postgres", "clickhouse", "scylla":
		return database.Statement(engine, database.Query{Kind: "table", Schema: schema, Table: table})
	}
	return "", errors.New("эта СУБД не поддерживает SQL или CQL")
}

func (c Client) Prepare(engine, text string) (database.Prepared, error) {
	switch engine {
	case "postgres", "clickhouse", "scylla":
		return database.Prepare(engine, text)
	}
	return database.Prepared{}, errors.New("неизвестный язык запроса")
}
