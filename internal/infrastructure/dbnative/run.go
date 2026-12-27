// Пакет dbnative выполняет операции клиента БД через встроенные драйверы Go.
package dbnative

import (
	"context"
	"crypto/tls"
	"encoding/hex"
	"errors"
	"net"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"stroka/internal/domain/connection"
	"stroka/internal/domain/database"
)

const connectTimeout = 10 * time.Second

// Run открывает отдельное соединение для операции. Отмена или достижение
// лимита в одной вкладке не должны закрывать соединение другой вкладки.
func Run(ctx context.Context, c database.Connection, q database.Query) (database.Result, error) {
	var result database.Result
	if err := ctx.Err(); err != nil {
		return result, err
	}
	if c.Engine == "mongo" && c.Port == 0 {
		c.Port = 27017
	}
	if c.Host == "" || strings.ContainsAny(c.Host, "/\\@?#, \t\r\n\x00") ||
		(strings.Contains(c.Host, ":") && net.ParseIP(c.Host) == nil) ||
		c.Port < 1 || c.Port > 65535 {
		return result, errors.New("Укажите имя сервера без протокола и порт от 1 до 65535")
	}
	if c.Driver != "" && c.Driver != "go" {
		return result, errors.New("Выберите драйвер Go")
	}
	var err error
	switch c.Engine {
	case "mongo":
		result, err = mongoRun(ctx, c, q)
	case "redis":
		result, err = redis(ctx, c, q)
	case "postgres", "clickhouse", "scylla":
		stmt, e := database.Statement(c.Engine, q)
		if e != nil {
			return result, e
		}
		// Передаём только операторы, построенные для просмотра. В тексте
		// ручной команды могут быть секреты, его в события не включаем.
		if q.Kind == "tables" || q.Kind == "table" {
			connection.Report(ctx, stmt)
		}
		switch c.Engine {
		case "postgres":
			result, err = postgres(ctx, c, stmt)
		case "clickhouse":
			result, err = clickhouse(ctx, c, stmt)
		case "scylla":
			result, err = scylla(ctx, c, stmt)
		}
	default:
		return result, errors.New("Эта СУБД не поддерживается")
	}
	if ctx.Err() != nil {
		return database.Result{}, ctx.Err()
	}
	return result, err
}

func address(c database.Connection) string {
	return net.JoinHostPort(c.Host, strconv.Itoa(c.Port))
}

func tlsConfig(c database.Connection) *tls.Config {
	if !c.TLS {
		return nil
	}
	return &tls.Config{ServerName: c.Host, MinVersion: tls.VersionTLS12}
}

// Создание сеанса GoCQL и фоновая проверка сервера MongoDB используют
// внутренние контексты драйверов. Связываем их соединения с операцией,
// чтобы отмена не ждала таймаута согласования протокола.
type operationDialer struct{ operation context.Context }

func (d operationDialer) LookupIP(host string) ([]net.IP, error) {
	return net.DefaultResolver.LookupIP(d.operation, "ip", host)
}

func (d operationDialer) DialContext(ctx context.Context, network, addr string) (net.Conn, error) {
	if err := d.operation.Err(); err != nil {
		return nil, err
	}
	dialCtx, cancel := context.WithCancel(ctx)
	defer cancel()
	stop := context.AfterFunc(d.operation, cancel)
	defer stop()
	conn, err := (&net.Dialer{Timeout: connectTimeout}).DialContext(dialCtx, network, addr)
	if err != nil {
		return nil, err
	}
	context.AfterFunc(d.operation, func() { conn.Close() })
	return conn, nil
}

// Текст ответа сервера и ошибки драйверов могут содержать запрос или
// реквизиты подключения. В интерфейс передаём только известные причины.
func connectionError(err error) error {
	var cert *tls.CertificateVerificationError
	var network net.Error
	var dns *net.DNSError
	switch {
	case errors.As(err, &cert):
		return errors.New("Не удалось проверить TLS-сертификат сервера")
	case errors.As(err, &dns):
		return errors.New("Не удалось определить адрес сервера")
	case errors.As(err, &network) && network.Timeout():
		return errors.New("Время ожидания ответа сервера истекло")
	default:
		return errors.New("Не удалось подключиться к БД. Проверьте адрес, порт, TLS и учётные данные")
	}
}

type output struct {
	database.Result
	used int
}

func newOutput(columns []string) *output {
	out := &output{}
	if out.fits(columns) {
		out.Columns = columns
	}
	return out
}

// Ещё одна строка нужна, чтобы отличить ровно MaxRows от усечённого
// результата. Пустые ячейки тоже занимают память и учитываются в лимите.
func (out *output) fits(fields []string) bool {
	if out.Truncated || len(out.Rows) >= database.MaxRows {
		out.Truncated = true
		return false
	}
	for _, field := range fields {
		out.used += len(field) + 3
		if out.used > database.MaxBytes {
			out.Truncated = true
			return false
		}
	}
	return true
}

func (out *output) add(row ...string) bool {
	if !out.fits(row) {
		return false
	}
	out.Rows = append(out.Rows, row)
	return true
}

func textValue(data []byte) string {
	if data == nil {
		return "NULL"
	}
	if !utf8.Valid(data) {
		return "0x" + hex.EncodeToString(data)
	}
	return string(data)
}
