package domain

import "strings"

// CodeIndexPath принимает путь с разделителем /. Наблюдатель может смотреть
// из корня родительского Git-проекта, поэтому учитываем и вложенные корни.
func CodeIndexPath(path string) bool {
	const cache = ".stroka/index"
	return path == cache || strings.HasPrefix(path, cache+"/") ||
		strings.HasSuffix(path, "/"+cache) || strings.Contains(path, "/"+cache+"/")
}

// WorkspaceEntry хранит путь и выбранный при подключении тип без снимка дерева.
type WorkspaceEntry struct {
	Root  string `json:"root"`
	Plain bool   `json:"plain,omitempty"`
}

// Workspace описывает снимок диска; пути узлов относительны корню.
type WorkspaceNode struct {
	Path      string          `json:"path"`
	Name      string          `json:"name"`
	Directory bool            `json:"directory"`
	Children  []WorkspaceNode `json:"children,omitempty"`
	Expanded  bool            `json:"expanded,omitempty"`
	Blocked   bool            `json:"blocked,omitempty"`
	Warning   string          `json:"warning,omitempty"`
}
type Workspace struct {
	Warning string          `json:"warning,omitempty"`
	Root    string          `json:"root"`
	Plain   bool            `json:"plain"`
	Nodes   []WorkspaceNode `json:"nodes"`
	Trash   []TrashEntry    `json:"trash"`
}

// WorkspaceBatchResult связывает снимок после операции с числом обработанных
// путей по порядку. При частичном успехе Error относится к следующему пути.
type WorkspaceBatchResult struct {
	State Workspace `json:"state"`
	Done  int       `json:"done"`
	Error string    `json:"error"`
}

type TrashEntry struct {
	ID       string `json:"id"`
	Original string `json:"original"`
	Size     int64  `json:"size,omitempty"`
	Modified int64  `json:"modified,omitempty"`
}

// Digest отсутствует, когда совпадения посчитаны в открытой вкладке.
type WorkspaceMatch struct {
	Path   string `json:"path"`
	Count  int    `json:"count"`
	Offset int64  `json:"offset,omitempty"`
	Line   int    `json:"line,omitempty"`
	Digest string `json:"digest,omitempty"`
}
type WorkspaceSearchResult struct {
	Files   []WorkspaceMatch `json:"files"`
	Skipped int              `json:"skipped"`
}
