package usecase

import "stroka/internal/domain"

var initialCommands = domain.Sheets{
	"K8s": {
		{Command: "kubectl get pods", Description: "Показать поды текущего пространства имён"},
		{Command: "kubectl get pods -A -o wide", Description: "Показать поды всех пространств имён с адресами и узлами"},
		{Command: "kubectl logs --tail=100 POD_NAME", Description: "Последние 100 строк лога пода"},
		{Command: "kubectl logs -f POD_NAME", Description: "Показывать новые строки лога по мере записи"},
		{Command: "kubectl logs POD_NAME -c CONTAINER_NAME --previous", Description: "Прочитать лог предыдущего запуска контейнера"},
		{Command: "kubectl describe pod POD_NAME", Description: "Посмотреть состояние и события пода"},
		{Command: "kubectl get namespaces", Description: "Показать пространства имён"},
		{Command: "kubectl config current-context", Description: "Узнать текущий контекст"},
		{Command: "kubectl get deployments", Description: "Показать развёртывания"},
		{Command: "kubectl get services", Description: "Показать сервисы и порты"},
		{Command: "kubectl get events --sort-by=.metadata.creationTimestamp", Description: "Отсортировать события по времени создания"},
		{Command: "kubectl top pods", Description: "Посмотреть расход CPU и памяти подами при наличии Metrics Server"},
	},
	"Redis": {
		{Command: "redis-cli PING", Description: "Проверить, отвечает ли Redis"},
		{Command: "redis-cli TTL KEY_NAME", Description: "Узнать оставшийся срок жизни ключа в секундах"},
		{Command: "redis-cli TYPE KEY_NAME", Description: "Узнать тип значения ключа"},
		{Command: "redis-cli GET KEY_NAME", Description: "Прочитать строковое значение ключа"},
		{Command: "redis-cli EXISTS KEY_NAME", Description: "Проверить наличие ключа"},
		{Command: "redis-cli DBSIZE", Description: "Посчитать ключи в текущей базе"},
		{Command: "redis-cli INFO memory", Description: "Посмотреть использование памяти"},
		{Command: "redis-cli HGET HASH_NAME FIELD_NAME", Description: "Прочитать поле хеша"},
		{Command: "redis-cli LRANGE LIST_NAME 0 9", Description: "Прочитать первые десять элементов списка"},
	},
	"SSH": {
		{Command: "ssh user@host", Description: "Подключиться к серверу под указанным пользователем"},
		{Command: "ssh -p 2222 user@host", Description: "Подключиться по нестандартному порту"},
		{Command: "ssh -i ~/.ssh/id_ed25519 user@host", Description: "Выбрать файл закрытого ключа для подключения"},
		{Command: "ssh -J user@jump user@host", Description: "Подключиться через промежуточный сервер"},
		{Command: "ssh -G host", Description: "Посмотреть итоговые параметры подключения без открытия сеанса"},
		{Command: "ssh-add -l", Description: "Показать отпечатки ключей в SSH-агенте"},
		{Command: "sftp user@host", Description: "Открыть сеанс передачи файлов по SFTP"},
	},
	"Bash": {
		{Command: "pwd", Description: "Показать текущий каталог"},
		{Command: "ls -lah", Description: "Список файлов с размерами, включая скрытые"},
		{Command: "du -sh -- DIR", Description: "Оценить размер каталога"},
		{Command: "df -h .", Description: "Свободное место на разделе текущего каталога"},
		{Command: "find . -type f -name \"*.log\"", Description: "Найти лог-файлы в текущем дереве"},
		{Command: "grep -nF -- \"TEXT\" FILE", Description: "Найти текст и показать номера строк"},
		{Command: "tail -n 100 -f -- FILE", Description: "Показать последние 100 строк и следить за обновлениями"},
		{Command: "type -a COMMAND", Description: "Проверить алиасы и пути к команде"},
		{Command: "jobs -l", Description: "Показать фоновые задания и их PID"},
	},
	"PostgreSQL": {
		{Command: "psql -h HOST -U USERNAME -d DB_NAME", Description: "Подключиться к базе через psql"},
		{Command: "\\conninfo", Description: "psql · Показать текущее подключение"},
		{Command: "\\l", Description: "psql · Список баз данных"},
		{Command: "\\dn", Description: "psql · Список схем"},
		{Command: "\\dt SCHEMA_NAME.*", Description: "psql · Таблицы указанной схемы"},
		{Command: "\\d+ SCHEMA_NAME.TABLE_NAME", Description: "psql · Подробное описание таблицы и индексов"},
		{Command: "SELECT version();", Description: "Узнать версию сервера"},
		{Command: "SELECT pg_size_pretty(pg_database_size(current_database()));", Description: "Размер текущей базы"},
		{Command: "SELECT pid, state, query_start FROM pg_stat_activity WHERE state = 'active';", Description: "Активные запросы и время их запуска"},
	},
	"ScyllaDB": {
		{Command: "cqlsh HOST 9042", Description: "Подключиться к узлу через cqlsh"},
		{Command: "SHOW VERSION", Description: "cqlsh · Показать версии клиента и сервера"},
		{Command: "DESCRIBE CLUSTER;", Description: "cqlsh · Сведения о кластере"},
		{Command: "DESCRIBE KEYSPACES;", Description: "cqlsh · Список пространств ключей"},
		{Command: "DESCRIBE KEYSPACE KEYSPACE_NAME;", Description: "cqlsh · Схема пространства ключей"},
		{Command: "DESCRIBE TABLE KEYSPACE_NAME.TABLE_NAME;", Description: "cqlsh · Схема таблицы"},
		{Command: "SELECT cluster_name, data_center, rack FROM system.local;", Description: "Показать кластер, дата-центр и стойку узла"},
		{Command: "nodetool status", Description: "Состояние узлов кластера"},
		{Command: "nodetool compactionstats", Description: "Текущие и ожидающие операции уплотнения"},
	},
	"ClickHouse": {
		{Command: "clickhouse-client --host HOST --user USERNAME --database DB_NAME", Description: "Подключиться к базе через clickhouse-client"},
		{Command: "SELECT version(), currentDatabase();", Description: "Версия сервера и текущая база"},
		{Command: "SHOW DATABASES;", Description: "Список баз данных"},
		{Command: "SHOW TABLES FROM DB_NAME;", Description: "Таблицы базы данных"},
		{Command: "DESCRIBE TABLE DB_NAME.TABLE_NAME;", Description: "Список столбцов и типов"},
		{Command: "SHOW CREATE TABLE DB_NAME.TABLE_NAME;", Description: "Определение таблицы и параметры движка"},
		{Command: "SELECT query_id, elapsed, read_rows FROM system.processes ORDER BY elapsed DESC LIMIT 10;", Description: "Десять самых долгих выполняющихся запросов"},
		{Command: "SELECT database, table, formatReadableSize(sum(bytes_on_disk)) AS size FROM system.parts WHERE active GROUP BY database, table ORDER BY sum(bytes_on_disk) DESC LIMIT 10;", Description: "Размер активных частей десяти крупнейших таблиц MergeTree"},
	},
}

// DefaultCommandSheets отдаёт снимок для перевода только заводских подписей.
// Изменения в интерфейсе не должны затрагивать эталон при следующей загрузке.
func DefaultCommandSheets() domain.Sheets {
	result := make(domain.Sheets, len(initialCommands))
	for section, entries := range initialCommands {
		result[section] = append([]domain.SheetEntry(nil), entries...)
	}
	return result
}
