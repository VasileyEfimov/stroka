package kubeapi_test

import (
	"context"
	"os"
	"strconv"
	"strings"
	"testing"
	"time"

	"stroka/internal/domain/connection"
	"stroka/internal/infrastructure/kubeapi"
	"stroka/internal/usecase/kubernetes"
)

// Тест предназначен для пустого локального kube-apiserver с собственным
// сертификатом и одноразовым токеном. Системный kubeconfig не читается.
func TestLoopbackKubernetes(t *testing.T) {
	raw := os.Getenv("STROKA_TEST_K8S_PORT")
	if raw == "" {
		t.Skip("не задан порт локального стенда Kubernetes")
	}
	port, err := strconv.Atoi(raw)
	if err != nil || port < 1 || port > 65535 {
		t.Fatal("неверный порт стенда")
	}
	profile := connection.Profile{
		Engine: connection.K8s, Host: "127.0.0.1", Port: port, TLS: true,
		CA: os.Getenv("STROKA_TEST_K8S_CA"), Password: os.Getenv("STROKA_TEST_K8S_TOKEN"),
	}
	if profile.CA == "" || profile.Password == "" {
		t.Fatal("укажите PEM стенда в STROKA_TEST_K8S_CA и токен в STROKA_TEST_K8S_TOKEN")
	}
	ctx, cancel := context.WithTimeout(t.Context(), 15*time.Second)
	defer cancel()
	client := kubernetes.Client{Reader: kubeapi.Client{}}
	ns := connection.Query{Kind: "namespaces"}
	start := time.Now()
	namespaces, err := client.Run(ctx, profile, ns)
	if err != nil {
		t.Fatal(err)
	}
	t.Logf("пространства имён: %d за %s", len(namespaces.Rows), time.Since(start))
	found := false
	for _, row := range namespaces.Rows {
		if len(row) == 2 && row[0] == "default" && row[1] == "Active" {
			found = true
		}
	}
	if !found {
		t.Fatal("отсутствует активное пространство имён default")
	}
	start = time.Now()
	pods, err := client.Run(ctx, profile, connection.Query{Kind: "pods", Schema: "default"})
	if err != nil || len(pods.Columns) != 5 || len(pods.Rows) != 0 || pods.Truncated {
		t.Fatalf("ожидался пустой список подов: %v", err)
	}
	t.Logf("поды default: %d за %s", len(pods.Rows), time.Since(start))
	profile.Password += "-invalid"
	if _, err := client.Run(ctx, profile, ns); err == nil || !strings.Contains(err.Error(), "авторизаци") || strings.Contains(err.Error(), profile.Password) {
		t.Fatal("не получен безопасный отказ при неверном токене")
	}
}
