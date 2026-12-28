package desktop

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"testing"
	"testing/synctest"
	"time"

	"stroka/internal/domain/connection"
	"stroka/internal/usecase/connections"
	"stroka/internal/usecase/diagnostics"
)

type diagnosticProfiles struct{ connections.Store }

func (diagnosticProfiles) Get(_, kind, id string) (connection.Profile, error) {
	p := connection.Profile{ID: id, Host: "private.example", Port: 1234, Name: "private-name", Engine: kind}
	if kind == connection.DB {
		p.Engine, p.Driver, p.Prompt = "postgres", "go", true
	}
	return p, nil
}

func TestClientDiagnostics(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		a := &App{ctx: t.Context()}
		a.ConfigureDiagnostics(func(int) (map[int]diagnostics.Process, bool) { return nil, false }, nil)
		defer a.diagnostics.Close()
		c := a.Commands()
		c.Diagnostics(true, false, 1)
		synctest.Wait()
		const root, id = "/private-root", "0123456789abcdef0123456789abcdef"
		a.clients.Service = connections.New(diagnosticProfiles{}, func(string) bool { return true })
		defer a.clients.Shutdown()
		data := connection.Result{Rows: [][]string{{"private-data"}}}
		a.clients.DB.Native = func(context.Context, connection.Profile, connection.Query) (connection.Result, error) {
			return data, nil
		}
		q := connection.Query{Kind: "query", Text: "private-query"}
		login, err := c.DatabaseRun(root, id, "private-login", q)
		if err != nil || login.Login == nil {
			t.Fatal(login, err)
		}
		q.Login = login.Login
		q.Login.Password = "private-password"
		if _, err := c.DatabaseRun(root, id, "private-run", q); err != nil {
			t.Fatal(err)
		}
		// Драйвер опоздал с ответом на отменённый запрос. Сервис отбросит строки.
		a.clients.Kafka = func(context.Context, connection.Profile, connection.Query) (connection.Result, error) {
			c.ClientCancel(root, connection.Kafka, "private-cancel")
			return data, nil
		}
		if _, err := c.KafkaRun(root, id, "private-cancel", connection.Query{}); !errors.Is(err, context.Canceled) {
			t.Fatal(err)
		}
		a.clients.Kubernetes = func(context.Context, connection.Profile, connection.Query) (connection.Result, error) {
			return data, errors.New("private-error")
		}
		if _, err := c.KubernetesRun(root, id, "private-error", connection.Query{}); err == nil {
			t.Fatal("ожидалась ошибка")
		}
		time.Sleep(100 * time.Millisecond)
		a.clients.Kubernetes = func(ctx context.Context, _ connection.Profile, _ connection.Query) (connection.Result, error) {
			<-ctx.Done()
			return data, nil
		}
		if _, err := c.KubernetesRun(root, id, "private-timeout", connection.Query{}); !errors.Is(err, context.DeadlineExceeded) {
			t.Fatal(err)
		}
		time.Sleep(diagnostics.Interval)
		synctest.Wait()
		history := c.Diagnostics(true, true, 2)
		first, last := history[1], history[len(history)-1]
		if first.Clients["db"] != (diagnostics.ClientActivity{Completed: 1, Rows: 1}) || first.Engines["postgres"] != first.Clients["db"] ||
			first.Clients["kafka"] != (diagnostics.ClientActivity{Cancelled: 1}) ||
			first.Clients["k8s"] != (diagnostics.ClientActivity{Failed: 1, Active: 1, ActiveMs: 4900}) ||
			last.Clients["k8s"] != (diagnostics.ClientActivity{Cancelled: 1, MaxMs: 120000}) {
			t.Fatal(first.Clients, first.Engines, last.Clients)
		}
		encoded, err := json.Marshal(history)
		if err != nil || bytes.Contains(encoded, []byte("private")) || bytes.Contains(encoded, []byte(id)) {
			t.Fatal("в истории допустимы только счётчики клиентов", err)
		}
	})
}
