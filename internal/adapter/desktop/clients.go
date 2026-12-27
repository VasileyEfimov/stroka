package desktop

import (
	"context"
	"errors"
	"strings"
	"unicode"

	"github.com/wailsapp/wails/v2/pkg/runtime"
	"stroka/internal/domain/connection"
	db "stroka/internal/domain/database"
	"stroka/internal/usecase/connections"
	"stroka/internal/usecase/database"
)

type Clients struct {
	*connections.Service
	DB                database.Client
	Kafka, Kubernetes connections.Runner
	ReadExport        func(string) (string, error)
	WriteExport       func(string, string) error
}

func (a *App) ConfigureClients(clients Clients) { a.clients = clients }

func (c *Commands) ClientList(root, kind string) (connections.Listing, error) {
	return c.app.clients.List(connections.Scope{Root: root, Kind: kind})
}
func (c *Commands) ClientSave(root, kind string, p connection.Profile) (connection.Profile, error) {
	return c.app.clients.Save(connections.Scope{Root: root, Kind: kind}, p)
}
func (c *Commands) ClientDelete(root, kind, id string) error {
	return c.app.clients.Delete(connections.Scope{Root: root, Kind: kind}, id)
}
func (c *Commands) ClientCancel(root, kind, operation string) {
	c.app.clients.Cancel(connections.Scope{Root: root, Kind: kind}, operation)
}

func exportName(name, kind string) string {
	name = strings.Map(func(r rune) rune {
		if unicode.IsLetter(r) || unicode.IsDigit(r) || r == '-' || r == '_' {
			return r
		}
		return '_'
	}, name)
	if len([]rune(name)) > 50 {
		name = string([]rune(name)[:50])
	}
	return name + "." + kind + ".yml"
}

func (c *Commands) ClientTransfer(root, kind, action, id string) (*connection.Profile, error) {
	a := c.app
	scope := connections.Scope{Root: root, Kind: kind}
	filter := []runtime.FileFilter{{DisplayName: c.app.t("Подключение YAML"), Pattern: "*.yaml;*.yml"}}
	switch action {
	case "copy", "export":
		item, err := a.clients.Export(scope, id)
		if err != nil {
			return nil, err
		}
		if action == "copy" {
			return nil, runtime.ClipboardSetText(a.ctx, item.Text)
		}
		path, err := runtime.SaveFileDialog(a.ctx, runtime.SaveDialogOptions{Title: c.app.t("Экспорт подключения без пароля"), DefaultFilename: exportName(item.Name, kind), Filters: filter})
		if err != nil || path == "" {
			return nil, err
		}
		if err := a.clients.WriteExport(path, item.Text); err != nil {
			return nil, err
		}
		return &connection.Profile{ID: id, Name: item.Name}, nil
	case "paste", "import":
		var text string
		var err error
		if action == "paste" {
			text, err = runtime.ClipboardGetText(a.ctx)
		} else {
			var path string
			path, err = runtime.OpenFileDialog(a.ctx, runtime.OpenDialogOptions{Title: c.app.t("Импорт подключения"), Filters: filter, ShowHiddenFiles: true})
			if err != nil || path == "" {
				return nil, err
			}
			text, err = a.clients.ReadExport(path)
		}
		if err != nil {
			return nil, err
		}
		p, err := a.clients.Import(scope, text)
		if err != nil {
			return nil, err
		}
		return &p, nil
	}
	return nil, errors.New(c.app.t("неизвестный способ переноса"))
}

// Передаём ход конкретной операции в её вкладку. Для быстрых ответов
// сохраняем последние команды и в результате, если событие придёт позже.
func (c *Commands) runClient(root, kind, id, operation string, q connection.Query, run connections.Runner) (connection.Result, error) {
	a := c.app
	var commands []string
	ctx := connection.WithReporter(a.ctx, func(text string) {
		if len(text) > 4096 {
			text = string([]rune(text)[:1024]) + "…"
		}
		if len(commands) > 0 && commands[len(commands)-1] == text {
			return
		}
		commands = append(commands, text)
		if len(commands) > 8 {
			commands = commands[1:]
		}
		runtime.EventsEmit(a.ctx, "client-command", kind, operation, text)
	})
	// До входа в клиент сервис ещё может вернуть форму пароля.
	// Учитываем итог после проверки отмены, даже если драйвер успел вернуть строки.
	var finish func(int, error)
	if a.diagnostics != nil && run != nil {
		client := run
		run = func(ctx context.Context, p connection.Profile, q connection.Query) (connection.Result, error) {
			finish = a.diagnostics.ClientStarted(p.Engine)
			return client(ctx, p, q)
		}
	}
	result, err := a.clients.Run(ctx, connections.Scope{Root: root, Kind: kind}, id, operation, q, run)
	if finish != nil {
		finish(len(result.Rows), err)
	}
	result.Commands = commands
	return result, err
}

func (c *Commands) DatabaseRun(root, id, operation string, q connection.Query) (connection.Result, error) {
	return c.runClient(root, connection.DB, id, operation, q, c.app.clients.DB.Run)
}
func (c *Commands) KafkaRun(root, id, operation string, q connection.Query) (connection.Result, error) {
	return c.runClient(root, connection.Kafka, id, operation, q, c.app.clients.Kafka)
}
func (c *Commands) KubernetesRun(root, id, operation string, q connection.Query) (connection.Result, error) {
	return c.runClient(root, connection.K8s, id, operation, q, c.app.clients.Kubernetes)
}

func (c *Commands) ClientCredentials(root, kind, id, version string) (connections.Credentials, error) {
	return c.app.clients.Credentials(connections.Scope{Root: root, Kind: kind}, id, version)
}

func (c *Commands) DatabaseTableSQL(engine, schema, table string) (string, error) {
	return c.app.clients.DB.TableSQL(engine, schema, table)
}

func (c *Commands) DatabasePrepare(engine, text string) (db.Prepared, error) {
	return c.app.clients.DB.Prepare(engine, text)
}
