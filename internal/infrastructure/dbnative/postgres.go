package dbnative

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgconn/ctxwatch"
	"github.com/jackc/pgx/v5/pgproto3"
	"github.com/jackc/pgx/v5/pgtype"

	"stroka/internal/domain/database"
)

func postgresConfig(c database.Connection) (*pgconn.Config, error) {
	// Пароль-заглушка исключает поиск в .pgpass. Значения из пространства
	// присваиваем полям напрямую, чтобы избежать разбора их как части DSN.
	cfg, err := pgconn.ParseConfig("sslmode=disable password=unused")
	if err != nil {
		return nil, errors.New("Не удалось подготовить параметры PostgreSQL")
	}
	cfg.Host, cfg.Port, cfg.Database, cfg.User, cfg.Password = c.Host, uint16(c.Port), c.Database, c.User, c.Password
	if cfg.User == "" {
		cfg.User = "postgres"
	}
	cfg.RuntimeParams = map[string]string{"client_encoding": "UTF8", "application_name": "Stroka"}
	cfg.Fallbacks = nil
	cfg.TLSConfig = tlsConfig(c)
	cfg.ConnectTimeout = connectTimeout
	cfg.MaxProtocolMessageBodyLen = database.MaxBytes
	// После подключения pgx немедленно отправляет CancelRequest с PID и
	// ключом именно этого сеанса. Если сервер не ответит, прерываем чтение.
	cfg.BuildContextWatcherHandler = func(conn *pgconn.PgConn) ctxwatch.Handler {
		return &pgconn.CancelRequestContextWatcherHandler{Conn: conn, DeadlineDelay: time.Second}
	}
	return cfg, nil
}

func postgres(ctx context.Context, c database.Connection, stmt string) (database.Result, error) {
	cfg, err := postgresConfig(c)
	if err != nil {
		return database.Result{}, err
	}
	conn, err := pgconn.ConnectConfig(ctx, cfg)
	if err != nil {
		return database.Result{}, connectionError(err)
	}
	defer func() {
		// При усечении ResultReader.Close дочитал бы весь ответ. Соединение
		// одноразовое, поэтому завершаем его с ограниченным временем ожидания.
		closeCtx, cancel := context.WithTimeout(context.Background(), time.Second)
		defer cancel()
		conn.Close(closeCtx)
	}()

	// Расширенный протокол возвращает все значения текстом и допускает
	// только один оператор. Типы берём из описания полей до первой строки.
	rows := conn.ExecParams(ctx, stmt, nil, nil, nil, nil)
	columns := make([]string, len(rows.FieldDescriptions()))
	types := make([]string, len(columns))
	builtins := pgtype.NewMap()
	for i, field := range rows.FieldDescriptions() {
		columns[i] = field.Name
		types[i] = "unknown"
		if typ, ok := builtins.TypeForOID(field.DataTypeOID); ok {
			types[i] = typ.Name
		}
	}
	out := newOutput(columns)
	if !out.Truncated {
		out.ColumnTypes = types
	}
	for rows.NextRow() {
		row := make([]string, len(rows.Values()))
		for i, v := range rows.Values() {
			row[i] = textValue(v)
		}
		if !out.add(row...) {
			return out.Result, nil
		}
	}
	tag, err := rows.Close()
	if err != nil {
		var large *pgproto3.ExceededMaxBodyLenErr
		if errors.As(err, &large) {
			out.Truncated = true
			return out.Result, nil
		}
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) {
			switch pgErr.Code {
			case "42601":
				return database.Result{}, errors.New("PostgreSQL не разобрал запрос. Проверьте синтаксис и выполните один оператор")
			case "42501":
				return database.Result{}, errors.New("Недостаточно прав для выполнения запроса PostgreSQL")
			case "42P01":
				return database.Result{}, errors.New("Таблица PostgreSQL не найдена")
			case "42703":
				return database.Result{}, errors.New("Столбец PostgreSQL не найден")
			}
		}
		return database.Result{}, errors.New("Ошибка выполнения запроса PostgreSQL")
	}
	if len(columns) == 0 {
		out.Message = tag.String()
	}
	return out.Result, nil
}
