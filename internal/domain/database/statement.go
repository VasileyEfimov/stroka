package database

import (
	"errors"
	"fmt"
	"strings"
)

func Statement(engine string, q Query) (string, error) {
	limit := fmt.Sprintf(" LIMIT %d", MaxRows+1)
	switch q.Kind {
	case "query":
		prepared, err := Prepare(engine, q.Text)
		return prepared.Text, err
	case "tables":
		switch engine {
		case "postgres":
			// Видимость задаёт information_schema. У родительской таблицы
			// секций нет собственного хранилища. Оценка -1 означает, что
			// статистику ещё не собирали. Не подменяем неизвестные значения нулём.
			return `SELECT t.table_schema, t.table_name,
       CASE WHEN c.relkind IN ('r', 'm')
             AND pg_catalog.has_function_privilege('pg_catalog.pg_total_relation_size(regclass)', 'EXECUTE')
            THEN pg_catalog.pg_total_relation_size(c.oid) END AS size_bytes,
       CASE WHEN c.relkind IN ('r', 'm', 'p') AND c.reltuples >= 0
            THEN c.reltuples::bigint END AS rows_estimate
FROM information_schema.tables AS t
LEFT JOIN pg_catalog.pg_namespace AS n ON n.nspname = t.table_schema
LEFT JOIN pg_catalog.pg_class AS c ON c.relnamespace = n.oid AND c.relname = t.table_name
WHERE t.table_schema NOT IN ('pg_catalog', 'information_schema')
ORDER BY t.table_schema, t.table_name` + limit, nil
		case "clickhouse":
			// Движок может не знать объём и число строк. Представлению
			// не приписываем показатели его исходной или целевой таблицы.
			return `SELECT database, name,
       if(endsWith(engine, 'View'), NULL, total_bytes) AS size_bytes,
       if(endsWith(engine, 'View'), NULL, total_rows) AS rows_estimate
FROM system.tables
WHERE database NOT IN ('system', 'information_schema', 'INFORMATION_SCHEMA')
ORDER BY database, name` + limit, nil
		case "scylla":
			return "SELECT keyspace_name, table_name FROM system_schema.tables" + limit, nil
		}
	case "table":
		if q.Schema == "" || q.Table == "" || strings.ContainsRune(q.Schema, 0) || strings.ContainsRune(q.Table, 0) {
			return "", errors.New("Укажите схему и таблицу")
		}
		// PostgreSQL и CQL удваивают кавычки. ClickHouse также распознаёт
		// обратную косую черту как начало escape-последовательности.
		quote := func(s string) string {
			if engine == "clickhouse" {
				s = strings.ReplaceAll(s, "\\", "\\\\")
			}
			return "\"" + strings.ReplaceAll(s, "\"", "\"\"") + "\""
		}
		return "SELECT * FROM " + quote(q.Schema) + "." + quote(q.Table) + limit, nil
	}
	return "", errors.New("Неизвестная операция БД")
}
