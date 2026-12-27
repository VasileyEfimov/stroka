package domain

// SessionState хранит только пути открытых файлов и выбор активного файла.
// Содержимое документов, включая несохранённые изменения, на диск не записывается.
type SessionState struct {
	Workspaces map[string]WorkspaceTabs `json:"workspaces,omitempty"`
	Paths      []string                 `json:"paths"`
	ActivePath string                   `json:"activePath"`
}

// WorkspaceTabs содержит только порядок файлов и выбор в одном пространстве.
type WorkspaceTabs struct {
	Paths      []string `json:"paths"`
	ActivePath string   `json:"activePath"`
}
