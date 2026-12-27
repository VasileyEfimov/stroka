package dbnative

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log"
	"reflect"
	"time"

	"github.com/gocql/gocql"

	"stroka/internal/domain/database"
)

func scyllaConfig(ctx context.Context, c database.Connection) *gocql.ClusterConfig {
	cluster := gocql.NewCluster(c.Host)
	cluster.Keyspace = c.Database
	cluster.Port = c.Port
	cluster.ConnectTimeout = connectTimeout
	cluster.DisableInitialHostLookup = true
	cluster.DisableShardAwarePort = true
	cluster.NumConns = 1
	cluster.PoolConfig.HostSelectionPolicy = gocql.RoundRobinHostPolicy()
	cluster.ReconnectionPolicy = &gocql.NoReconnectionPolicy{}
	cluster.ReconnectInterval = 0
	cluster.Dialer = operationDialer{ctx}
	cluster.DNSResolver = operationDialer{ctx}
	cluster.Logger = log.New(io.Discard, "", 0)
	cluster.WarningsHandlerBuilder = nil
	if c.User != "" || c.Password != "" {
		cluster.Authenticator = gocql.PasswordAuthenticator{Username: c.User, Password: c.Password}
	}
	if c.TLS {
		cluster.SslOpts = &gocql.SslOptions{Config: tlsConfig(c), EnableHostVerification: true}
	}
	return cluster
}

func scylla(ctx context.Context, c database.Connection, stmt string) (database.Result, error) {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	session, err := scyllaConfig(ctx, c).CreateSession()
	if err != nil {
		return database.Result{}, connectionError(err)
	}
	defer session.Close()
	iter := session.QueryWithContext(ctx, stmt).PageSize(64).Prefetch(0).Iter()
	data, err := iter.RowData()
	if err != nil {
		iter.Close()
		return database.Result{}, scyllaError(err)
	}
	out := newOutput(data.Columns)
	// GoCQL принимает **T для nullable-полей. Так NULL остаётся отличимым
	// от ноля, пустой строки и false при неизвестной заранее схеме.
	for i, v := range data.Values {
		data.Values[i] = reflect.New(reflect.TypeOf(v)).Interface()
	}
	for iter.Scan(data.Values...) {
		row := make([]string, len(data.Values))
		for i, v := range data.Values {
			row[i] = scyllaValue(v)
		}
		if !out.add(row...) {
			break
		}
	}
	if err := iter.Close(); err != nil {
		return database.Result{}, scyllaError(err)
	}
	if len(data.Columns) == 0 {
		out.Message = "Запрос выполнен"
	}
	return out.Result, nil
}

func scyllaValue(value any) string {
	ptr := reflect.ValueOf(value).Elem()
	if ptr.IsNil() {
		return "NULL"
	}
	v := ptr.Elem().Interface()
	switch typed := v.(type) {
	case time.Time:
		return typed.Format(time.RFC3339Nano)
	case []byte:
		return textValue(typed)
	}
	if s, ok := ptr.Interface().(fmt.Stringer); ok {
		return s.String()
	}
	return fmt.Sprint(v)
}

func scyllaError(err error) error {
	var request gocql.RequestError
	if errors.As(err, &request) {
		return fmt.Errorf("ScyllaDB отклонила запрос CQL (код 0x%04x)", request.Code())
	}
	return errors.New("Не удалось получить результат запроса CQL")
}
