// Пакет connection описывает настройки подключения независимо от файлов и GUI.
package connection

type Profile struct {
	ID           string `json:"id" yaml:"id,omitempty"`
	Name         string `json:"name" yaml:"name"`
	Engine       string `json:"engine" yaml:"engine"`
	Driver       string `json:"driver" yaml:"driver,omitempty"`
	Host         string `json:"host" yaml:"host"`
	Port         int    `json:"port" yaml:"port,omitempty"`
	Database     string `json:"database" yaml:"database,omitempty"`
	AuthSource   string `json:"authSource,omitempty" yaml:"authSource,omitempty"`
	User         string `json:"user" yaml:"user,omitempty"`
	CA           string `json:"ca" yaml:"ca,omitempty"`
	TLS          bool   `json:"tls" yaml:"tls,omitempty"`
	Prompt       bool   `json:"prompt" yaml:"prompt,omitempty"`
	AllowAgents  bool   `json:"allowAgents" yaml:"allowAgents,omitempty"`
	AgentVersion string `json:"agentVersion,omitempty" yaml:"-"`
	SavePassword bool   `json:"savePassword" yaml:"savePassword,omitempty"`
	Password     string `json:"password,omitempty" yaml:"password,omitempty"`
}

const (
	DB    = "db"
	Kafka = "kafka"
	K8s   = "k8s"
)

func ValidKind(kind string) bool { return kind == DB || kind == Kafka || kind == K8s }

type Query struct {
	Login  *Profile `json:"login,omitempty"`
	Kind   string   `json:"kind"`
	Text   string   `json:"text"`
	Schema string   `json:"schema"`
	Table  string   `json:"table"`
}

type Result struct {
	Commands    []string   `json:"commands,omitempty"`
	Login       *Profile   `json:"login,omitempty"`
	Columns     []string   `json:"columns"`
	ColumnTypes []string   `json:"columnTypes,omitempty"`
	Rows        [][]string `json:"rows"`
	Truncated   bool       `json:"truncated"`
	Message     string     `json:"message"`
}

const MaxRows = 500
const MaxBytes = 2 << 20
