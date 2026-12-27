package connections_test

import (
	"context"
	"strings"
	"testing"

	"stroka/internal/domain/connection"
	"stroka/internal/infrastructure/profiles"
	"stroka/internal/usecase/connections"
)

func TestAgentAccessBoundToProfile(t *testing.T) {
	scope := connections.Scope{Root: t.TempDir(), Kind: connection.DB}
	store := profiles.Store{}
	s := connections.New(store, func(string) bool { return true })
	p := connection.Profile{Name: "Источник", Host: "localhost", Engine: "postgres", Driver: "go", Port: 5432,
		User: "user", Password: "исходный", SavePassword: true, AllowAgents: true}
	save := func() {
		t.Helper()
		var err error
		p, err = s.Save(scope, p)
		if err != nil || p.Password != "" || p.AllowAgents != (p.AgentVersion != "") {
			t.Fatal("неверный ответ при сохранении", err)
		}
	}
	deny := func(version string) {
		t.Helper()
		data, err := s.Credentials(scope, p.ID, version)
		if err == nil || data != (connections.Credentials{}) {
			t.Fatal("данные получены без актуального согласия")
		}
	}
	save()
	first := p.AgentVersion
	list, err := s.List(scope)
	if err != nil || len(list.Items) != 1 || list.Items[0] != p {
		t.Fatal("чтение списка изменило версию", err)
	}
	yaml, err := store.Encode(p)
	if err != nil || strings.Contains(yaml, first) || strings.Contains(yaml, "agentVersion") {
		t.Fatal("метка версии попала в YAML", err)
	}
	deny("")
	// Редактор файла может поменять только пароль, оставив адрес и ID.
	disk, err := store.Get(scope.Root, scope.Kind, p.ID)
	if err != nil {
		t.Fatal(err)
	}
	disk.Password = "изменённый"
	if err = store.Put(scope.Root, scope.Kind, disk); err != nil {
		t.Fatal(err)
	}
	deny(first)
	list, err = s.List(scope)
	if err != nil || len(list.Items) != 1 {
		t.Fatal("ошибка повторного получения профиля", err)
	}
	fresh := list.Items[0].AgentVersion
	if data, err := s.Credentials(scope, p.ID, fresh); err != nil || data.Password != disk.Password {
		t.Fatal("новый снимок не получил пароль", err)
	}
	p.AllowAgents = false
	save()
	deny(fresh)
	p.AllowAgents = true
	save()
	deny(fresh)
	previous := p.AgentVersion
	p.Host = "other.local"
	p.Password = "другой"
	save()
	deny(previous)
	previous = p.AgentVersion
	p.SavePassword = false
	save()
	deny(previous)
	if data, err := s.Credentials(scope, p.ID, p.AgentVersion); err != nil || data.Password != "" {
		t.Fatal("пароль не сброшен", err)
	}
}

func TestAgentAccessBeforeKubernetesLogin(t *testing.T) {
	scope := connections.Scope{Root: t.TempDir(), Kind: connection.K8s}
	s := connections.New(profiles.Store{}, func(string) bool { return true })
	p, err := s.Save(scope, connection.Profile{Name: "Контекст", Host: "localhost", Port: 443, TLS: true,
		Engine: connection.K8s, Prompt: true, AllowAgents: true})
	if err != nil {
		t.Fatal(err)
	}
	run := func(context.Context, connection.Profile, connection.Query) (connection.Result, error) {
		return connection.Result{}, nil
	}
	out, err := s.Run(t.Context(), scope, p.ID, "login", connection.Query{}, run)
	if err != nil || out.Login == nil {
		t.Fatal("нет запроса токена", err)
	}
	out.Login.Password = "новый токен"
	if _, err := s.Run(t.Context(), scope, p.ID, "login", connection.Query{Login: out.Login}, run); err != nil {
		t.Fatal(err)
	}
	if data, err := s.Credentials(scope, p.ID, p.AgentVersion); err == nil || data.Token != "" {
		t.Fatal("снимок до входа получил новый токен")
	}
	list, err := s.List(scope)
	if err != nil || len(list.Items) != 1 {
		t.Fatal("ошибка списка", err)
	}
	if data, err := s.Credentials(scope, p.ID, list.Items[0].AgentVersion); err != nil || data.Token != "новый токен" {
		t.Fatal("ошибка получения токена по новому согласию", err)
	}
}
