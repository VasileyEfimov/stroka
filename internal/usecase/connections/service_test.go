package connections_test

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"stroka/internal/domain/connection"
	"stroka/internal/infrastructure/profiles"
	"stroka/internal/usecase/connections"
)

func TestTransfer(t *testing.T) {
	for _, kind := range []string{"db", "kafka", "k8s"} {
		t.Run(kind, func(t *testing.T) {
			a := connections.Scope{Root: t.TempDir(), Kind: kind}
			b := connections.Scope{Root: t.TempDir(), Kind: kind}
			current := a.Root
			s := connections.New(profiles.Store{}, func(root string) bool { return root == current })
			p := connection.Profile{Name: "Основной", Engine: kind, Host: "localhost", Port: 443, TLS: true, User: "user", Password: "секрет", SavePassword: true}
			if kind == "db" {
				p.Engine = "postgres"
				p.Driver = "go"
			}
			saved, err := s.Save(a, p)
			if err != nil || saved.Password != "" || saved.ID == "" {
				t.Fatal(saved, err)
			}
			if _, err = s.Save(a, p); err == nil {
				t.Fatal("дубликат")
			}
			list, err := s.List(a)
			if err != nil || list.Warning != "" || len(list.Items) != 1 || list.Items[0] != saved {
				t.Fatal(list, err)
			}
			transfer, err := s.Export(a, saved.ID)
			text := transfer.Text
			if err != nil || strings.Contains(text, "секрет") || strings.Contains(text, saved.ID) {
				t.Fatal(text, err)
			}
			current = b.Root
			if _, err := s.List(a); err == nil {
				t.Fatal("устаревшая команда")
			}
			if err := s.Delete(a, saved.ID); err == nil {
				t.Fatal("удалено подключение старого пространства")
			}
			for i := range 2 {
				copy, err := s.Import(b, text+"password: secret\nsavePassword: true\n")
				if err != nil || copy.SavePassword || copy.Password != "" || copy.ID == saved.ID || copy.Driver != saved.Driver || (i == 1 && copy.Name == saved.Name) {
					t.Fatal(copy, err)
				}
			}
			current = a.Root
			if got, _ := s.List(a); len(got.Items) != 1 || got.Items[0] != saved {
				t.Fatal("повреждён исходный профиль")
			}
		})
	}
}

func TestSessionPasswords(t *testing.T) {
	a := connections.Scope{Root: t.TempDir(), Kind: "db"}
	store := profiles.Store{}
	s := connections.New(store, func(string) bool { return true })
	p := connection.Profile{Name: "Клиент", Engine: "redis", Driver: "go", Host: "localhost", Port: 6379, Password: "тестовый"}
	saved, err := s.Save(a, p)
	if err != nil {
		t.Fatal(err)
	}
	run := func(want string) {
		t.Helper()
		_, err = s.Run(t.Context(), a, saved.ID, "1", connection.Query{}, func(ctx context.Context, p connection.Profile, q connection.Query) (connection.Result, error) {
			if p.Password != want {
				t.Error("неверный пароль")
			}
			return connection.Result{}, errors.New("ответ " + p.Password)
		})
		if err == nil || strings.Contains(err.Error(), p.Password) {
			t.Fatal(err)
		}
	}
	run(p.Password)
	saved.Host = "example.org"
	if err = store.Put(a.Root, a.Kind, saved); err != nil {
		t.Fatal(err)
	}
	expectPrompt(t, s, a, saved.ID)
	saved.Password = "новый"
	saved.SavePassword = true
	saved, err = s.Save(a, saved)
	if err != nil {
		t.Fatal(err)
	}
	saved.Name = "Копия"
	if _, err = s.Save(a, saved); err != nil {
		t.Fatal(err)
	}
	run("новый")
	saved.SavePassword = false
	if _, err = s.Save(a, saved); err != nil {
		t.Fatal(err)
	}
	expectPrompt(t, s, a, saved.ID)
}

func TestCancellationScope(t *testing.T) {
	s := connections.New(profiles.Store{}, func(string) bool { return true })
	a := connections.Scope{Root: t.TempDir(), Kind: "db"}
	p, err := s.Save(a, connection.Profile{Name: "test", Driver: "go", Engine: "postgres", Host: "localhost", Port: 5432})
	if err != nil {
		t.Fatal(err)
	}
	started := make(chan string, 2)
	stopped := make(chan string, 2)
	f := func(ctx context.Context, _ connection.Profile, q connection.Query) (connection.Result, error) {
		started <- q.Text
		<-ctx.Done()
		return connection.Result{}, ctx.Err()
	}
	for _, id := range []string{"first", "second"} {
		go func() {
			_, err := s.Run(t.Context(), a, p.ID, id, connection.Query{Text: id}, f)
			if !errors.Is(err, context.Canceled) {
				t.Error(err)
			}
			stopped <- id
		}()
	}
	wait := func(ch chan string) string {
		select {
		case id := <-ch:
			return id
		case <-time.After(3 * time.Second):
			t.Fatal("таймаут")
			return ""
		}
	}
	wait(started)
	wait(started)
	s.Cancel(connections.Scope{Root: a.Root, Kind: "k8s"}, "second")
	s.Cancel(a, "first")
	if id := wait(stopped); id != "first" {
		t.Fatal(id)
	}
	s.Shutdown()
	if id := wait(stopped); id != "second" {
		t.Fatal(id)
	}
	if _, err = s.Run(t.Context(), a, p.ID, "new", connection.Query{}, f); err == nil {
		t.Fatal("операция после закрытия")
	}
}

func expectPrompt(t *testing.T, s *connections.Service, scope connections.Scope, id string) {
	t.Helper()
	runner := func(ctx context.Context, p connection.Profile, q connection.Query) (connection.Result, error) {
		if p.Password != "один раз" || q.Login != nil {
			t.Fatal("неверный пароль")
		}
		return connection.Result{}, nil
	}
	query := connection.Query{}
	out, err := s.Run(t.Context(), scope, id, "prompt", query, runner)
	if err != nil || out.Login == nil || out.Login.Password != "" {
		t.Fatal("нет запроса пароля", err)
	}
	query.Login = out.Login
	query.Login.Password = "один раз"
	if result, err := s.Run(t.Context(), scope, id, "prompt", query, runner); err != nil || result.Login != nil {
		t.Fatal(err)
	}
}

func TestAgentAccessPerConnection(t *testing.T) {
	for _, kind := range []string{"db", "k8s", "kafka"} {
		t.Run(kind, func(t *testing.T) {
			a := connections.Scope{Root: t.TempDir(), Kind: kind}
			s := connections.New(profiles.Store{}, func(string) bool { return true })
			p := connection.Profile{Name: "Основной", Host: "localhost", Port: 443, Engine: kind, TLS: true, Password: "тест", User: "reader", SavePassword: true}
			if kind == "db" {
				p.Engine = "postgres"
				p.Driver = "go"
			}
			if kind == "k8s" {
				p.User = ""
				p.SavePassword = false
			}
			p, err := s.Save(a, p)
			if err != nil {
				t.Fatal(err)
			}
			if _, err = s.Credentials(a, p.ID, p.AgentVersion); err == nil {
				t.Fatal("доступ без разрешения")
			}
			p.AllowAgents = true
			p.Name = "Новое имя"
			p, err = s.Save(a, p)
			if err != nil {
				t.Fatal(err)
			}
			data, err := s.Credentials(a, p.ID, p.AgentVersion)
			if err != nil || data.Password+data.Token != "тест" || (kind == "k8s") != (data.Token != "") {
				t.Fatal("неверные данные доступа", err)
			}
			text, err := s.Export(a, p.ID)
			if err != nil || strings.Contains(text.Text, "allowAgents") || strings.Contains(text.Text, "тест") {
				t.Fatal("утечка при экспорте")
			}
			copied, err := s.Import(a, text.Text+"allowAgents: true\n")
			if err != nil || copied.AllowAgents {
				t.Fatal("разрешение из файла", err)
			}
			if _, err = s.Credentials(a, copied.ID, copied.AgentVersion); err == nil {
				t.Fatal("доступ у копии")
			}
			p.AllowAgents = false
			if _, err = s.Save(a, p); err != nil {
				t.Fatal(err)
			}
			if _, err = s.Credentials(a, p.ID, p.AgentVersion); err == nil {
				t.Fatal("доступ после отзыва")
			}
		})
	}
}
