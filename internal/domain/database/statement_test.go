package database

import (
	"strings"
	"testing"
)

func TestStatements(t *testing.T) {
	for _, engine := range []string{"postgres", "clickhouse", "scylla"} {
		t.Run(engine, func(t *testing.T) {
			list, err := Statement(engine, Query{Kind: "tables"})
			if err != nil || !strings.HasPrefix(list, "SELECT ") || !strings.HasSuffix(list, " LIMIT 501") {
				t.Fatalf("%q %v", list, err)
			}
			q := Query{Kind: "table", Schema: "с\"х", Table: "a\\\"; b"}
			want := "SELECT * FROM \"с\"\"х\".\"a\\\"\"; b\" LIMIT 501"
			if engine == "clickhouse" {
				want = "SELECT * FROM \"с\"\"х\".\"a\\\\\"\"; b\" LIMIT 501"
			}
			if got, err := Statement(engine, q); err != nil || got != want {
				t.Fatalf("%q %v", got, err)
			}
			q.Table = "table\x00rest"
			if _, err := Statement(engine, q); err == nil {
				t.Error("Пропущен нулевой байт")
			}
		})
	}
}
