package dbnative

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"reflect"
	"regexp"
	"strings"
	"testing"
	"time"

	"stroka/internal/domain/database"
)

func TestClickhouse(t *testing.T) {
	const password = "test-secret"
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		user, pass, ok := r.BasicAuth()
		params := r.URL.Query()
		if !ok || user != "u" || pass != password || strings.Contains(r.URL.String(), password) ||
			r.Method != "POST" || params.Get("database") != "name & db" || params.Get("default_format") != "JSONCompactEachRowWithNamesAndTypes" ||
			params.Get("query_id") == "" || params.Get("max_result_rows") != "501" || params.Get("result_overflow_mode") != "break" {
			t.Error("Неверные параметры запроса HTTP")
		}
		body, err := io.ReadAll(r.Body)
		if err != nil {
			t.Error(err)
		}
		if strings.HasPrefix(string(body), "SELECT 1") {
			http.Error(w, password, http.StatusForbidden)
			return
		}
		fmt.Fprintln(w, "[\"n\",\"v\",\"x\"]\n[\"UInt64\",\"String\",\"Nullable(String)\"]\n[9007199254740993,\"строка\",null]")
	}))
	defer server.Close()
	addr := server.Listener.Addr().(*net.TCPAddr)
	c := database.Connection{Host: addr.IP.String(), Port: addr.Port, Engine: "clickhouse", User: "u", Password: password, Database: "name & db"}
	result, err := Run(t.Context(), c, database.Query{Kind: "query", Text: "SELECT n,v,x FROM rows"})
	if err != nil || !reflect.DeepEqual(result.Rows, [][]string{{"9007199254740993", "строка", "NULL"}}) ||
		!reflect.DeepEqual(result.ColumnTypes, []string{"UInt64", "String", "Nullable(String)"}) {
		t.Fatalf("%+v %v", result, err)
	}
	_, err = Run(t.Context(), c, database.Query{Kind: "query", Text: "SELECT 1"})
	if err == nil || strings.Contains(err.Error(), password) || !strings.Contains(err.Error(), "403") {
		t.Error("Не удалось безопасно передать ошибку HTTP")
	}
}

func TestClickhouseStreaming(t *testing.T) {
	const header = "[\"n\"]\n[\"UInt32\"]\n"
	result, err := readClickhouse(strings.NewReader(header + strings.Repeat("[1]\n", database.MaxRows+1) + "не читать"))
	if err != nil || len(result.Rows) != database.MaxRows || !result.Truncated {
		t.Fatalf("%d %v %v", len(result.Rows), result.Truncated, err)
	}
	result, err = readClickhouse(strings.NewReader(header))
	if err != nil || len(result.Rows) != 0 || !reflect.DeepEqual(result.ColumnTypes, []string{"UInt32"}) {
		t.Fatal("Потеряны типы пустой выборки")
	}
	_, err = readClickhouse(strings.NewReader("[\"n\"]\n[\"secret\",\"Int8\"]\n"))
	if err == nil || strings.Contains(err.Error(), "secret") {
		t.Fatal("Не обработано несовпадение числа имён и типов")
	}
	_, err = readClickhouse(strings.NewReader(header + "[1]\nException: secret"))
	if err == nil || strings.Contains(err.Error(), "secret") {
		t.Error("Не обработана ошибка в конце ответа")
	}
}

func TestClickhouseCancel(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	started := make(chan string, 2)
	killed := make(chan string, 2)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		user, pass, ok := r.BasicAuth()
		if !ok || user != "user" || pass != "test-secret" || strings.Contains(r.URL.String(), pass) {
			t.Error("Неверная передача учётных данных ClickHouse")
		}
		if strings.HasPrefix(string(body), "KILL QUERY") {
			killed <- string(body)
			http.Error(w, "test-secret", http.StatusForbidden)
			return
		}
		started <- r.URL.Query().Get("query_id")
		select {
		case <-r.Context().Done():
		case <-ctx.Done():
		}
	}))
	defer server.Close()
	addr := server.Listener.Addr().(*net.TCPAddr)
	conn := database.Connection{Engine: "clickhouse", Host: addr.IP.String(), Port: addr.Port, User: "user", Password: "test-secret"}
	idPattern := regexp.MustCompile("^[A-Z2-7]{26,}$")
	prev := ""
	for range 2 {
		slow, stop := context.WithCancel(ctx)
		done := make(chan error, 1)
		go func() {
			_, err := Run(slow, conn, database.Query{Kind: "query", Text: "SELECT sleep(3)"})
			done <- err
		}()
		var id string
		select {
		case id = <-started:
			stop()
		case <-ctx.Done():
			stop()
			t.Fatal(ctx.Err())
		}
		if !idPattern.MatchString(id) || id == prev {
			t.Fatal("У одинаковых запросов должны быть разные случайные идентификаторы")
		}
		prev = id
		if err := <-done; !errors.Is(err, context.Canceled) {
			t.Fatalf("Ошибка отмены: %v", err)
		}
		select {
		case sql := <-killed:
			if sql != "KILL QUERY WHERE query_id = '"+id+"' AND user = currentUser() ASYNC" {
				t.Fatal("В запросе отмены нет точного ограничения по пользователю и идентификатору")
			}
		case <-ctx.Done():
			t.Fatal("Сервер не получил запрос отмены")
		}
	}
}
