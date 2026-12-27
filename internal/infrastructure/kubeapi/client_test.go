package kubeapi_test

import (
	"context"
	"encoding/pem"
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"time"

	"stroka/internal/domain/connection"
	"stroka/internal/infrastructure/kubeapi"
	"stroka/internal/usecase/kubernetes"
)

func server(t *testing.T, handler http.HandlerFunc) connection.Profile {
	t.Helper()
	srv := httptest.NewTLSServer(handler)
	t.Cleanup(srv.Close)
	ca := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: srv.Certificate().Raw})
	return connection.Profile{Host: "127.0.0.1", Port: srv.Listener.Addr().(*net.TCPAddr).Port, Engine: "k8s", TLS: true, CA: string(ca), Password: "local-test"}
}
func TestReadResources(t *testing.T) {
	const pod = `{"metadata":{"name":"api-0"},"spec":{"containers":[{"name":"web","image":"localhost/demo:1"}],"nodeName":"node"},"status":{"phase":"Running","containerStatuses":[{"name":"web","ready":true,"restartCount":2,"state":{"running":{}}}]}}`
	profile := server(t, func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "GET" || r.Header.Get("Authorization") != "Bearer local-test" {
			t.Error("некорректный запрос")
		}
		switch r.URL.RequestURI() {
		case "/api/v1/namespaces?limit=500":
			w.Write([]byte(`{"metadata":{"continue":"next"},"items":[{"metadata":{"name":"dev"},"status":{"phase":"Active"}}]}`))
		case "/api/v1/namespaces/dev/pods?limit=500":
			w.Write([]byte(`{"items":[` + pod + `]}`))
		case "/api/v1/namespaces/dev/pods/api-0":
			w.Write([]byte(pod))
		case "/api/v1/namespaces/dev/pods/api-0/log?container=web&limitBytes=2097152&tailLines=200":
			w.Write([]byte("сообщение\r\n"))
		default:
			t.Error(r.URL)
			w.WriteHeader(404)
		}
	})
	client := kubernetes.Client{Reader: kubeapi.Client{}}
	for _, tc := range []struct {
		kind string
		row  []string
	}{
		{"namespaces", []string{"dev", "Active"}},
		{"pods", []string{"api-0", "Running", "1/1", "2", "node"}},
		{"containers", []string{"web", "localhost/demo:1", "Running"}},
		{"logs", []string{"сообщение"}},
	} {
		got, err := client.Run(t.Context(), profile, connection.Query{Kind: tc.kind, Schema: "dev", Table: "api-0", Text: "web"})
		if err != nil || len(got.Rows) != 1 || !reflect.DeepEqual(got.Rows[0], tc.row) || got.Truncated != (tc.kind == "namespaces") {
			t.Fatal(tc.kind, got, err)
		}
	}
}

func TestErrorsAndRedirect(t *testing.T) {
	for _, code := range []int{200, 302, 401, 403, 404, 500} {
		p := server(t, func(w http.ResponseWriter, r *http.Request) {
			u, pw, ok := r.BasicAuth()
			if !ok || u != "user" || pw != "local-test" || r.URL.Path != "/api/v1/namespaces" {
				t.Error("неожиданный запрос")
			}
			w.Header().Set("Location", "/other")
			w.WriteHeader(code)
			w.Write([]byte("private body"))
		})
		p.User = "user"
		if _, err := (kubeapi.Client{}).Namespaces(t.Context(), p); err == nil || strings.Contains(err.Error(), "private") || strings.Contains(err.Error(), "local-test") {
			t.Fatal(code, err)
		}
	}
}
func TestCancelAndRejectUntrusted(t *testing.T) {
	started := make(chan struct{})
	p := server(t, func(w http.ResponseWriter, r *http.Request) {
		close(started)
		<-r.Context().Done()
	})
	reader := kubeapi.Client{}
	untrusted := p
	untrusted.CA = ""
	if _, err := reader.Namespaces(t.Context(), untrusted); err == nil {
		t.Fatal("принят недоверенный сертификат")
	}
	insecure := p
	insecure.TLS = false
	if _, err := reader.Namespaces(t.Context(), insecure); err == nil {
		t.Fatal("разрешён токен без TLS")
	}
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
	defer cancel()
	done := make(chan error, 1)
	go func() { _, err := reader.Namespaces(ctx, p); done <- err }()
	select {
	case <-started:
		cancel()
	case <-ctx.Done():
		t.Fatal("сервер не получил запрос")
	}
	if err := <-done; !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
}
