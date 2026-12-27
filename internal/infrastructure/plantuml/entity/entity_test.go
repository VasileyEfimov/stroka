package entity

import (
	"encoding/xml"
	"io"
	"os"
	"strings"
	"stroka/internal/infrastructure/plantuml/graph"
	"stroka/internal/infrastructure/plantuml/source"
	"testing"
)

func parseText(t *testing.T, text string) diagram {
	t.Helper()
	lines, err := source.Lines(text)
	if err != nil {
		t.Fatal(err)
	}
	d, err := parse(lines)
	if err != nil {
		t.Fatal(err)
	}
	return d
}
func TestDatabaseExample(t *testing.T) {
	data, err := os.ReadFile("../testdata/database.puml")
	if err != nil {
		t.Fatal(err)
	}
	d := parseText(t, string(data))
	if len(d.tables) != 7 || len(d.relations) != 11 {
		t.Fatalf("сущностей %d, связей %d", len(d.tables), len(d.relations))
	}
	if d.tables[0].label != "Users" || d.tables[0].fields[0].text != "*id : BIGINT <<PK>>" {
		t.Fatal("поля примера потеряны")
	}
	mandatory, dividers := 0, 0
	for _, table := range d.tables {
		for _, field := range table.fields {
			if field.mandatory {
				mandatory++
			}
			if field.divider {
				dividers++
			}
		}
	}
	if mandatory != 7 || dividers != 7 {
		t.Fatalf("обязательных %d, разделителей %d", mandatory, dividers)
	}
	p := plan(d)
	if p.Edges[5].From != 0 || p.Edges[5].StartMarker != graph.ExactlyOne || p.Edges[5].EndMarker != graph.OneOrMore {
		t.Fatal("при развороте связи потеряна кратность")
	}
	output, err := draw(d)
	if err != nil {
		t.Fatal(err)
	}
	for needle, count := range map[string]int{`data-mandatory="true"`: 7, `data-field-divider="true"`: 7, ` marker-start=`: 11, ` marker-end=`: 11, `<<PK>>`: 0} {
		if got := strings.Count(output, needle); got != count {
			t.Errorf("%s: %d вместо %d", needle, got, count)
		}
	}
	if !strings.Contains(output, "&lt;&lt;FK&gt;&gt;") || !strings.Contains(output, "JSONB") || !strings.Contains(output, "создаёт") {
		t.Fatal("текст полей или связей потерян")
	}
	decoder := xml.NewDecoder(strings.NewReader(output))
	for {
		_, err := decoder.Token()
		if err == io.EOF {
			break
		}
		if err != nil {
			t.Fatal(err)
		}
	}
}
func TestCardinalities(t *testing.T) {
	left := []string{"||", "|o", "}|", "}o"}
	right := []string{"||", "o|", "|{", "o{"}
	for i, a := range left {
		for j, b := range right {
			for _, line := range []string{"--", ".."} {
				text := "@startuml\nentity A\nentity B\nA" + a + line + b + "B : связь\n@enduml"
				d := parseText(t, text)
				p := plan(d)
				edge := p.Edges[0]
				if edge.StartMarker != graph.Marker(i+1) || edge.EndMarker != graph.Marker(j+1) {
					t.Fatalf("неверные концы %s%s%s", a, line, b)
				}
				if (edge.Style == "dashed") != (line == "..") {
					t.Fatal("тип линии потерян")
				}
				if _, err := draw(d); err != nil {
					t.Fatal(err)
				}
			}
		}
	}
	d := parseText(t, "@startuml\nentity A\nA ||--o{ A : рекурсия\n@enduml")
	if _, err := draw(d); err != nil {
		t.Fatal(err)
	}
}
func TestEntityErrorsAndEscaping(t *testing.T) {
	invalid := []string{
		"entity A\nentity A", "entity A\nA ||--o{ Missing", "entity A {\nfield", "entity A #notacolor", "entity A\nskinparam linetype diagonal", "entity A\n!include /etc/passwd", "entity A\n}", "entity A\nA ||--o{ A : \"незакрытая", "entity A {\n" + strings.Repeat("field\n", 129) + "}", strings.Repeat("entity TooLong\n", 65),
	}
	for _, body := range invalid {
		lines, _ := source.Lines("@startuml\n" + body + "\n@enduml")
		if _, err := parse(lines); err == nil || !strings.Contains(err.Error(), "строка") {
			t.Errorf("нет диагностики: %.80s", body)
		}
	}
	d := parseText(t, "@startuml\nentity \"<script>alert(1)</script>\" as A {\n *field : <img src=x onerror=alert(1)>\n}\n@enduml")
	output, err := draw(d)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(output, "<script>") || strings.Contains(output, "<img ") {
		t.Fatal("неэкранированный HTML")
	}
}
