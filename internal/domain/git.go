package domain

// GitInfo описывает рабочее дерево именно открытого файла, включая linked worktree.
type GitInfo struct {
	CanAbortMerge bool      `json:"canAbortMerge,omitempty"`
	Conflicts     []string  `json:"conflicts,omitempty"`
	Merge         *GitMerge `json:"merge,omitempty"`
	Dirty         bool      `json:"dirty"`
	Root          string    `json:"root"`
	Name          string    `json:"name"`
	Branch        string    `json:"branch"`
	Head          string    `json:"head"`
	Refs          []GitRef  `json:"refs,omitempty"`
	Remotes       []string  `json:"remotes,omitempty"`
}

// GitWorkspaceMenu относится к выбранному узлу дерева, независимо от вкладки.
// Added означает, что в индексе есть новые пути в пределах этого узла.
// Untracked относится только к файлу, который Git ещё не отслеживает и не игнорирует.
type GitWorkspaceMenu struct {
	Root      string `json:"root"`
	Init      bool   `json:"init"`
	Added     bool   `json:"added"`
	Untracked bool   `json:"untracked"`
}

// GitWorkspaceGroup хранит номера файлов в исходном выделении (с нуля).
// Списки независимы, например новый файл можно добавить в Git или игнорировать.
type GitWorkspaceGroup struct {
	Root      string `json:"root"`
	Untracked []int  `json:"untracked"`
	Added     []int  `json:"added"`
	Ignore    []int  `json:"ignore"`
	Modified  []int  `json:"modified"`
}

// GitLineBase различает пустой файл в HEAD и новый файл без истории.
type GitLineBase struct {
	Text   string `json:"text"`
	InHead bool   `json:"inHead"`
}

type GitRef struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Kind     string `json:"kind"`
	Hash     string `json:"hash"`
	Time     int64  `json:"time"`
	Author   string `json:"author"`
	Subject  string `json:"subject"`
	Upstream string `json:"upstream,omitempty"`
	Remote   string `json:"remote,omitempty"`
}

// GitMerge описывает подготовленные изменения и нерешённые конфликты.
type GitMerge struct {
	Token   string      `json:"token"`
	Changes []GitChange `json:"changes"`
}

type GitChange struct {
	Version string `json:"version,omitempty"`
	Path    string `json:"path"`
	Status  string `json:"status"`
}

// GitRequest содержит данные одной формы. Текст команды из интерфейса не принимается.
type GitRequest struct {
	Versions   map[string]string `json:"versions,omitempty"`
	Background bool              `json:"background,omitempty"`
	Result     *string           `json:"result,omitempty"`
	Remove     bool              `json:"remove,omitempty"`
	Token      string            `json:"token"`
	Action     string            `json:"action"`
	Strategy   string            `json:"strategy,omitempty"`
	File       string            `json:"file"`
	Root       string            `json:"root"`
	Branch     string            `json:"branch"`
	Head       string            `json:"head"`
	Ref        string            `json:"ref"`
	Hash       string            `json:"hash"`
	Name       string            `json:"name"`
	Remote     string            `json:"remote"`
	Message    string            `json:"message"`
	Paths      []string          `json:"paths"`
	Source     string            `json:"source"`
	Parent     string            `json:"parent"`
	Track      bool              `json:"track"`
	Confirm    bool              `json:"confirm"`
}

// GitConflict сохраняет разницу между отсутствующей версией и пустым файлом.
type GitConflict struct {
	Token    string  `json:"token"`
	Base     *string `json:"base"`
	Left     *string `json:"left"`
	Right    *string `json:"right"`
	Disk     string  `json:"disk"`
	Incoming string  `json:"incoming"`
}

// GitRevision относится к пути файла в конкретном коммите, в том числе до переименования.
type GitRevision struct {
	Hash    string `json:"hash"`
	Author  string `json:"author"`
	Time    int64  `json:"time"`
	Subject string `json:"subject"`
	Path    string `json:"path"`
}

type GitHistory struct {
	Entries []GitRevision `json:"entries"`
	More    bool          `json:"more"`
}

// GitAttribution описывает непрерывный отрезок строк HEAD, начиная с единицы.
type GitAttribution struct {
	Start   int    `json:"start"`
	Count   int    `json:"count"`
	Hash    string `json:"hash"`
	Author  string `json:"author"`
	Login   string `json:"login"`
	Time    int64  `json:"time"`
	Subject string `json:"subject"`
}
