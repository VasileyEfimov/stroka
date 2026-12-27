package dbnative

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync/atomic"
	"time"

	"stroka/internal/domain/database"
)

const clickhouseFormat = "JSONCompactEachRowWithNamesAndTypes"

func clickhouse(ctx context.Context, c database.Connection, stmt string) (database.Result, error) {
	// Адрес DNS может указывать на несколько узлов. Повторно подключаемся
	// к тому же IP, сохраняя исходные Host и имя для проверки TLS.
	var peer atomic.Pointer[net.TCPAddr]
	dialer := net.Dialer{Timeout: connectTimeout}
	transport := &http.Transport{
		DialContext: func(ctx context.Context, network, addr string) (net.Conn, error) {
			if target := peer.Load(); target != nil {
				addr = target.String()
			}
			conn, err := dialer.DialContext(ctx, network, addr)
			if err == nil {
				peer.Store(conn.RemoteAddr().(*net.TCPAddr))
			}
			return conn, err
		},
		TLSClientConfig: tlsConfig(c), TLSHandshakeTimeout: connectTimeout,
		DisableKeepAlives: true,
	}

	// При отмене RoundTrip или чтение ответа прерывается по контексту.
	// Закрытия HTTP-соединения недостаточно, поэтому по отдельному каналу
	// останавливаем именно этот запуск. Идентификатор содержит только знаки
	// base32 и создаётся здесь, без полей запроса или настроек пользователя.
	id := rand.Text()
	defer func() {
		if ctx.Err() == nil || peer.Load() == nil {
			return
		}
		stopCtx, cancel := context.WithTimeout(context.Background(), time.Second)
		defer cancel()
		stop := "KILL QUERY WHERE query_id = '" + id + "' AND user = currentUser() ASYNC"
		if response, err := sendClickhouse(stopCtx, transport, c, stop, ""); err == nil {
			response.Body.Close()
		}
	}()
	response, err := sendClickhouse(ctx, transport, c, stmt, id)
	if err != nil {
		return database.Result{}, connectionError(err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return database.Result{}, fmt.Errorf("ClickHouse отклонил запрос (HTTP %d)", response.StatusCode)
	}
	if format := response.Header.Get("X-ClickHouse-Format"); format != "" && format != clickhouseFormat {
		return database.Result{}, errors.New("Уберите FORMAT из запроса ClickHouse")
	}
	return readClickhouse(response.Body)
}

func sendClickhouse(ctx context.Context, transport *http.Transport, c database.Connection, stmt, id string) (*http.Response, error) {
	endpoint := url.URL{Scheme: "http", Host: address(c), Path: "/"}
	if c.TLS {
		endpoint.Scheme = "https"
	}
	params := url.Values{}
	if id != "" {
		params.Set("query_id", id)
		params.Set("default_format", clickhouseFormat)
		params.Set("max_result_rows", strconv.Itoa(database.MaxRows+1))
		params.Set("result_overflow_mode", "break")
		if c.Database != "" {
			params.Set("database", c.Database)
		}
	}
	endpoint.RawQuery = params.Encode()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint.String(), strings.NewReader(stmt))
	if err != nil {
		return nil, err
	}
	if c.User != "" || c.Password != "" {
		if c.User == "" {
			c.User = "default"
		}
		req.SetBasicAuth(c.User, c.Password)
	}
	// Отправляем запрос и учётные данные только указанному серверу.
	return transport.RoundTrip(req)
}

func readClickhouse(body io.Reader) (database.Result, error) {
	// Первые две строки содержат имена и типы даже при пустой выборке. Читаем по
	// одной строке и дополнительно ограничиваем размер JSON на входе.
	input := &io.LimitedReader{R: body, N: database.MaxBytes * 2}
	decoder := json.NewDecoder(input)
	var columns []string
	if err := decoder.Decode(&columns); err != nil || len(columns) == 0 {
		if err == io.EOF {
			return database.Result{Message: "Запрос выполнен"}, nil
		}
		return database.Result{}, errors.New("Ожидались имена столбцов ClickHouse. Уберите FORMAT из запроса")
	}
	var types []string
	if err := decoder.Decode(&types); err != nil || len(types) != len(columns) {
		return database.Result{}, errors.New("Не удалось прочитать типы столбцов ClickHouse")
	}
	out := newOutput(columns)
	if !out.fits(types) {
		return database.Result{}, errors.New("Слишком большой объём метаданных ClickHouse")
	}
	out.ColumnTypes = types
	for {
		var values []json.RawMessage
		err := decoder.Decode(&values)
		if err != nil && input.N == 0 {
			out.Truncated = true
			break
		}
		if err == io.EOF {
			break
		}
		if err != nil || len(values) != len(columns) {
			return database.Result{}, errors.New("ClickHouse прервал передачу данных или вернул неверный формат строки")
		}
		row := make([]string, len(values))
		for i, v := range values {
			switch v[0] {
			case '"':
				if err := json.Unmarshal(v, &row[i]); err != nil {
					return database.Result{}, errors.New("Не удалось прочитать строку ClickHouse")
				}
			case 'n':
				row[i] = "NULL"
			default:
				row[i] = string(v)
			}
		}
		if !out.add(row...) {
			break
		}
	}
	return out.Result, nil
}
