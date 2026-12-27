package plantuml

import (
	"os"
	"strings"
	"testing"
)

func TestDiagramSelection(t *testing.T) {
	cases := []struct {
		body string
		want diagramKind
	}{
		{"state Lifecycle {\n[*] --> DRAFT\n}", stateKind},
		{"[*] --> Ready", stateKind},
		{"hide  empty\tdescription\nA --> B", stateKind},
		{"[Gateway DC1] as G1\ncollections Redis\nG1 --> Redis", componentKind},
		{"actor Клиент as Client\npackage DC {\n[Gateway] as G1\n}", componentKind},
		{"participant A\ncollections Redis\nA -> Redis", sequenceKind},
		{"collections Redis\nleft to right direction", componentKind},
		{"entity A\nA -x B", sequenceKind},
		{"participant A\nnote over A\n[Gateway] as G1\nhide empty description\nend note", sequenceKind},
		{"participant A\ndatabase DB\nqueue Q", sequenceKind},
		{"entity Лендинг as landing #green", sequenceKind},
		{"entity A\nentity B\nA->B: запрос", sequenceKind},
		{"entity actor\nentity B\nactor ||--o{ B", entityKind},
		{"entity A\nentity B\nA <<-- B: ответ", sequenceKind},
		{"entity Лендинг as landing #green\nparticipant API", sequenceKind},
		{"entity A\nautonumber 1.1", sequenceKind},
		{"entity A\nactivate A", sequenceKind},
		{"entity A\nentity B\nA ||--o{ B : A -> B", entityKind},
		{"entity A {\nparticipant : int\n}\nentity B", entityKind},
		{"entity A\n' A -> B: комментарий\nnote over A\nA -> B\nend note", entityKind},
		{"participant frame\nframe -> B: Запрос", sequenceKind},
		{"package \"Система\" {\nusecase U\n}", usecaseKind},
		{"actor A\nrectangle \"Система\" {\nusecase U\n}", usecaseKind},
		{"rectangle{\n}", usecaseKind},
		{"left to right direction\nnode N {\ncontainer C\n}", componentKind},
		{"top to bottom direction\nskinparam componentStyle rectangle\nskinparam shadowing false\nactor A\nnode N {\nrectangle \"Пулы\" {\ncomponent C\n}\n}", componentKind},
		{"rectangle \"Пулы\" {\ncomponent\tC\n}", componentKind},
		{"frame \"Узлы\" {\ndatabase D\n}", componentKind},
		{"component C\nnote right of C\nusecase U\nend note", componentKind},
		{"component C\ncomponent \"Портал\" as usecase\nusecase --> C", componentKind},
		{"component \"API: v1\"\nnote right of \"API: v1\"\nusecase U\nend note", componentKind},
		{"note right of \"API: v1\": \"текст\"\ncomponent \"API: v1\"", componentKind},
		{"component C {\ninterface I\n}", componentKind},
		{"interface I {\n+method()\n}", classKind},
		{"class A {\nstart\n}", classKind},
		{"start\n:node class interface;\nstop", activityKind},
		{"participant A\nnote over A\nclass A\nnode N\nstate S\nend note", sequenceKind},
	}
	for _, c := range cases {
		if got := detect(strings.Split(c.body, "\n")); got != c.want {
			t.Errorf("%q: %d вместо %d", c.body, got, c.want)
		}
	}
}

func TestConfigDrivenWorkflowSelection(t *testing.T) {
	data, err := os.ReadFile("testdata/examples/config-driven-workflow.puml")
	if err != nil {
		t.Fatal(err)
	}
	if got := detect(strings.Split(string(data), "\n")); got != sequenceKind {
		t.Fatalf("для config-driven-workflow выбран движок %d вместо sequence", got)
	}
}
