package connections_test

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"stroka/internal/domain/connection"
	"stroka/internal/infrastructure/profiles"
	"stroka/internal/usecase/connections"
)

func TestListingSkipsBrokenProfile(t *testing.T) {
	scope := connections.Scope{Root: t.TempDir(), Kind: connection.DB}
	service := connections.New(profiles.Store{}, func(string) bool { return true })
	dir := filepath.Join(scope.Root, ".stroka", ".db")
	if err := os.MkdirAll(dir, 0700); err != nil {
		t.Fatal(err)
	}
	name := strings.Repeat("a", 32) + ".yml"
	broken := "password: [секрет"
	path := filepath.Join(dir, name)
	if err := os.WriteFile(path, []byte(broken), 0600); err != nil {
		t.Fatal(err)
	}
	list, err := service.List(scope)
	if err != nil || len(list.Items) != 0 || !strings.Contains(list.Warning, name) || strings.Contains(list.Warning, "секрет") {
		t.Fatal("ожидалось предупреждение без содержимого YAML", err)
	}
	p := connection.Profile{Name: "Тест", Engine: "redis", Driver: "go", Host: "localhost", Port: 6379, Password: "пароль", SavePassword: true}
	saved, err := service.Save(scope, p)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := service.Save(scope, p); err == nil {
		t.Fatal("не замечено повторяющееся имя")
	}
	saved.Name = "Сервер"
	if _, err := service.Save(scope, saved); err != nil {
		t.Fatal(err)
	}
	export, err := service.Export(scope, saved.ID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := service.Import(scope, export.Text); err != nil {
		t.Fatal(err)
	}
	list, err = service.List(scope)
	if err != nil || len(list.Items) != 2 || list.Items[0] != saved || list.Items[1].Name != "Сервер (2)" || list.Warning == "" {
		t.Fatal("не удалось отредактировать и скопировать исправное подключение", err)
	}
	if data, err := os.ReadFile(path); err != nil || string(data) != broken {
		t.Fatal("изменён повреждённый профиль", err)
	}
}

func TestListingDirectoryFailure(t *testing.T) {
	scope := connections.Scope{Root: t.TempDir(), Kind: connection.DB}
	service := connections.New(profiles.Store{}, func(string) bool { return true })
	if err := os.WriteFile(filepath.Join(scope.Root, ".stroka"), nil, 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := service.List(scope); err == nil {
		t.Fatal("ошибка каталога принята за предупреждение об отдельном профиле")
	}
}
