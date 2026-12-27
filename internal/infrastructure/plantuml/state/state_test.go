package state

import (
	"fmt"
	"os"
	"strings"
	"stroka/internal/infrastructure/plantuml/source"
	"testing"
)

func TestLifecycle(t *testing.T) {
	data, err := os.ReadFile("../testdata/state.puml")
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
	if len(d.edges) != 13 || len(d.notes) != 3 {
		t.Fatalf("переходы/заметки: %d/%d", len(d.edges), len(d.notes))
	}
	l := arrange(d)
	for i, n := range d.nodes {
		b := l.nodes[i]
		if b.x < 0 || b.y < 0 || b.x+b.w > float64(l.width) || b.y+b.h > float64(l.height) {
			t.Fatal("состояние за холстом")
		}
		if n.parent >= 0 {
			p := l.nodes[n.parent]
			if b.x < p.x || b.y < p.y || b.x+b.w > p.x+p.w || b.y+b.h > p.y+p.h {
				t.Fatal("состояние за группой")
			}
		}
	}
	for i, a := range d.notes {
		b, p := l.notes[i], l.nodes[a.target]
		if b.x < 0 || b.y < 0 || b.x+b.w > float64(l.width) || b.y+b.h > float64(l.height) {
			t.Fatal("заметка за холстом")
		}
		switch a.side {
		case "left":
			if b.x+b.w > p.x {
				t.Fatal("левая заметка")
			}
		case "right":
			if b.x < p.x+p.w {
				t.Fatal("правая заметка")
			}
		case "top":
			if b.y+b.h > p.y {
				t.Fatal("верхняя заметка")
			}
		}
	}
	out, err := Render(lines)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Count(out, `data-state-transition="true"`) != 13 {
		t.Fatal("потеря переходов")
	}
}
func TestGrammarErrors(t *testing.T) {
	for _, body := range []string{"state A {\nA --> B", "}\nstate A", "state A\nnote right of Missing: текст", "state A\nnote left of A\nне закрыта", "state A\n!include https://example.org"} {
		_, err := parse(strings.Split("@startuml\n"+body+"\n@enduml", "\n"))
		if err == nil || !strings.Contains(err.Error(), "строка") {
			t.Fatalf("нет диагностики: %s: %v", body, err)
		}
	}
}
func TestEscapingAndTerminalStates(t *testing.T) {
	out, err := Render(strings.Split("@startuml\nstate \"<script>\" as A\n[*] --> A\nA --> A : <img>\nA --> [*]\nnote bottom of A: <svg>\n@enduml", "\n"))
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(out, "<script>") || strings.Contains(out, "<img>") || !strings.Contains(out, "&lt;svg&gt;") {
		t.Fatal("небезопасный текст")
	}
	if strings.Count(out, "<circle") != 3 {
		t.Fatal("начальная/конечная точки")
	}
}

func TestNestedFramesAndRepeatedNotes(t *testing.T) {
	lines := strings.Split("@startuml\nstate Outer {\nstate Inner {\n[*] --> A\nA --> A : повтор\nA --> [*]\n}\n}\nnote right of A: первая\nnote right of A: вторая\nnote bottom of A: снизу\n@enduml", "\n")
	d, err := parse(lines)
	if err != nil {
		t.Fatal(err)
	}
	l := arrange(d)
	for i, n := range d.nodes {
		if n.parent < 0 {
			continue
		}
		b, p := l.nodes[i], l.nodes[n.parent]
		if b.x < p.x || b.y < p.y || b.x+b.w > p.x+p.w || b.y+b.h > p.y+p.h {
			t.Fatalf("дочерняя рамка %d выходит за родителя", i)
		}
	}
	if a, b := l.notes[0], l.notes[1]; a.y+a.h > b.y {
		t.Fatal("заметки одной стороны перекрываются")
	}
}

func TestLimits(t *testing.T) {
	for _, body := range []string{
		strings.Join([]string{"state A {", "state B {", "state C {", "state D {", "state E {", "state F {", "state G {", "state H {", "state I {"}, "\n"),
		"state A\n" + strings.Repeat("A --> A\n", 129),
		"state A\n" + strings.Repeat("note left of A: текст\n", 65),
		"state A\nnote right of A\n" + strings.Repeat("строка\n", 31) + "end note",
	} {
		if _, err := parse(strings.Split("@startuml\n"+body+"\n@enduml", "\n")); err == nil {
			t.Fatal("лимит не сработал")
		}
	}
	var body strings.Builder
	for i := 0; i < 65; i++ {
		fmt.Fprintf(&body, "state S%d\n", i)
	}
	if _, err := parse(strings.Split("@startuml\n"+body.String()+"@enduml", "\n")); err == nil {
		t.Fatal("лимит состояний не сработал")
	}
}

func TestScenarioSession(t *testing.T) {
	data, err := os.ReadFile("../testdata/examples/scenario-session.puml")
	if err != nil {
		t.Fatal(err)
	}
	d, err := parse(strings.Split(string(data), "\n"))
	if err != nil {
		t.Fatal(err)
	}
	if !d.hideEmptyDescription || len(d.nodes) != 14 || len(d.edges) != 14 || len(d.notes) != 1 || d.nodes[d.notes[0].target].id != "ACTIVE" {
		t.Fatalf("узлы/переходы/заметки: %d/%d/%d", len(d.nodes), len(d.edges), len(d.notes))
	}
	l := arrange(d)
	s := draw(d, l)
	if strings.Count(s, `data-state-transition=`) != 14 || strings.Count(s, `data-state-group=`) != 2 || !strings.Contains(s, "conflict(CAS fail)") {
		t.Fatal("потеряны переходы или группы")
	}
	d.hideEmptyDescription = false
	normal := arrange(d)
	for i, n := range d.nodes {
		if !n.compound && !n.initial && !n.terminal && l.nodes[i].h >= normal.nodes[i].h {
			t.Errorf("место под пустое описание %q осталось", n.id)
		}
	}
	if _, err := parse([]string{"@startuml", "hide empty detail", "state A", "@enduml"}); err == nil || !strings.Contains(err.Error(), "строка 2") {
		t.Fatal("неизвестная директива", err)
	}
}
