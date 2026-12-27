// Пакет connections управляет подключениями в пределах одного окна Stroka.
package connections

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"
	"sync"

	"stroka/internal/domain/connection"
)

type Store interface {
	// При ошибке отдельных файлов List возвращает доступные профили и SkippedProfiles.
	List(root, kind string) ([]connection.Profile, error)
	Get(root, kind, id string) (connection.Profile, error)
	Put(root, kind string, p connection.Profile) error
	Delete(root, kind, id string) error
	Encode(p connection.Profile) (string, error)
	Decode(text string) (connection.Profile, error)
}
type Listing struct {
	Items   []connection.Profile `json:"items"`
	Warning string               `json:"warning"`
}

// В предупреждение попадают только имена файлов, без значений из YAML.
type SkippedProfiles []string

func (files SkippedProfiles) Error() string {
	names := strings.Join(files[:min(len(files), 3)], ", ")
	if len(files) > 3 {
		names += fmt.Sprintf(" и ещё %d", len(files)-3)
	}
	return "Не удалось прочитать подключения из файлов " + names
}

type Scope struct{ Root, Kind string }
type key struct {
	Scope
	id string
}

type Service struct {
	store     Store
	current   func(string) bool
	mu        sync.Mutex
	secrets   map[key]connection.Profile
	agentKeys map[key]string
	jobsMu    sync.Mutex
	jobs      map[key]context.CancelFunc
	early     []earlyCancel
	closed    bool
}

func New(store Store, current func(string) bool) *Service {
	return &Service{store: store, current: current, secrets: make(map[key]connection.Profile),
		agentKeys: make(map[key]string), jobs: make(map[key]context.CancelFunc)}
}
func (s *Service) check(scope Scope) error {
	if !connection.ValidKind(scope.Kind) || !s.current(scope.Root) {
		return errors.New("выберите активное пространство и клиент")
	}
	return nil
}

func (s *Service) List(scope Scope) (Listing, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.check(scope); err != nil {
		return Listing{}, err
	}
	return s.list(scope)
}

// Ошибка чтения всего каталога блокирует и список, и проверку уникальности
// имени при сохранении. Ошибки отдельных профилей не мешают остальным.
func (s *Service) list(scope Scope) (Listing, error) {
	items, err := s.store.List(scope.Root, scope.Kind)
	var skipped SkippedProfiles
	if err != nil && !errors.As(err, &skipped) {
		return Listing{}, err
	}
	for i := range items {
		items[i] = s.publicProfile(scope, items[i])
	}
	list := Listing{Items: items}
	if len(skipped) > 0 {
		list.Warning = skipped.Error()
	}
	return list, nil
}

func (s *Service) resolve(scope Scope, id string) (connection.Profile, error) {
	if !connection.ValidID(id) {
		return connection.Profile{}, errors.New("укажите подключение")
	}
	p, err := s.store.Get(scope.Root, scope.Kind, id)
	if err != nil {
		return connection.Profile{}, err
	}
	if err = p.Validate(scope.Kind); err != nil {
		return connection.Profile{}, err
	}
	// Не передаём пароль из памяти изменённому вручную адресу.
	if !p.SavePassword {
		k := key{scope, id}
		p.Password = ""
		if cached, ok := s.secrets[k]; ok {
			if sameTarget(p, cached) {
				p.Password = cached.Password
			} else {
				delete(s.secrets, k)
			}
		}
	}
	return p, nil
}
func sameTarget(a, b connection.Profile) bool {
	a.AgentVersion, b.AgentVersion = "", ""
	a.Password, b.Password = "", ""
	a.Name, b.Name = "", ""
	a.SavePassword, b.SavePassword = false, false
	a.Prompt, b.Prompt = false, false
	return a == b
}
func (s *Service) Save(scope Scope, p connection.Profile) (connection.Profile, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.save(scope, p, false)
}
func (s *Service) save(scope Scope, p connection.Profile, copying bool) (connection.Profile, error) {
	var empty connection.Profile
	if err := s.check(scope); err != nil {
		return empty, err
	}
	p.Name = strings.TrimSpace(p.Name)
	p.AgentVersion = ""
	p.Host = strings.TrimSpace(p.Host)
	if p.ID == "" {
		var id [16]byte
		rand.Read(id[:])
		p.ID = hex.EncodeToString(id[:])
	} else {
		old, err := s.resolve(scope, p.ID)
		if err != nil {
			return empty, err
		}
		// Изменение подписи и прав доступа само по себе не сбрасывает
		// одноразовый пароль. При смене адресата старый пароль не подставляем.
		old.AllowAgents = p.AllowAgents
		if sameTarget(old, p) {
			p.Prompt = old.Prompt || old.SavePassword && old.Password != ""
		} else {
			p.Prompt = false
		}
		if p.Password == "" && sameTarget(old, p) && p.SavePassword == old.SavePassword {
			p.Password = old.Password
		}
	}
	if err := p.Validate(scope.Kind); err != nil {
		return empty, err
	}
	list, err := s.list(scope)
	if err != nil {
		return empty, err
	}
	names := make(map[string]bool, len(list.Items))
	for _, other := range list.Items {
		if p.ID != other.ID {
			names[strings.ToLower(other.Name)] = true
		}
	}
	for n, base := 2, p.Name; names[strings.ToLower(p.Name)]; n++ {
		if !copying {
			return empty, errors.New("имя подключения уже занято")
		}
		p.Name = fmt.Sprintf("%s (%d)", base, n)
	}
	if err := p.Validate(scope.Kind); err != nil {
		return empty, err
	}
	p.Prompt = !p.SavePassword && (p.Password != "" || p.Prompt)
	disk := p
	if !p.SavePassword {
		disk.Password = ""
	}
	if err := s.store.Put(scope.Root, scope.Kind, disk); err != nil {
		return empty, err
	}
	k := key{scope, p.ID}
	delete(s.secrets, k)
	if !p.SavePassword && p.Password != "" {
		s.secrets[k] = p
	}
	delete(s.agentKeys, k)
	return s.publicProfile(scope, p), nil
}

func (s *Service) Delete(scope Scope, id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.check(scope); err != nil {
		return err
	}
	if !connection.ValidID(id) {
		return errors.New("не указан идентификатор подключения")
	}
	if err := s.store.Delete(scope.Root, scope.Kind, id); err != nil {
		return err
	}
	delete(s.secrets, key{scope, id})
	delete(s.agentKeys, key{scope, id})
	return nil
}

type Transfer struct{ Name, Text string }

func (s *Service) Export(scope Scope, id string) (Transfer, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.check(scope); err != nil {
		return Transfer{}, err
	}
	p, err := s.resolve(scope, id)
	if err != nil {
		return Transfer{}, err
	}
	text, err := s.store.Encode(p.Portable())
	return Transfer{Name: p.Name, Text: text}, err
}
func (s *Service) Import(scope Scope, text string) (connection.Profile, error) {
	p, err := s.store.Decode(text)
	if err != nil {
		return connection.Profile{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.save(scope, p.Portable(), true)
}
