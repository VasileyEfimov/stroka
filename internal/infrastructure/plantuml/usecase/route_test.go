package usecase

import (
	"math"
	"os"
	"stroka/internal/infrastructure/plantuml/source"
	"testing"
)

// Проверяется геометрический дефект пользователя: у трех стрелок не должно
// быть общего ствола. Пересечение в одной точке допустимо, общий отрезок — нет.
func TestFanRoutesDoNotMerge(t *testing.T) {
	for _, fixture := range []string{"examples/library-usecases.puml", "usecase.puml"} {
		data, err := os.ReadFile("../testdata/" + fixture)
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
		for i, a := range l.routes {
			for j, b := range l.routes {
				if j <= i {
					continue
				}
				for ai := 1; ai < len(a.points); ai++ {
					for bi := 1; bi < len(b.points); bi++ {
						if sharedSegment(a.points[ai-1], a.points[ai], b.points[bi-1], b.points[bi]) {
							t.Fatalf("%s: слились маршруты %d/%d", fixture, i, j)
						}
					}
				}
			}
		}
		if fixture == "examples/library-usecases.puml" {
			first, middle, last := l.routes[0], l.routes[1], l.routes[2]
			if first.points[2][0] != last.points[2][0] {
				t.Fatal("не согласованы уровни изгибов")
			}
			if middle.points[0][1] != middle.points[len(middle.points)-1][1] {
				t.Fatal("центральная связь не прямая")
			}
			if math.Abs(first.points[1][1]+last.points[1][1]-2*middle.points[1][1]) > .1 {
				t.Fatal("веер несимметричен")
			}
		}
	}
}
func sharedSegment(a, b, c, d [2]float64) bool {
	if a[0] == b[0] && c[0] == d[0] && a[0] == c[0] {
		return min(max(a[1], b[1]), max(c[1], d[1]))-max(min(a[1], b[1]), min(c[1], d[1])) > .1
	}
	if a[1] == b[1] && c[1] == d[1] && a[1] == c[1] {
		return min(max(a[0], b[0]), max(c[0], d[0]))-max(min(a[0], b[0]), min(c[0], d[0])) > .1
	}
	return false
}

func TestWrappedActorLabel(t *testing.T) {
	lines, err := source.Lines(`@startuml
left to right direction
actor "Пользователь мобильного приложения / SDK" as USER
actor "Профиль" as P
actor "Графический кластер" as A
rectangle "Сервис" {
    usecase "Сохранить аватар" as UC1
}
USER --> UC1
UC1 --> P
UC1 --> A
@enduml`)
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
	// Вторая строка на 84 единицы ниже центра, голова начинается на 42 выше.
	if l.boxes["USER"].y+84+10 >= l.boxes["P"].y-42 {
		t.Fatal(l.boxes)
	}
}
