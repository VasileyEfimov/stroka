// Пакет clienttls настраивает проверку серверных сертификатов Kafka и Kubernetes.
package clienttls

import (
	"crypto/tls"
	"crypto/x509"
	"errors"
	"stroka/internal/domain/connection"
)

func TLSConfig(p connection.Profile) (*tls.Config, error) {
	cfg := &tls.Config{MinVersion: tls.VersionTLS12}
	// Имя проверяется для фактического узла. У брокеров кластера Kafka
	// оно может отличаться от адреса начального подключения.
	if p.CA != "" {
		cfg.RootCAs = x509.NewCertPool()
		if !cfg.RootCAs.AppendCertsFromPEM([]byte(p.CA)) {
			return nil, errors.New("не удалось прочитать сертификат CA")
		}
	}
	return cfg, nil
}
