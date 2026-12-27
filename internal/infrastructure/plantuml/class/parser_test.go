package class

import (
	"os"
	"stroka/internal/infrastructure/plantuml/source"
	"testing"
)

func TestClassesAndRelations(t *testing.T) {
	data, err := os.ReadFile("../testdata/class.puml")
	if err != nil {
		t.Fatal(err)
	}
	lines, err := source.Lines(string(data))
	if err != nil {
		t.Fatal(err)
	}
	d, err := parse(lines)
	if err != nil {
		t.Fatal(err)
	}
	if len(d.entities) != 10 || len(d.relations) != 5 {
		t.Fatalf("классы=%d связи=%d", len(d.entities), len(d.relations))
	}
	if d.relations[0].kind != "*--" || d.relations[1].kind != "o--" {
		t.Fatal("потеряна семантика владения")
	}
}
func TestUnknownClass(t *testing.T) {
	lines, _ := source.Lines("@startuml\nclass A\nA --> Missing\n@enduml")
	if _, err := parse(lines); err == nil {
		t.Fatal("неизвестный класс принят")
	}
}
