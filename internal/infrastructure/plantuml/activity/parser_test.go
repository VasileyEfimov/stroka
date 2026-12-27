package activity

import (
	"os"
	"stroka/internal/infrastructure/plantuml/source"
	"testing"
)

func TestBranchAndForkSemantics(t *testing.T) {
	data, err := os.ReadFile("../testdata/activity.puml")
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
	terminal, forks := 0, 0
	for i, s := range d.steps {
		if s.kind == "end" || s.kind == "detach" {
			terminal++
			for _, f := range d.flows {
				if f.from == i {
					t.Fatal("завершенная ветка продолжилась")
				}
			}
		}
		if s.kind == "fork" {
			forks++
			in, out := 0, 0
			for _, f := range d.flows {
				if f.from == i {
					out++
				}
				if f.to == i {
					in++
				}
			}
			if in != 2 && out != 2 {
				t.Fatalf("параллельный блок потерял ветки: %d/%d", in, out)
			}
		}
	}
	if terminal < 4 || forks != 2 {
		t.Fatalf("нет завершений/параллелизма: %d/%d", terminal, forks)
	}
}
func TestUnclosedBranch(t *testing.T) {
	lines, _ := source.Lines("@startuml\nstart\nif (x) then (да)\nstop\n@enduml")
	if _, err := parse(lines); err == nil {
		t.Fatal("не закрытый if принят")
	}
}
