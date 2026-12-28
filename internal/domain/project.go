package domain

// ProjectScope описывает одну подписку, общую для пространства и его вкладок.
type ProjectScope struct {
	ID    int      `json:"id"`
	Path  string   `json:"path"`
	Roots []string `json:"roots"`
}

// ProjectEvent ограничивает сверку затронутыми деревьями и открытыми файлами.
// При потере событий или слишком большой пачке нужна полная сверка подписки.
type ProjectEvent struct {
	// Дополнительное уточнение для индекса остаётся внутри процесса.
	Directories []string     `json:"-"`
	Refs        []string     `json:"refs,omitempty"`
	Scope       ProjectScope `json:"scope"`
	Changed     []string     `json:"changed"`
	Files       []string     `json:"files"`
	Removed     []string     `json:"removed,omitempty"`
	Tree        bool         `json:"tree"`
	Full        bool         `json:"full"`
}

type GitSnapshot struct {
	Info    GitInfo     `json:"info"`
	Changes []GitChange `json:"changes"`
}
