package connections

import (
	"context"
	"errors"
	"slices"
	"strings"
	"time"

	"stroka/internal/domain/connection"
)

type Runner func(context.Context, connection.Profile, connection.Query) (connection.Result, error)

const (
	operationTimeout = 2 * time.Minute
	maxEarlyCancels  = 128
)

type earlyCancel struct {
	key
	expires time.Time
}

// Вызовы моста могут прийти в Go в обратном порядке. Запоминаем отмену
// только на срок операции. Повторные отметки для одного запуска снимаем
// вместе, под той же блокировкой, что и регистрацию в jobs.
func (s *Service) consumeCancel(k key) bool {
	now := time.Now()
	found := false
	s.early = slices.DeleteFunc(s.early, func(mark earlyCancel) bool {
		if !mark.expires.After(now) {
			return true
		}
		if mark.key == k {
			found = true
			return true
		}
		return false
	})
	return found
}

// Регистрация до чтения YAML позволяет отменить операцию ещё до подключения.
// Ключ содержит пространство и вид клиента, даже если номера вкладок совпали.
func (s *Service) Run(parent context.Context, scope Scope, id, operation string, q connection.Query, run Runner) (connection.Result, error) {
	var empty connection.Result
	if run == nil || operation == "" || len(operation) > 128 || len(q.Text)+len(q.Schema)+len(q.Table) > 1<<20 {
		return empty, errors.New("проверьте запрос и подключение")
	}
	k := key{scope, operation}
	s.jobsMu.Lock()
	if s.consumeCancel(k) {
		s.jobsMu.Unlock()
		return empty, context.Canceled
	}
	if s.closed || s.jobs[k] != nil || len(s.jobs) >= 16 {
		s.jobsMu.Unlock()
		return empty, errors.New("операция уже выполняется или достигнут предел в 16 операций")
	}
	ctx, cancel := context.WithTimeout(parent, operationTimeout)
	s.jobs[k] = cancel
	s.jobsMu.Unlock()
	defer func() {
		cancel()
		s.jobsMu.Lock()
		delete(s.jobs, k)
		s.jobsMu.Unlock()
	}()
	s.mu.Lock()
	err := s.check(scope)
	var p connection.Profile
	if err == nil {
		p, err = s.resolve(scope, id)
		if err == nil && p.Prompt && !p.SavePassword {
			// Форма может дать пароль на первое подключение. Дальше запрашиваем
			// его непосредственно перед открытием нового соединения.
			if q.Login != nil {
				if !sameTarget(*q.Login, p) || len(q.Login.Password) > 4096 {
					err = errors.New("настройки подключения изменились, обновите список")
				} else {
					p.Password = q.Login.Password
					err = p.Validate(scope.Kind)
				}
				q.Login = nil
			} else if p.Password == "" {
				s.mu.Unlock()
				return connection.Result{Login: &p}, nil
			}
			if p.Engine != "k8s" || p.User != "" {
				delete(s.secrets, key{scope, id})
			} else if err == nil && p.Password != "" {
				s.secrets[key{scope, id}] = p
			}
		} else if err == nil && q.Login != nil {
			err = errors.New("настройки подключения изменились, обновите список")
		}
	}
	s.mu.Unlock()
	if err != nil {
		return empty, err
	}
	if ctx.Err() != nil {
		return empty, ctx.Err()
	}
	result, err := run(ctx, p, q)
	if ctx.Err() != nil {
		return empty, ctx.Err()
	}
	if err != nil {
		message := err.Error()
		if p.Password != "" {
			message = strings.ReplaceAll(message, p.Password, "***")
		}
		return empty, errors.New(message)
	}
	return result, nil
}
func (s *Service) Cancel(scope Scope, operation string) {
	s.jobsMu.Lock()
	defer s.jobsMu.Unlock()
	if s.closed || operation == "" || len(operation) > 128 || !connection.ValidKind(scope.Kind) {
		return
	}
	k := key{scope, operation}
	if cancel := s.jobs[k]; cancel != nil {
		cancel()
		return
	}
	// После завершения операции тоже может прийти запоздалый Cancel.
	// Ограничиваем число отметок, не занимая места в очереди активных задач.
	if len(s.early) == maxEarlyCancels {
		s.early = slices.Delete(s.early, 0, 1)
	}
	s.early = append(s.early, earlyCancel{k, time.Now().Add(operationTimeout)})
}
func (s *Service) Shutdown() {
	s.jobsMu.Lock()
	s.closed = true
	s.early = nil
	for _, cancel := range s.jobs {
		cancel()
	}
	s.jobsMu.Unlock()
	s.mu.Lock()
	clear(s.secrets)
	s.mu.Unlock()
}
