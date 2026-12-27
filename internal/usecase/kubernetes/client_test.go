package kubernetes

import (
	"stroka/internal/domain/connection"
	"testing"
)

func TestNoArbitraryPaths(t *testing.T) {
	// Не передаём Reader. Ошибочные данные должны быть отклонены до ввода-вывода.
	for _, q := range []connection.Query{
		{Kind: "pods", Schema: "../api"},
		{Kind: "containers", Schema: "test", Table: "../secrets"},
		{Kind: "logs", Schema: "test", Table: "p", Text: "a&b"},
		{Kind: "patch", Schema: "prod", Table: "api"},
	} {
		if _, err := (Client{}).Run(t.Context(), connection.Profile{}, q); err == nil {
			t.Fatal(q)
		}
	}
}
