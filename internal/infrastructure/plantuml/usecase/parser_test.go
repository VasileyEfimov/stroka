package usecase

import (
	"os"
	"strings"
	"testing"

	"stroka/internal/infrastructure/plantuml/source"
)

func TestExampleModel(t *testing.T) {
	text, err := os.ReadFile("../testdata/examples/library-usecases.puml")
	if err != nil {
		t.Fatal(err)
	}
	lines, err := source.Lines(string(text))
	if err != nil {
		t.Fatal(err)
	}
	d, err := parse(lines)
	if err != nil {
		t.Fatal(err)
	}
	if !d.leftRight || len(d.nodes) != 4 || len(d.groups) != 1 || len(d.links) != 3 {
		t.Fatalf("неверная модель: %+v", d)
	}
}

// Длинные внутренние связи из пользовательского корпуса не должны проходить
// через промежуточные варианты использования или закрывать их подписями.
func TestCorpusRouting(t *testing.T) {
	data, err := os.ReadFile("../testdata/usecase.puml")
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
	for _, r := range l.routes {
		for _, n := range d.nodes {
			if n.kind != "usecase" || n.id == r.link.from || n.id == r.link.to {
				continue
			}
			b := l.boxes[n.id]
			for j := 1; j < len(r.points); j++ {
				a, z := r.points[j-1], r.points[j]
				if a[0] == z[0] && a[0] > b.x-b.rx && a[0] < b.x+b.rx && min(a[1], z[1]) < b.y+b.ry && max(a[1], z[1]) > b.y-b.ry {
					t.Fatal("связь пересекла промежуточный usecase")
				}
			}
		}
	}
}

func TestSolidGeneralizationWithLabel(t *testing.T) {
	for _, arrow := range []string{"--|>", "<|--", "..|>", "<|.."} {
		lines, err := source.Lines("@startuml\nactor Client\nusecase UC_Submit\nClient " + arrow + " UC_Submit : подаёт\n@enduml")
		if err != nil {
			t.Fatal(err)
		}
		d, err := parse(lines)
		if err != nil {
			t.Fatal(arrow, err)
		}
		if len(d.links) != 1 || d.links[0].label != "подаёт" {
			t.Fatal(d.links)
		}
		wantFrom, wantTo := "Client", "UC_Submit"
		if arrow[0] == '<' {
			wantFrom, wantTo = wantTo, wantFrom
		}
		if d.links[0].from != wantFrom || d.links[0].to != wantTo {
			t.Fatal("неверное направление", d.links[0])
		}
		result, err := draw(d)
		if err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(result, `marker-end="url(#inheritance-end)"`) {
			t.Fatal("потерян маркер обобщения", arrow)
		}
		dashed := strings.Contains(result, `stroke-dasharray="5 4"`)
		if dashed != strings.Contains(arrow, "..") {
			t.Fatal("неверный стиль линии", arrow)
		}
	}
}
