package acp

import (
	"encoding/json"
	"path"
	"strconv"
	"strings"
	"time"
)

// Передаём только публичные данные операции. Внутренние рассуждения, окружение,
// произвольные параметры инструментов и весь протокольный объект в WebView не уходят.
type attachment struct {
	Name    string `json:"name"`
	Format  string `json:"format"`
	Content string `json:"content"`
}

type operation struct {
	Delta      string      `json:"delta,omitempty"`
	Attachment *attachment `json:"attachment,omitempty"`
	Agent      string      `json:"agent,omitempty"`
	Model      string      `json:"model,omitempty"`
	Task       string      `json:"task,omitempty"`
	ID         string      `json:"id"`
	Kind       string      `json:"kind,omitempty"`
	Title      string      `json:"title,omitempty"`
	State      string      `json:"state,omitempty"`
	Output     string      `json:"output,omitempty"`
	ExitCode   *int        `json:"exitCode,omitempty"`
	Duration   *int64      `json:"duration,omitempty"`
	FileRead   bool        `json:"fileRead,omitempty"`
	Files      []fileEdit  `json:"files,omitempty"`
}

type fileEdit struct {
	Path   string `json:"path"`
	Action string `json:"action,omitempty"`
	Patch  string `json:"patch,omitempty"`
	Before string `json:"before,omitempty"`
	After  string `json:"after,omitempty"`
}

type codexEdit struct {
	Path, Diff string
	Kind       struct {
		Type string
		Move string `json:"move_path"`
	}
}
type codexItem struct {
	Path                                                                 string
	CommandActions                                                       []struct{ Type string }
	AgentPath, AgentThreadID, Model, Kind                                string
	AgentsStates                                                         map[string]struct{ Status, Message string }
	ID, Type, Text, Command, AggregatedOutput, Status, Query, Tool, Name string
	Changes                                                              []codexEdit
	ExitCode                                                             *int
	DurationMs                                                           *int64
}

func (item codexItem) operation() operation {
	op := operation{ID: item.ID, State: item.Status, ExitCode: item.ExitCode, Duration: item.DurationMs}
	switch item.Type {
	case "commandExecution":
		op.Kind, op.Title, op.Output = "execute", item.Command, item.AggregatedOutput
		// Только явно размеченное чтение. Составную команду с другими
		// действиями оставляем видимой, даже если она начинается с cat.
		op.FileRead = item.Status == "completed" && len(item.CommandActions) > 0
		for _, action := range item.CommandActions {
			if action.Type != "read" {
				op.FileRead = false
				break
			}
		}
	case "imageView":
		op.Kind, op.Title = "read", "Просмотр изображения · "+item.Path
	case "fileChange":
		op.Kind, op.Title = "edit", "Изменение файлов"
		for _, change := range item.Changes {
			path := change.Path
			if change.Kind.Move != "" {
				path = change.Kind.Move
			}
			op.Files = append(op.Files, fileEdit{Path: path, Action: change.Kind.Type, Patch: change.Diff})
		}
	case "webSearch":
		op.Kind, op.Title = "search", item.Query
	case "subAgentActivity":
		if item.AgentThreadID == "" {
			return operation{}
		}
		op.ID, op.Kind, op.Agent, op.Model = "agent:"+item.AgentThreadID, "subagent", item.AgentPath, item.Model
		op.State = item.Kind
		if op.State == "interacted" {
			op.State = "running"
		}
	case "mcpToolCall", "dynamicToolCall", "collabAgentToolCall":
		op.Kind, op.Title = "tool", item.Tool
		if op.Title == "" {
			op.Title = item.Name
		}
	default:
		return operation{}
	}
	return op
}

type acpTool struct {
	ToolCallID, Title, Status, Kind, Name string
	RawInput, RawOutput                   json.RawMessage
	Content                               json.RawMessage
}

func (t acpTool) operation() operation {
	op := operation{ID: t.ToolCallID, Kind: t.Kind, State: t.Status, Title: t.Title}
	if t.Name == "subagent" {
		op.Kind = "subagent"
	}
	var input struct {
		Command, Description, Agent string
		Subagent                    string `json:"subagent_type"`
	}
	if json.Unmarshal(t.RawInput, &input) == nil {
		if op.Kind == "subagent" && input.Agent != "" {
			op.Agent, op.Task = input.Agent, input.Description
		} else if input.Subagent != "" {
			op.Kind, op.Agent, op.Task = "subagent", input.Subagent, input.Description
		} else if t.Kind == "execute" && input.Command != "" {
			op.Title = input.Command
		}
	}
	// В OpenCode 2 завершение вызова subagent подтверждает только передачу
	// задания. Результат его выполнения приходит отдельным уведомлением.
	if op.Kind == "subagent" && t.backgroundChild() != "" {
		op.State = "dispatched"
	}
	var parts []struct {
		Type, Path, OldText, NewText string
		Content                      struct{ Type, Text string }
	}
	if json.Unmarshal(t.Content, &parts) == nil {
		var output []string
		for _, part := range parts {
			switch part.Type {
			case "diff":
				op.Files = append(op.Files, fileEdit{Path: part.Path, Action: "compare", Before: part.OldText, After: part.NewText})
			case "content":
				if part.Content.Type == "text" {
					output = append(output, part.Content.Text)
				}
			}
		}
		op.Output = strings.Join(output, "\n")
	}
	return op
}

// Ограничения на одну карточку и весь ход независимы от лимита текстового ответа.
// Обрезанные патчи не используем для подсчёта строк.
func (x *exchange) operation(op operation) {
	if op.ID == "" || x.omitted {
		return
	}
	if len(op.Output) > 64<<10 {
		op.Output = op.Output[:64<<10] + "\n… Вывод сокращён"
	}
	if len(op.Title) > 32<<10 {
		op.Title = op.Title[:32<<10] + "\n… Команда сокращена"
	}
	for i, file := range op.Files {
		if len(file.Patch)+len(file.Before)+len(file.After) > 128<<10 {
			op.Files[i] = fileEdit{Path: file.Path, Action: "large"}
		}
	}
	raw, _ := json.Marshal(op)
	x.operationBytes += len(raw)
	if x.operationBytes > 2<<20 {
		x.omitted = true
		x.update("operation", `{"id":"stroka:limit","kind":"notice","state":"limited","title":"Достигнут лимит данных операций. Дальше показан только ответ."}`)
		return
	}
	x.update("operation", string(raw))
}

// Вложение ACP существует только в ответе клиента. Его URI не открываем.
// Если клиент прислал ссылку без данных, оставляем явную ссылку в тексте.
func (x *exchange) messageContent(raw json.RawMessage) {
	var p struct {
		Type, Text, Name, URI, Data, MimeType string
		Resource                              struct {
			URI        string
			Text, Blob *string
		}
	}
	if json.Unmarshal(raw, &p) != nil {
		return
	}
	var file attachment
	switch p.Type {
	case "text":
		x.update("text", p.Text)
		return
	case "resource_link":
		x.operation(operation{ID: x.nextFileID(), Kind: "link", State: "completed", Title: p.Name, Output: p.URI})
		return
	case "resource":
		file.Name = path.Base(p.Resource.URI)
		if p.Resource.Blob != nil {
			file.Format, file.Content = "base64", *p.Resource.Blob
		} else if p.Resource.Text != nil {
			file.Format, file.Content = "text", *p.Resource.Text
		} else {
			return
		}
	case "image", "audio":
		ext := map[string]string{"image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "audio/mpeg": "mp3", "audio/wav": "wav"}[p.MimeType]
		if ext == "" {
			ext = "bin"
		}
		file = attachment{Name: "attachment." + ext, Format: "base64", Content: p.Data}
	default:
		return
	}
	if file.Name == "" || file.Name == "." || file.Name == "/" {
		file.Name = "attachment.bin"
	}
	x.operation(operation{ID: x.nextFileID(), Kind: "attachment", Title: file.Name, State: "completed", Attachment: &file})
}

func (x *exchange) nextFileID() string {
	x.fileNumber++
	return "stroka:file:" + strconv.Itoa(x.fileNumber)
}

// При длинном выводе передаём только новые порции. В конце команда обычно
// возвращает полный результат. Если его нет, отправляем оставшийся хвост.
type commandOutput struct {
	last    time.Time
	pending strings.Builder
	size    int
}

func (out *commandOutput) push(x *exchange, id, text string, final bool) {
	const limit = 64 << 10
	if out.size < limit {
		remaining := limit - out.size
		out.size += len(text)
		if len(text) > remaining {
			text = text[:remaining] + "\n… Вывод сокращён"
		}
		out.pending.WriteString(text)
	}
	if out.pending.Len() != 0 && (final || time.Since(out.last) > 100*time.Millisecond) {
		x.operation(operation{ID: id, Kind: "execute", Delta: out.pending.String()})
		out.pending.Reset()
		out.last = time.Now()
	}
}
