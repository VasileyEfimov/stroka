package database

import "testing"

func TestPrepareSelection(t *testing.T) {
	for _, tc := range []struct {
		engine, input, want string
		sort                bool
	}{
		{"postgres", "SELECT 1; -- LIMIT 6", "SELECT 1 LIMIT 501; -- LIMIT 6", false},
		{"postgres", "SELECT $x$order by a LIMIT 1;$x$", "SELECT $x$order by a LIMIT 1;$x$ LIMIT 501", false},
		{"postgres", "SELECT * FROM (select * from t limit 12) s /* a /* b */ c */", "SELECT * FROM (select * from t limit 12) s LIMIT 501 /* a /* b */ c */", false},
		{"postgres", "SELECT 'limit 9','''order by' FROM t LIMIT 23", "SELECT 'limit 9','''order by' FROM t LIMIT 23", false},
		{"postgres", "WITH q AS (SELECT * FROM t ORDER BY a) SELECT * FROM q LIMIT 30000 OFFSET 3", "WITH q AS (SELECT * FROM t ORDER BY a) SELECT * FROM q LIMIT 501 OFFSET 3", true},
		{"postgres", "SELECT * FROM t ORDER /*rows*/ BY n OFFSET 4", "SELECT * FROM t ORDER /*rows*/ BY n LIMIT 501 OFFSET 4", true},
		{"postgres", "select 2 limit all", "select 2 limit 501", false},
		{"postgres", "select 2 limit 0", "select 2 limit 0", false},
		{"postgres", "EXPLAIN SELECT * FROM t", "EXPLAIN SELECT * FROM t", false},
		{"clickhouse", "select a from t order BY a LIMIT 12, 100000", "select a from t order BY a LIMIT 12, 501", true},
		{"clickhouse", "select a from t limit 1 by a", "select a from t limit 1 by a LIMIT 501", false},
		{"clickhouse", "SELECT '\\'order by' SETTINGS max_threads=1", "SELECT '\\'order by' LIMIT 501 SETTINGS max_threads=1", false},
		{"scylla", "select a from t per partition limit 2 ALLOW FILTERING;", "select a from t per partition limit 2 LIMIT 501 ALLOW FILTERING;", false},
	} {
		plan, err := Prepare(tc.engine, tc.input)
		if err != nil || plan.Text != tc.want || plan.Sort != tc.sort {
			t.Errorf("%q => %#v, %v", tc.input, plan, err)
		}
		final, err := Statement(tc.engine, Query{Kind: "query", Text: plan.Text})
		if err != nil || final != plan.Text {
			t.Errorf("драйвер изменил подготовленный запрос %q: %v", final, err)
		}
	}
}
func TestRejectAmbiguousLimits(t *testing.T) {
	for _, sql := range []string{"", "-- пусто", "select 1;select 2", "select 'x", "select (", "select * from t /*", "select * from t LIMIT 1+999999", "select * from t limit (9000)", "select * from t limit 5 with ties", "select * from t fetch first 50 rows only", "select 1 limit -1", "select 1 limit 1e5", "select 1\x00"} {
		if _, err := Prepare("postgres", sql); err == nil {
			t.Errorf("принят %q", sql)
		}
	}
}
