package connections

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"

	"stroka/internal/domain/connection"
)

// Credentials включает только данные входа. Параметры запроса, YAML,
// конфигурацию TLS и служебные поля приложения в сообщение не передаём.
type Credentials struct {
	Host       string `json:"host"`
	Port       int    `json:"port"`
	User       string `json:"user,omitempty"`
	Database   string `json:"database,omitempty"`
	AuthSource string `json:"authSource,omitempty"`
	Password   string `json:"password,omitempty"`
	Token      string `json:"token,omitempty"`
	TLS        bool   `json:"tls"`
}

// Версия привязана к профилю, включая пароль в YAML. Случайный ключ
// остаётся в этом окне и меняется при каждом сохранении, даже при отзыве
// и последующем возврате доступа. Вызывается под блокировкой s.mu.
func (s *Service) publicProfile(scope Scope, p connection.Profile) connection.Profile {
	k := key{scope, p.ID}
	p.AgentVersion = ""
	if !p.AllowAgents {
		delete(s.agentKeys, k)
	} else {
		if s.agentKeys[k] == "" {
			s.agentKeys[k] = rand.Text()
		}
		// Одноразовый пароль исчезает при выполнении запроса. Токен
		// Kubernetes остаётся в сеансе и может появиться после входа.
		if !p.SavePassword {
			p.Password = ""
			if cached, ok := s.secrets[k]; ok && p.Engine == connection.K8s && p.User == "" && sameTarget(p, cached) {
				p.Password = cached.Password
			}
		}
		mac := hmac.New(sha256.New, []byte(s.agentKeys[k]))
		if json.NewEncoder(mac).Encode(p) == nil {
			p.AgentVersion = hex.EncodeToString(mac.Sum(nil))
		}
	}
	p.Password = ""
	return p
}

// Проверка производится при фактической отправке, в том числе из очереди.
// Отзыв разрешения после создания снимка должен вступить в силу сразу.
func (s *Service) Credentials(scope Scope, id, version string) (Credentials, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var empty Credentials
	if err := s.check(scope); err != nil {
		return empty, err
	}
	p, err := s.resolve(scope, id)
	if err != nil {
		return empty, err
	}
	public := s.publicProfile(scope, p)
	if !public.AllowAgents {
		return empty, errors.New("доступ агентов к данным входа запрещён в настройках подключения")
	}
	if version == "" || version != public.AgentVersion {
		return empty, errors.New("подключение изменилось, обновите список и добавьте новый снимок вкладки")
	}
	info := Credentials{Host: p.Host, Port: p.Port, User: p.User, Database: p.Database, AuthSource: p.AuthSource, TLS: p.TLS}
	if p.Engine == "k8s" && p.User == "" {
		info.Token = p.Password
	} else {
		info.Password = p.Password
	}
	return info, nil
}
