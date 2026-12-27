package domain

// GitLogQuery задаёт фильтры, но не допускает произвольной командной строки.
// Границы дат передаются в секундах Unix по местному времени интерфейса.
type GitLogQuery struct {
	File      string `json:"file"`
	Root      string `json:"root"`
	Ref       string `json:"ref"`
	Text      string `json:"text"`
	Author    string `json:"author"`
	Path      string `json:"path"`
	Since     int64  `json:"since"`
	Until     int64  `json:"until"`
	Regex     bool   `json:"regex"`
	MatchCase bool   `json:"matchCase"`
	Offset    int    `json:"offset"`
	Version   string `json:"version"`
}

type GitLogEntry struct {
	Hash    string   `json:"hash"`
	Parents []string `json:"parents"`
	Subject string   `json:"subject"`
	Author  string   `json:"author"`
	Email   string   `json:"email"`
	Time    int64    `json:"time"`
}

type GitLogPage struct {
	Entries []GitLogEntry `json:"entries"`
	More    bool          `json:"more"`
	Head    string        `json:"head"`
	Branch  string        `json:"branch"`
	Refs    []GitRef      `json:"refs,omitempty"`
	Version string        `json:"version"`
	Ahead   int           `json:"ahead"`
	Behind  int           `json:"behind"`
}

type GitLogFile struct {
	Status string `json:"status"`
	Path   string `json:"path"`
	Old    string `json:"old,omitempty"`
}

type GitLogDetail struct {
	Message  string       `json:"message"`
	Files    []GitLogFile `json:"files"`
	Branches []string     `json:"branches"`
}

type GitConsoleEntry struct {
	ID        int64  `json:"id"`
	Time      int64  `json:"time"`
	Directory string `json:"directory"`
	Command   string `json:"command"`
	Output    string `json:"output,omitempty"`
	Error     string `json:"error,omitempty"`
	Done      bool   `json:"done"`
	Exit      int    `json:"exit"`
}
