package agents

import (
	"context"
	"errors"
	"strings"
)

// В интерфейс передаём только варианты выбора, без профиля и данных учётной записи.
type Choice struct {
	Value       string `json:"value"`
	Name        string `json:"name"`
	Description string `json:"description,omitempty"`
	// Только разовое разрешение, однозначно распознанное адаптером клиента.
	AutoApprove bool `json:"autoApprove,omitempty"`
}
type Control struct {
	ID      string   `json:"id"`
	Name    string   `json:"name"`
	Value   string   `json:"value"`
	Options []Choice `json:"options"`
}
type Usage struct {
	Used int64 `json:"used"`
	Size int64 `json:"size"`
}
type Settings struct {
	NeedsLogin bool      `json:"needsLogin"`
	Controls   []Control `json:"controls"`
	Usage      *Usage    `json:"usage,omitempty"`
}

var ErrLogin = errors.New("Требуется авторизация. Нажмите «Войти» или настройте клиент в терминале")

func (m *Manager) Settings(id, agent, root, chat, control, value string) (settings Settings, err error) {
	err = m.withClient(id, agent, root, "", false, func(ctx context.Context, s *session) error {
		settings, err = s.client.Settings(chat, control, value)
		return err
	})
	if errors.Is(err, ErrLogin) {
		return Settings{NeedsLogin: true}, nil
	}
	return
}

// Уточнение относится только к выполняющемуся запросу. Возврат false без
// ошибки означает, что клиент не принял сообщение и его можно поставить в очередь.
func (m *Manager) Steer(id, text string) (bool, error) {
	if strings.TrimSpace(text) == "" || len(text) > 128<<10 {
		return false, errors.New("Укажите сообщение до 128 КиБ")
	}
	m.mu.Lock()
	s := m.find(id)
	if s == nil || s.steer == nil || s.reply != nil {
		m.mu.Unlock()
		return false, nil
	}
	steer := s.steer
	m.mu.Unlock()
	return steer(text)
}
