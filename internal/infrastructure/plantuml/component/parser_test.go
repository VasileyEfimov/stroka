package component

import (
	"os"
	"slices"
	"strconv"
	"strings"
	"testing"

	"stroka/internal/domain"
	"stroka/internal/infrastructure/plantuml/source"
	"stroka/internal/infrastructure/plantuml/svg"
)

func tlsModel(t *testing.T) *diagram {
	t.Helper()
	text, err := os.ReadFile("../testdata/examples/tls-components.puml")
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
	return d
}
func TestTLSModelAndLayout(t *testing.T) {
	d := tlsModel(t)
	if len(d.nodes) != 14 || len(d.roots) != 3 || len(d.links) != 3 {
		t.Fatalf("узлы=%d корни=%d связи=%d", len(d.nodes), len(d.roots), len(d.links))
	}
	l, err := arrange(d)
	if err != nil {
		t.Fatal(err)
	}
	for i, n := range d.nodes {
		if n.parent >= 0 {
			child, parent := l.boxes[i], l.boxes[n.parent]
			if child.x < parent.x || child.y < parent.y+parent.header || child.x+child.w > parent.x+parent.w || child.y+child.h > parent.y+parent.h {
				t.Fatalf("вложенный узел %q вышел за границу", n.label)
			}
		}
	}
	// Трасса не проходит через посторонние компоненты, а подписи не закрывают их.
	for _, r := range l.routes {
		w, height := svg.LabelSize(r.link.label)
		h := int(height) + 16
		for i, n := range d.nodes {
			if n.kind != "component" {
				continue
			}
			b := l.boxes[i]
			if r.link.label != "" && r.labelX-int(w)/2-6 < b.x+b.w && r.labelX+int(w)/2+6 > b.x && r.labelY-h/2 < b.y+b.h && r.labelY+h/2 > b.y {
				t.Fatalf("подпись закрывает %s", n.label)
			}
			if i == r.link.from || i == r.link.to {
				continue
			}
			for j := 1; j < len(r.points); j++ {
				a, z := r.points[j-1], r.points[j]
				mx, my := (a[0]+z[0])/2, (a[1]+z[1])/2
				if mx > b.x && mx < b.x+b.w && my > b.y && my < b.y+b.h {
					t.Fatalf("связь проходит через %s", n.label)
				}
			}
		}
	}
}
func TestReferencesAndErrors(t *testing.T) {
	valid := []string{
		"node \"Группа\" as G {\ncomponent \"Один\" as A #lightblue\ncomponent \"Один\" as B\n}\nA --> B: <script>",
		"A --> B\ncomponent A\ncomponent B", "component A\nA -> A: цикл",
	}
	for _, body := range valid {
		lines, _ := source.Lines("@startuml\n" + body + "\n@enduml")
		d, err := parse(lines)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = draw(d); err != nil {
			t.Fatal(err)
		}
	}
	invalid := []string{"node A {", "database A {\n}", "node A\nnode A", "component A\nA --> Missing", "node A\n}", "component A #unknown", "component \"Имя\" as A\ncomponent \"Имя\" as B\n\"Имя\" --> A", strings.Repeat("node A {\n", 9)}
	for _, body := range invalid {
		lines, _ := source.Lines("@startuml\n" + body + "\n@enduml")
		if _, err := parse(lines); err == nil {
			t.Fatalf("нет ошибки %q", body)
		}
	}
}

func TestComponentGroupsAndNotes(t *testing.T) {
	lines := strings.Split(`@startuml
top to bottom direction
skinparam componentStyle rectangle
skinparam shadowing false
actor "Читатель" as C
note top of A: До объявления
node N {
  rectangle "Сеть" {
    frame F {
      component "API: v1" as A
    }
  }
  note right of "API: v1"
    Порт: 443

    component Текст
  end note
}
C --> A
note left of C: Слева
note bottom of N: Снизу
@enduml`, "\n")
	d, err := parse(lines)
	if err != nil {
		t.Fatal(err)
	}
	if d.options.Direction != "down" || !d.rectangleStyle || len(d.nodes) != 5 || len(d.links) != 1 {
		t.Fatalf("неверная модель: %+v", d)
	}
	for i, expected := range []struct {
		kind      string
		parent    int
		container bool
	}{
		{"actor", -1, false},
		{"node", -1, true},
		{"rectangle", 1, true},
		{"frame", 2, true},
		{"component", 3, false},
	} {
		n := d.nodes[i]
		if n.kind != expected.kind || n.parent != expected.parent || n.container != expected.container {
			t.Fatalf("неверный узел %d: %+v", i, n)
		}
	}
	want := []note{
		{4, "top", "До объявления", 6},
		{4, "right", "Порт: 443\n\ncomponent Текст", 13},
		{0, "left", "Слева", 20},
		{1, "bottom", "Снизу", 21},
	}
	if !slices.Equal(d.notes, want) {
		t.Fatalf("заметки: %+v", d.notes)
	}
}

func TestComponentDirectiveAndNoteErrors(t *testing.T) {
	for _, tt := range []struct{ body, problem string }{
		{"skinparam componentStyle uml2", "строка 3: неподдерживаемая конструкция"},
		{"skinparam shadowing true", "строка 3: неподдерживаемая конструкция"},
		{"skinparam foo bar", "строка 3: неподдерживаемая конструкция"},
		{"frame F {", "строка 4: не закрыт frame"},
		{"actor C {\n}", "строка 3: этот вид узла"},
		{"note top of Missing: текст", "строка 3: неизвестный узел"},
		{"component \"X\" as B\ncomponent \"X\" as C\nnote top of \"X\": текст", "строка 5: неоднозначное имя"},
		{"note bottom of A\nтекст", "строка 3: ожидается end note"},
		{"note right of A\n" + strings.Repeat("я", 501) + "\nend note", "строка 4: строка длиннее 500"},
		{"note left of A\n" + strings.Repeat("текст\n", 31) + "end note", "строка 34: заметка превышает 30"},
		{strings.Repeat("note left of A: текст\n", 65), "строка 67: допускается не более 64 заметок"},
	} {
		lines := strings.Split("@startuml\ncomponent A\n"+tt.body+"\n@enduml", "\n")
		_, err := RenderWithOptions(lines, domain.DiagramOptions{HideNotes: true})
		if err == nil || !strings.Contains(err.Error(), tt.problem) {
			t.Errorf("ожидалось %q, получено %v", tt.problem, err)
		}
	}
}

func TestGroupNoteLayout(t *testing.T) {
	data, err := os.ReadFile("../testdata/examples/component-groups.puml")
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
	overlap := func(a, b box) bool {
		return a.x < b.x+b.w && b.x < a.x+a.w && a.y < b.y+b.h && b.y < a.y+a.h
	}
	for _, direction := range []string{"down", "right"} {
		d.options = domain.DiagramOptions{Direction: direction, HorizontalSpacing: 50, VerticalSpacing: 50}
		l, err := arrange(d)
		if err != nil {
			t.Fatal(err)
		}
		for i, r := range l.notes {
			a := d.notes[i]
			b := l.boxes[a.target]
			parent := l.boxes[d.nodes[a.target].parent]
			if r.x < parent.x || r.y < parent.y+parent.header || r.x+r.w > parent.x+parent.w || r.y+r.h > parent.y+parent.h {
				t.Fatalf("%s: заметка строки %d за пределами группы", direction, a.line)
			}
			if a.side == "right" && r.x < b.x+b.w || a.side == "bottom" && r.y < b.y+b.h {
				t.Fatalf("%s: неверная сторона заметки строки %d", direction, a.line)
			}
			for _, other := range l.notes[:i] {
				if overlap(r, other) {
					t.Fatalf("%s: пересечение заметок", direction)
				}
			}
			for _, route := range l.routes {
				w, h := svg.LabelSize(route.link.label)
				if w > 0 && overlap(r, box{x: route.labelX - int(w/2), y: route.labelY - int(h/2), w: int(w), h: int(h)}) {
					t.Fatalf("%s: подпись закрывает заметку строки %d", direction, a.line)
				}
				for j := 1; j < len(route.points); j++ {
					p, q := route.points[j-1], route.points[j]
					if overlap(r, box{x: min(p[0], q[0]), y: min(p[1], q[1]), w: abs(p[0] - q[0]), h: abs(p[1] - q[1])}) {
						t.Fatalf("%s: стрелка строки %d пересекает заметку строки %d", direction, route.link.line, a.line)
					}
				}
			}
		}
		// Две исходящие связи узла API имеют многострочные подписи.
		if abs(l.routes[0].points[0][1]-l.routes[1].points[0][1]) < 40 {
			t.Fatal("подписи соседних связей сливаются")
		}
	}
}

func TestActorFanAndLabelClearance(t *testing.T) {
	d, err := parse(strings.Split(`@startuml
top to bottom direction
actor A
node N {
component B
component C
component D
}
A --> B
A --> C
B --> C : Первая связь
B --> D : Вторая связь с длинной подписью
@enduml`, "\n"))
	if err != nil {
		t.Fatal(err)
	}
	l, err := arrange(d)
	if err != nil {
		t.Fatal(err)
	}
	first, second := l.routes[0].points, l.routes[1].points
	if first[0] != second[0] || first[1] == second[1] {
		t.Fatal("стрелки должны расходиться от одной руки актера")
	}
	short, long := l.routes[2], l.routes[3]
	w, _ := svg.LabelSize(long.link.label)
	if float64(long.labelX)+w/2 >= float64(short.points[1][0]) {
		t.Fatalf("подпись перекрывает вертикальный участок соседней стрелки, ширина %v, пути %+v", w, l.routes)
	}
}

func TestCatalogueAndStudios(t *testing.T) {
	for _, tc := range []struct {
		file                             string
		nodes, links, notes, collections int
	}{
		{"book-catalogue", 12, 14, 1, 1},
		{"two-studios", 27, 32, 0, 2},
	} {
		t.Run(tc.file, func(t *testing.T) {
			data, err := os.ReadFile("../testdata/examples/" + tc.file + ".puml")
			if err != nil {
				t.Fatal(err)
			}
			g, err := parse(strings.Split(string(data), "\n"))
			if err != nil {
				t.Fatal(err)
			}
			if len(g.nodes) != tc.nodes || len(g.links) != tc.links || len(g.notes) != tc.notes {
				t.Fatalf("узлы/связи/заметки: %d/%d/%d", len(g.nodes), len(g.links), len(g.notes))
			}
			result, err := draw(g)
			if err != nil {
				t.Fatal(err)
			}
			if strings.Count(result, `data-shape="collections"`) != tc.collections || strings.Count(result, `marker-end=`) != tc.links {
				t.Fatal("потеряны коллекции или стрелки")
			}
			if tc.file == "two-studios" {
				if !g.rectangleStyle || g.nodes[0].label != "Клиент" || g.nodes[0].id != "Client" || g.nodes[2].id != "G1" || g.nodes[2].parent != 1 || len(g.nodes[1].children) != 9 || len(g.nodes[11].children) != 9 || g.links[0].to != 2 {
					t.Fatal("ошибка псевдонимов, групп или стиля компонентов")
				}
			} else if !strings.Contains(result, "src/main/resources/config") || g.nodes[g.notes[0].target].id != "Scylla" {
				t.Fatal("потеряны вторая строка или привязка заметки")
			}
		})
	}
}

func TestBracketReferences(t *testing.T) {
	g, err := parse([]string{"@startuml", "[Сервис /v1] as API #Gold", "[База]", "[Сервис /v1] --> [База]", "note right of [Сервис /v1]: проверка", "@enduml"})
	if err != nil || len(g.links) != 1 || g.links[0].from != 0 || g.links[0].to != 1 || len(g.notes) != 1 || g.notes[0].target != 0 || g.nodes[0].color != "gold" {
		t.Fatal(g, err)
	}
	for _, s := range []string{"[ ] as Empty", "[Не закрыт", "[X] as A\n[Другой] as A", "[X] #badColor", "[X]\n[X] --> [Нет]", "collections C {\n}"} {
		if _, err := parse(strings.Split("@startuml\n"+s+"\n@enduml", "\n")); err == nil {
			t.Errorf("принята конструкция %q", s)
		}
	}
}

func TestCampusLayout(t *testing.T) {
	data, err := os.ReadFile("../testdata/examples/campus.puml")
	if err != nil {
		t.Fatal(err)
	}
	g, err := parse(strings.Split(string(data), "\n"))
	if err != nil {
		t.Fatal(err)
	}
	if g.style != (style{fontSize: 10, padding: 2, margin: 5, nodeSep: 20, rankSep: 30}) || len(g.nodes) != 50 || len(g.links) != 71 || len(g.notes) != 1 {
		t.Fatalf("параметры %+v, узлы/связи/заметки: %d/%d/%d", g.style, len(g.nodes), len(g.links), len(g.notes))
	}
	n := g.nodes[g.links[20].to]
	if !n.implicit || n.id != "city_bus" || n.parent != -1 || n.line != 96 {
		t.Fatal("потерян внешний узел", n)
	}
	g.options.Direction = "down"
	l, err := arrange(g)
	if err != nil {
		t.Fatal(err)
	}
	for i, n := range g.nodes {
		b := l.boxes[i]
		if n.parent >= 0 {
			parent := l.boxes[n.parent]
			if b.x < parent.x || b.x+b.w > parent.x+parent.w || b.y < parent.y+parent.header || b.y+b.h > parent.y+parent.h {
				t.Fatalf("узел вышел за пределы группы: %s", n.id)
			}
		}
	}
	result, err := draw(g)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Count(result, `marker-end=`) != 71 || strings.Count(result, `data-implicit=`) != 1 || !strings.Contains(result, "city_bus") || !strings.Contains(result, `data-kind="note"`) {
		t.Fatal("неполная контекстная схема")
	}
	t.Logf("сетка %d×%d, начало SVG %.102s", l.width, l.height, result)
}

func TestExternalComponents(t *testing.T) {
	const group = "package P {\ncomponent A\n}\n"
	for _, tc := range []struct {
		body     string
		implicit bool
	}{
		{"A --> B\nB --> A", true},
		{"A --> B\nB --> A\ncomponent B", false},
		{"A --> B\nB --> A\npackage Другие {\ncomponent B\n}", false},
	} {
		g, err := parse(strings.Split("@startuml\n"+group+tc.body+"\n@enduml", "\n"))
		if err != nil {
			t.Fatal(err)
		}
		if g.links[0].to != g.links[1].from || g.nodes[g.links[0].to].implicit != tc.implicit {
			t.Fatal(g.links)
		}
	}
	for _, s := range []string{`A --> "Нет"`, "A --> [Нет]", "A --> " + strings.Repeat("X", 61), "B --> C", "note right of Unknown: не задан", "skinparam padding -1", "skinparam margin auto", "skinparam rankSep 257", "skinparam nodeSep 1px", "skinparam defaultFontSize 0", "skinparam linetype diagonal"} {
		if _, err := parse(strings.Split("@startuml\n"+group+s+"\n@enduml", "\n")); err == nil || !strings.Contains(err.Error(), "строка 5") {
			t.Errorf("%q: %v", s, err)
		}
	}
	body := group
	for i := 0; i < 63; i++ {
		body += "A --> Z" + strconv.Itoa(i) + "\n"
	}
	if _, err := parse(strings.Split("@startuml\n"+body+"@enduml", "\n")); err == nil || !strings.Contains(err.Error(), "64 узлов") {
		t.Fatal(err)
	}
}
