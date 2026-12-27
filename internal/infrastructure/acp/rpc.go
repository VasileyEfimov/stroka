package acp

import (
	"context"
	"encoding/json"
	"errors"
	"net/url"
	"strconv"
	"strings"
	"stroka/internal/usecase/agents"
	"time"
)

type object = map[string]any
type message struct {
	ID             json.RawMessage
	Method         string
	Params, Result json.RawMessage
	Error          *struct {
		Code    int
		Message string
	}
}

// Один читатель разбирает ответ основного запроса, подтверждения уточнений,
// фрагменты текста, события входа и встречные запросы разрешений.
type exchange struct {
	in        *incoming
	taskCalls map[string]bool
	*client
	fileNumber, operationBytes int
	omitted                    bool
	update                     func(kind, text string)
	ask                        agents.Ask
	notify                     func(message) (bool, error)
}

var errAuth = agents.ErrLogin
var errNoMethod = errors.New("Клиент не поддерживает эту команду. Проверьте версию CLI")
var errInvalidRequest = errors.New("Клиент отклонил запрос (-32600)")
var errInvalidParams = errors.New("Клиент отклонил параметры (-32602)")
var errProtocol = errors.New("Неожиданный ответ клиента. Проверьте версию CLI")

func (x *exchange) call(method string, params object, result any) error {
	if x.stream != nil && x.in == nil {
		defer x.stream.begin(x, method, params)()
	}
	x.seq++
	id := strconv.Itoa(x.seq)
	// Читатель stdout может уже ждать байты следующего события. Объявляем
	// ID до записи в канал, снимаем при любом исходе RPC.
	if x.agent == "codex" {
		switch method {
		case "thread/turns/list", "thread/resume", "thread/read", "thread/list":
			x.historyRequest.Store(int64(x.seq))
			defer x.historyRequest.Store(0)
		}
	}
	if err := x.send(object{"jsonrpc": "2.0", "id": x.seq, "method": method, "params": params}); err != nil {
		return err
	}
	return x.read(id, result)
}

func (x *exchange) read(id string, result any) error {
	for {
		var msg message
		if x.in != nil {
			select {
			case msg = <-x.in.messages:
			case <-x.stream.stopped:
				return x.stream.err
			}
		} else {
			var err error
			if msg, err = x.receive(); err != nil {
				return err
			}
		}
		if x.acceptSteer(msg) {
			continue
		}
		if msg.Method != "" {
			x.observe(msg)
			if len(msg.ID) > 0 {
				if err := x.reply(msg); err != nil {
					return err
				}
			} else if x.notify != nil {
				done, err := x.notify(msg)
				if err != nil || done && id == "" {
					return err
				}
			}
			continue
		}
		if string(msg.ID) != id || id == "" {
			continue
		}
		if msg.Error != nil {
			if x.agent != "codex" && msg.Error.Code == -32000 || msg.Error.Code == 401 || strings.Contains(strings.ToLower(msg.Error.Message), "unauthorized") {
				return errAuth
			}
			if msg.Error.Code == -32601 {
				return errNoMethod
			}
			if msg.Error.Code == -32602 {
				return errInvalidParams
			}
			if msg.Error.Code == -32600 {
				return errInvalidRequest
			}
			// В сообщении стороннего провайдера могут быть фрагменты ключа.
			return errors.New("Ошибка клиента (" + strconv.Itoa(msg.Error.Code) + "). Проверьте версию CLI, вход и доступ к модели")
		}
		if result != nil && json.Unmarshal(msg.Result, result) != nil {
			return errProtocol
		}
		return nil
	}
}

func (x *exchange) initialize() error {
	if x.initialized {
		return nil
	}
	x.initialized = true
	x.options = make(map[string][]configOption)
	x.usage = make(map[string]*agents.Usage)
	x.codexSettings = make(map[string]*codexConfig)
	x.listed = make(map[string]bool)
	x.loaded = make(map[string]bool)

	info := object{"name": "stroka", "title": "Stroka", "version": x.version}
	if x.agent == "codex" {
		if err := x.call("initialize", object{"clientInfo": info, "capabilities": object{"experimentalApi": true}}, nil); err != nil {
			return err
		}
		x.canRename, x.canDelete = true, true
		return x.send(object{"jsonrpc": "2.0", "method": "initialized", "params": object{}})
	}
	var hello struct {
		AgentInfo         struct{ Version string }
		AgentCapabilities struct{ SessionCapabilities struct{ Delete *struct{} } }
	}
	capabilities := object{}
	if x.openCode() {
		capabilities["_meta"] = object{"opencode/child-session-updates": true}
	}
	if err := x.call("initialize", object{"protocolVersion": 1, "clientCapabilities": capabilities, "clientInfo": info}, &hello); err != nil {
		return err
	}
	x.canDelete = hello.AgentCapabilities.SessionCapabilities.Delete != nil
	// В ACP нет общего метода переименования. Qwen реализует расширение,
	// у OpenCode 2 есть команда api, у OpenCode 1 только session delete.
	if x.openCode() {
		x.canRename = strings.HasPrefix(hello.AgentInfo.Version, "2.") && directProgram(x.executable)
		x.legacyHandoff = hello.AgentInfo.Version == "2.5.1"
		x.legacyDelete = !x.canDelete && strings.HasPrefix(hello.AgentInfo.Version, "1.")
		x.canDelete = x.canDelete || x.legacyDelete
	} else if x.agent == "qwen" {
		x.canRename = true
		x.legacyDelete = !x.canDelete
		x.canDelete = true
	}
	return nil
}

func (x *exchange) link(raw, host string) error {
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.User != nil || u.Host != host || len(raw) > 16384 {
		return errors.New("Клиент вернул неизвестный адрес авторизации")
	}
	x.update("auth", raw)
	return nil
}

func (c *client) Login(ctx context.Context, update func(string, string)) error {
	x := exchange{client: c, update: update}
	timer := time.AfterFunc(10*time.Minute, c.Close)
	defer timer.Stop()
	if err := x.initialize(); err != nil {
		return err
	}
	if c.agent == "codex" {
		var login struct{ LoginID, AuthURL string }
		if err := x.call("account/login/start", object{"type": "chatgpt"}, &login); err != nil {
			return err
		}
		if login.LoginID == "" {
			return errProtocol
		}
		if err := x.link(login.AuthURL, "auth.openai.com"); err != nil {
			return err
		}
		x.notify = func(msg message) (bool, error) {
			var p struct {
				LoginID string
				Success bool
			}
			if msg.Method != "account/login/completed" || json.Unmarshal(msg.Params, &p) != nil || p.LoginID != login.LoginID {
				return false, nil
			}
			if !p.Success {
				return false, errors.New("Codex не подтвердил вход. Запросите новую ссылку")
			}
			return true, nil
		}
		if err := x.read("", nil); err != nil {
			return err
		}
	} else if c.agent == "qwen" && !c.withKey {
		x.notify = func(msg message) (bool, error) {
			if msg.Method == "_authenticate/update" || msg.Method == "authenticate/update" {
				var p struct {
					Meta struct{ AuthURI string } `json:"_meta"`
				}
				if json.Unmarshal(msg.Params, &p) != nil {
					return false, errProtocol
				}
				return false, x.link(p.Meta.AuthURI, "chat.qwen.ai")
			}
			return false, nil
		}
		if err := x.call("authenticate", object{"methodId": "qwen-oauth"}, nil); err != nil {
			return errors.New("Не удалось войти в Qwen. Проверьте сеть и подписку либо используйте API-ключ")
		}
	}
	x.notify = nil
	if err := x.newSession(); err != nil {
		return err
	}
	x.prepared = x.session
	return nil
}

func (x *exchange) newSession() error {
	if x.agent == "codex" {
		var account struct {
			Account            *struct{ Type string }
			RequiresOpenaiAuth bool
		}
		if err := x.call("account/read", object{"refreshToken": false}, &account); err != nil {
			return err
		}
		if account.Account == nil && account.RequiresOpenaiAuth {
			return errAuth
		}
		params := object{"cwd": x.root}
		if cfg := x.codexSettings[""]; cfg != nil && cfg.autoReview && account.Account != nil && account.Account.Type == "chatgpt" && x.allowsAutoReview() {
			params["approvalsReviewer"] = "auto_review"
		}
		var data struct{ Thread struct{ ID string } }
		err := x.call("thread/start", params, &data)
		// Старый сервер может отклонить новый вариант. Повторяем только
		// явно отклонённое создание чата, до отправки сообщения.
		if params["approvalsReviewer"] != nil && (errors.Is(err, errInvalidRequest) || errors.Is(err, errInvalidParams)) {
			err = x.call("thread/start", object{"cwd": x.root}, &data)
		}
		if err != nil {
			return err
		}
		x.session = data.Thread.ID
	} else {
		var data struct {
			SessionID     string
			ConfigOptions []configOption
		}
		if err := x.call("session/new", object{"cwd": x.root, "mcpServers": []string{}}, &data); err != nil {
			return err
		}
		x.session = data.SessionID
		if x.session == "" {
			return errProtocol
		}
		if err := x.selectModel(data.ConfigOptions); err != nil {
			return err
		}
		if x.agent == "qwen" {
			x.preferAutoMode()
		}
	}
	if x.session == "" {
		return errProtocol
	}
	return nil
}

func (x *exchange) selectModel(options []configOption) error {
	x.options[x.session] = options
	if x.agent == "deepseek" {
		model := deepSeek(options)
		if model == "" {
			return errors.New("Подключите провайдера DeepSeek в OpenCode командой /connect")
		}
		var selection struct{ ConfigOptions []configOption }
		if err := x.call("session/set_config_option", object{"sessionId": x.session, "configId": "model", "value": model}, &selection); err != nil {
			return err
		}
		for _, cfg := range selection.ConfigOptions {
			if cfg.ID == "model" && cfg.CurrentValue == model {
				x.options[x.session] = selection.ConfigOptions
				return nil
			}
		}
		return errors.New("OpenCode не подтвердил выбор модели DeepSeek")
	}
	return nil
}

type configOption struct {
	ID, Name, Category string
	CurrentValue       any
	Options            []configChoice
}

func deepSeek(options []configOption) string {
	for _, cfg := range options {
		if cfg.ID != "model" {
			continue
		}
		if s, ok := cfg.CurrentValue.(string); ok && strings.HasPrefix(s, "deepseek/") {
			return s
		}
		for _, o := range cfg.Options {
			if strings.HasPrefix(o.Value, "deepseek/") {
				return o.Value
			}
		}
	}
	return ""
}
