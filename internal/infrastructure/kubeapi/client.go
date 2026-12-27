// Пакет kubeapi реализует только чтение Core API v1 и журнала контейнера.
package kubeapi

import (
	"context"
	"crypto/tls"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"time"

	"stroka/internal/domain/connection"
	"stroka/internal/infrastructure/clienttls"
)

type Client struct{}

func get(ctx context.Context, p connection.Profile, path string, params url.Values) ([]byte, error) {
	u := url.URL{Scheme: "http", Host: net.JoinHostPort(p.Host, strconv.Itoa(p.Port)), Path: "/api/v1/namespaces" + path, RawQuery: params.Encode()}
	transport := &http.Transport{DisableKeepAlives: true, TLSHandshakeTimeout: 8 * time.Second, ResponseHeaderTimeout: 15 * time.Second}
	if p.TLS {
		cfg, err := clienttls.TLSConfig(p)
		if err != nil {
			return nil, err
		}
		transport.TLSClientConfig = cfg
		u.Scheme = "https"
	} else if p.User != "" || p.Password != "" {
		return nil, errors.New("для авторизации Kubernetes нужен TLS")
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if err != nil {
		return nil, err
	}
	if p.User != "" {
		req.SetBasicAuth(p.User, p.Password)
	} else if p.Password != "" {
		req.Header.Set("Authorization", "Bearer "+p.Password)
	}
	// Запрещаем переадресацию даже внутри домена. Авторизация привязана
	// к выбранному кластеру и не должна уходить на адрес из Location.
	client := http.Client{Transport: transport, Timeout: 30 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	connection.Report(ctx, req.Method+" "+req.URL.RequestURI())
	res, err := client.Do(req)
	if err != nil {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		var cert *tls.CertificateVerificationError
		if errors.As(err, &cert) {
			return nil, errors.New("проверьте адрес и корневой сертификат API Kubernetes")
		}
		return nil, errors.New("не удалось подключиться к API Kubernetes")
	}
	defer res.Body.Close()
	switch res.StatusCode {
	case http.StatusOK:
	case http.StatusUnauthorized:
		return nil, errors.New("Kubernetes отклонил авторизацию. Проверьте токен или пароль")
	case http.StatusForbidden:
		return nil, errors.New("Kubernetes запретил просмотр ресурса. Проверьте права доступа")
	case http.StatusNotFound:
		return nil, errors.New("ресурс Kubernetes больше недоступен. Обновите список")
	default:
		return nil, fmt.Errorf("ошибка API Kubernetes (HTTP %d)", res.StatusCode)
	}
	// Полное описание подов обычно существенно больше видимых полей.
	const maxResponse = 16 << 20
	body, err := io.ReadAll(io.LimitReader(res.Body, maxResponse+1))
	if err != nil {
		return nil, errors.New("не удалось прочитать ответ Kubernetes")
	}
	if len(body) > maxResponse {
		return nil, errors.New("ответ Kubernetes превышает 16 МиБ")
	}
	return body, nil
}
func read(ctx context.Context, p connection.Profile, path string, list bool, dst any) error {
	params := url.Values{}
	if list {
		params.Set("limit", strconv.Itoa(connection.MaxRows))
	}
	body, err := get(ctx, p, path, params)
	if err != nil {
		return err
	}
	if err = json.Unmarshal(body, dst); err != nil {
		return errors.New("некорректный ответ API Kubernetes")
	}
	return nil
}
