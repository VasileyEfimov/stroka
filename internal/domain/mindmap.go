package domain

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"math"
	"unicode/utf8"
)

// Пустой файл — новый холст. Остальные документы имеют строгую версию:
// неизвестные поля отклоняются, чтобы редактор не потерял чужие данные при записи.
const EmptyMindmap = `{"type":"stroka-mindmap","version":1,"nodes":[],"edges":[]}`

type Mindmap struct {
	Type    string        `json:"type"`
	Version int           `json:"version"`
	Nodes   []MindmapNode `json:"nodes"`
	Edges   []MindmapEdge `json:"edges"`
}
type MindmapNode struct {
	ID       string   `json:"id"`
	X        *float64 `json:"x"`
	Y        *float64 `json:"y"`
	Text     string   `json:"text"`
	Children []string `json:"children"`
}
type MindmapEdge struct {
	ID   string `json:"id"`
	From string `json:"from"`
	To   string `json:"to"`
}

func ValidateMindmap(data []byte) error {
	invalid := errors.New("повреждена майнд-карта или версия формата не поддерживается")
	if len(data) == 0 {
		return nil
	}
	if !utf8.Valid(data) {
		return invalid
	}
	if len(data) > 4*1024*1024 {
		return errors.New("майнд-карта превышает 4 MiB")
	}
	var value Mindmap
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&value) != nil || decoder.Decode(new(any)) != io.EOF || value.Type != "stroka-mindmap" || value.Version != 1 || value.Nodes == nil || value.Edges == nil || len(value.Nodes) > 1000 || len(value.Edges) > 4000 {
		return invalid
	}
	// Проверяем наличие полей отдельно: encoding/json принимает null для строк
	// и отсутствующее поле как нулевое значение, а формат не допускает такую потерю.
	var raw struct {
		Nodes []map[string]json.RawMessage `json:"nodes"`
		Edges []map[string]json.RawMessage `json:"edges"`
	}
	if json.Unmarshal(data, &raw) != nil {
		return invalid
	}
	fields := func(row map[string]json.RawMessage, names ...string) bool {
		if len(row) != len(names) {
			return false
		}
		for _, name := range names {
			v, ok := row[name]
			if !ok || bytes.Equal(bytes.TrimSpace(v), []byte("null")) {
				return false
			}
		}
		return true
	}
	var root map[string]json.RawMessage
	if json.Unmarshal(data, &root) != nil || !fields(root, "type", "version", "nodes", "edges") {
		return invalid
	}
	for _, row := range raw.Nodes {
		if !fields(row, "id", "x", "y", "text", "children") {
			return invalid
		}
		var children []json.RawMessage
		if json.Unmarshal(row["children"], &children) != nil {
			return invalid
		}
		for _, text := range children {
			if bytes.Equal(bytes.TrimSpace(text), []byte("null")) {
				return invalid
			}
		}
	}
	for _, row := range raw.Edges {
		if !fields(row, "id", "from", "to") {
			return invalid
		}
	}
	nodes := map[string]bool{}
	ids := map[string]bool{}
	pairs := map[[2]string]bool{}
	validID := func(id string) bool { return len(id) > 0 && len(id) <= 100 }
	coordinate := func(v *float64) bool {
		return v != nil && !math.IsNaN(*v) && !math.IsInf(*v, 0) && *v >= 0 && *v <= 20000
	}
	childrenCount := 0
	for _, node := range value.Nodes {
		if !validID(node.ID) || ids[node.ID] || !coordinate(node.X) || !coordinate(node.Y) || len(node.Text) > 100000 || node.Children == nil || len(node.Children) > 100 {
			return invalid
		}
		childrenCount += len(node.Children)
		if childrenCount > 4000 {
			return invalid
		}
		for _, text := range node.Children {
			if len(text) > 100000 {
				return invalid
			}
		}
		nodes[node.ID] = true
		ids[node.ID] = true
	}
	for _, edge := range value.Edges {
		pair := [2]string{edge.From, edge.To}
		if !validID(edge.ID) || ids[edge.ID] || !nodes[edge.From] || !nodes[edge.To] || edge.From == edge.To || pairs[pair] {
			return invalid
		}
		ids[edge.ID] = true
		pairs[pair] = true
	}
	return nil
}
