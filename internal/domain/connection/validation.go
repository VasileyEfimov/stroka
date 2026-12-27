package connection

import (
	"encoding/pem"
	"errors"
	"net"
	"regexp"
	"strings"
)

var hostname = regexp.MustCompile(`^[[:alnum:]_][[:alnum:]_.-]*$`)
var identifier = regexp.MustCompile(`^[0-9a-f]{32}$`)

func ValidID(id string) bool { return identifier.MatchString(id) }

func (p Profile) Validate(kind string) error {
	if !ValidID(p.ID) || strings.TrimSpace(p.Name) == "" || len(p.Name) > 256 ||
		strings.ContainsAny(p.Name+p.Host+p.Database+p.User, "\x00\r\n") || len(p.Database) > 512 || len(p.User) > 512 || len(p.Password) > 4096 {
		return errors.New("проверьте имя и параметры подключения")
	}
	if len(p.Host) > 253 || (!hostname.MatchString(p.Host) && net.ParseIP(p.Host) == nil) || p.Port < 1 || p.Port > 65535 {
		return errors.New("укажите адрес без протокола и порт от 1 до 65535")
	}
	if p.AuthSource != "" && (p.Engine != "mongo" || len(p.AuthSource) > 128 || strings.ContainsAny(p.AuthSource, "\x00\r\n")) {
		return errors.New("проверьте базу аутентификации MongoDB")
	}
	if kind == DB {
		if p.CA != "" {
			return errors.New("для БД используется системное хранилище сертификатов")
		}
		switch p.Engine {
		case "postgres", "clickhouse", "scylla", "redis", "mongo":
		default:
			return errors.New("неизвестная СУБД")
		}
		if p.Driver != "go" {
			return errors.New("драйвер недоступен для этой СУБД")
		}
		return nil
	}
	if (kind != Kafka && kind != K8s) || p.Engine != kind || p.Driver != "" || p.Database != "" {
		return errors.New("неверный тип подключения")
	}
	if (!p.TLS && (p.Password != "" || p.User != "" || p.CA != "")) || (kind == K8s && p.User == "" && p.SavePassword) {
		return errors.New("для авторизации нужен TLS. Токен Kubernetes нельзя сохранить в YAML")
	}
	if len(p.CA) > 64<<10 {
		return errors.New("слишком большой сертификат")
	}
	for data := []byte(strings.TrimSpace(p.CA)); len(data) > 0; {
		block, rest := pem.Decode(data)
		if block == nil || block.Type != "CERTIFICATE" || !strings.HasPrefix(string(data), "-----BEGIN CERTIFICATE-----") {
			return errors.New("нужен сертификат CA в формате PEM")
		}
		data = []byte(strings.TrimSpace(string(rest)))
	}
	return nil
}

// Portable перечисляет переносимые поля явно. Новые поля конфигурации
// не должны автоматически попадать в файл экспорта или буфер обмена.
func (p Profile) Portable() Profile {
	return Profile{Prompt: p.Prompt || p.Password != "" || p.SavePassword, Name: p.Name, Engine: p.Engine, Driver: p.Driver, Host: p.Host, Port: p.Port, Database: p.Database, AuthSource: p.AuthSource, User: p.User, TLS: p.TLS}
}
