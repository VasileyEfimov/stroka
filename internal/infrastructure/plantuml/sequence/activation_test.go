package sequence

import (
	"os"
	"stroka/internal/infrastructure/plantuml/source"
	"testing"
)

func TestAlternativeActivationsAndReferences(t *testing.T) {
	data, err := os.ReadFile("../testdata/sequence.puml")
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
	l, err := arrange(d)
	if err != nil {
		t.Fatal(err)
	}
	for _, span := range activationSpans(d, l) {
		if span.start < l.header+l.boxHeight || span.end <= span.start {
			t.Fatalf("неверная активация: %+v", span)
		}
	}
	if _, ok := l.positions["ref1"]; !ok {
		t.Fatal("потеряна ссылка ref1")
	}
}

func TestActivationUntilEnd(t *testing.T) {
	d, err := parseSource(t, "@startuml\nA -> B: запрос\nactivate B\n@enduml")
	if err != nil {
		t.Fatal(err)
	}
	for _, footer := range []bool{false, true} {
		d.options.FooterParticipants = footer
		l, err := arrange(d)
		if err != nil {
			t.Fatal(err)
		}
		end := l.height - 50
		if footer {
			end = l.height - l.boxHeight - 20
		}
		spans := activationSpans(d, l)
		if len(spans) != 1 || spans[0].start != l.ys[0]+l.heights[0]-12 || spans[0].end != end {
			t.Fatalf("нижние участники %t: %+v", footer, spans)
		}
	}
}

// Невидимые команды не добавляют высоту: оба конца активации совпадают со стрелками.
func TestActivationMatchesMessageCoordinates(t *testing.T) {
	d, err := parse([]string{"@startuml", "A -> B: запрос", "activate B", "B -> B: обработка", "B --> A: ответ", "deactivate B", "@enduml"})
	if err != nil {
		t.Fatal(err)
	}
	l, err := arrange(d)
	if err != nil {
		t.Fatal(err)
	}
	spans := activationSpans(d, l)
	if len(spans) != 1 {
		t.Fatalf("ожидалась одна активация: %+v", spans)
	}
	start, end := l.ys[0]+l.heights[0]-12, l.ys[3]+l.heights[3]-12
	if spans[0].start != start || spans[0].end != end {
		t.Fatalf("активация %+v, стрелки %d/%d", spans[0], start, end)
	}
	if l.heights[1] != 0 || l.heights[4] != 0 || l.ys[2] != l.ys[0]+l.heights[0] {
		t.Fatal("активация добавила вертикальный шаг")
	}
}
