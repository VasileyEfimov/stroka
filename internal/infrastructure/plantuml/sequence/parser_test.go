package sequence

import (
	"os"
	"strconv"
	"strings"
	"testing"

	"stroka/internal/infrastructure/plantuml/source"
)

func parseSource(t *testing.T, text string) (diagram, error) {
	t.Helper()
	lines, err := source.Lines(text)
	if err != nil {
		t.Fatal(err)
	}
	return parse(lines)
}
func TestDirections(t *testing.T) {
	d, err := parseSource(t, "@startuml\nA <- B: левое\nA <<-- B: ответ\n@enduml")
	if err != nil {
		t.Fatal(err)
	}
	for _, e := range d.events {
		if e.from != "B" || e.to != "A" {
			t.Fatal(e)
		}
	}
}

func TestPrintPreview(t *testing.T) {
	source, err := os.ReadFile("../testdata/examples/print-preview.puml")
	if err != nil {
		t.Fatal(err)
	}
	d, err := parseSource(t, string(source))
	if err != nil {
		t.Fatal(err)
	}
	if len(d.people) != 3 {
		t.Fatal(d.people)
	}
	for i, want := range []string{"palegreen", "lightblue", "red"} {
		if d.people[i].color != want {
			t.Fatalf("цвет %d: %s", i, d.people[i].color)
		}
	}
	count, dividers := 0, 0
	for _, e := range d.events {
		if e.kind == "message" {
			count++
			if e.number != strconv.Itoa(count) {
				t.Fatalf("номер %s вместо %d", e.number, count)
			}
		}
		if e.kind == "divider" {
			dividers++
			if e.text != "предпросмотр страницы" {
				t.Fatal(e)
			}
		}
	}
	if count != 21 || dividers != 1 {
		t.Fatalf("сообщения=%d разделители=%d", count, dividers)
	}
}
func TestNumberingControls(t *testing.T) {
	source := "@startuml\nautonumber\nA -> B: один\n== этап ==\nnote over A: заметка\nA -> A: два\nautonumber stop\nB --> A: без номера\nautonumber resume\nA -> B: три\nautonumber\nB -> A: снова один\n@enduml"
	d, err := parseSource(t, source)
	if err != nil {
		t.Fatal(err)
	}
	var got []string
	for _, e := range d.events {
		if e.kind == "message" {
			got = append(got, e.number)
		}
	}
	if strings.Join(got, ",") != "1,2,,3,1" {
		t.Fatal(got)
	}
}

func TestNumberingStarts(t *testing.T) {
	d, err := parseSource(t, `@startuml
autonumber 1.9
A -> B
autonumber stop
A -> B
autonumber resume
B -> B
autonumber 2.3.4
A <- B
autonumber 10
A -> B
autonumber
A -> B
@enduml`)
	if err != nil {
		t.Fatal(err)
	}
	for i, want := range []string{"1.9", "", "1.10", "2.3.4", "10", "1"} {
		if got := d.events[i].number; got != want {
			t.Errorf("сообщение %d: номер %q вместо %q", i, got, want)
		}
	}
}

func TestQualifiedParticipants(t *testing.T) {
	d, err := parseSource(t, `@startuml
entity Вход as web.ui #green
participant "Сервис" as api.узел.v2
web.ui->api.узел.v2: запрос
activate api.узел.v2
note over web.ui, api.узел.v2: текст
api.узел.v2 --> web.ui: ответ
deactivate api.узел.v2
@enduml`)
	if err != nil {
		t.Fatal(err)
	}
	if len(d.people) != 2 || d.people[0].label != "Вход" || d.people[0].kind != "entity" || d.people[1].label != "Сервис" {
		t.Fatal(d.people)
	}
	if d.events[2].from != "web.ui" || d.events[2].to != "api.узел.v2" {
		t.Fatal(d.events[2])
	}
	for _, bad := range []string{"participant .api", "A -> api..v2", "participant A as api.", "participant api.v1\nentity B as api.v1", "entity A as foo #unknown"} {
		if _, err := parseSource(t, "@startuml\n"+bad+"\n@enduml"); err == nil {
			t.Errorf("принята конструкция %q", bad)
		}
	}
}

func TestDividerHasTwoRulesAndCompactCaption(t *testing.T) {
	d, err := parseSource(t, "@startuml\nA -> B: до\n== Текст ==\nB -> A: после\n@enduml")
	if err != nil {
		t.Fatal(err)
	}
	result, err := draw(d)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Count(result, `data-divider-rule="true"`) != 2 || strings.Count(result, `data-divider-caption="true"`) != 1 {
		t.Fatal("разделитель должен иметь две линии и одну подпись", result)
	}
	if d.events[1].kind != "divider" || eventLabel(d.events[1]) != "Текст" {
		t.Fatal(d.events)
	}
}

func TestConfigDrivenWorkflowBox(t *testing.T) {
	data, err := os.ReadFile("../testdata/examples/config-driven-workflow.puml")
	if err != nil {
		t.Fatal(err)
	}
	d, err := parseSource(t, string(data))
	if err != nil {
		t.Fatal(err)
	}
	if len(d.people) != 10 || len(d.boxes) != 1 {
		t.Fatalf("участники/группы: %d/%d", len(d.people), len(d.boxes))
	}
	box := d.boxes[0]
	if box.first != 1 || box.end != 10 || box.label != "backend" || box.color != "#eaf2f8" {
		t.Fatal(box)
	}
	count := 0
	for _, e := range d.events {
		if e.kind == "message" {
			count++
			if e.number != strconv.Itoa(count) {
				t.Fatal("box нарушил autonumber", e)
			}
		}
	}
	if count != 55 {
		t.Fatalf("число сообщений: %d", count)
	}
	l, err := arrange(d)
	if err != nil {
		t.Fatal(err)
	}
	if l.width*l.height > 16_000_000 {
		t.Fatal("превышен лимит SVG", l.width, l.height)
	}
	result, err := draw(d)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(result, `fill="#eaf2f8"`) || strings.Count(result, `data-sequence-box="true"`) != 1 {
		t.Fatal("нет цветной группы")
	}
	if strings.Index(result, `data-sequence-box`) > strings.Index(result, `data-participant-label`) {
		t.Fatal("фон закрывает участников")
	}
	t.Logf("полный пример: %d сообщений, SVG %d×%d", count, l.width, l.height)
}

func TestParticipantBoxesAndDiagnostics(t *testing.T) {
	for _, declaration := range []string{`box`, `box #pink`, `box "<script>&" #ABC`} {
		d, err := parseSource(t, "@startuml\n"+declaration+"\nparticipant A\nend box\nbox \"second\"\nparticipant B\nend box\nA -> B: текст\n@enduml")
		if err != nil {
			t.Fatal(err)
		}
		result, err := draw(d)
		if err != nil {
			t.Fatal(err)
		}
		if len(d.boxes) != 2 || d.boxes[0].first != 0 || d.boxes[0].end != 1 || d.boxes[1].first != 1 || d.boxes[1].end != 2 {
			t.Fatal(d.boxes)
		}
		if strings.Contains(result, "<script>") {
			t.Fatal("не экранирован заголовок box")
		}
	}
	for _, input := range []string{
		"end box", "box\nend box", "box\nparticipant A", "box\nbox", "box #invalid\nparticipant A\nend box", "box\nA -> B: текст\nend box", "A -> B\nbox\nparticipant C\nend box", "box \"не закрыта\nparticipant A\nend box",
	} {
		_, err := parseSource(t, "@startuml\n"+input+"\n@enduml")
		if err == nil || !strings.Contains(err.Error(), "строка") {
			t.Fatalf("нет построчной диагностики для %q: %v", input, err)
		}
	}
}

func TestBatchAndTutorials(t *testing.T) {
	for _, tc := range []struct {
		name                                            string
		people, messages, branches, crosses, both, refs int
	}{
		{"wide-batch", 15, 73, 5, 0, 0, 0},
		{"tutorial", 5, 18, 2, 2, 3, 0},
		{"editor-actions", 5, 53, 13, 6, 0, 3},
	} {
		t.Run(tc.name, func(t *testing.T) {
			data, err := os.ReadFile("../testdata/examples/" + tc.name + ".puml")
			if err != nil {
				t.Fatal(err)
			}
			d, err := parseSource(t, string(data))
			if err != nil {
				t.Fatal(err)
			}
			l, err := arrange(d)
			if err != nil {
				t.Fatal(err)
			}
			result, err := draw(d)
			if err != nil {
				t.Fatal(err)
			}
			t.Logf("%d участников, SVG %d×%d", len(d.people), l.width, l.height)
			if len(d.people) != tc.people {
				t.Fatal(d.people)
			}
			for token, count := range map[string]int{`marker-end=`: tc.messages, `marker-end="url(#cross)"`: tc.crosses, `marker-start="url(#arrow)"`: tc.both, `data-ref-over=`: tc.refs, `stroke-dasharray="4 4"`: tc.branches} {
				if got := strings.Count(result, token); got != count {
					t.Errorf("%s: %d вместо %d", token, got, count)
				}
			}
			if tc.name == "wide-batch" {
				e := d.events[len(d.events)-1]
				if e.line != 136 || e.number != "73" || !strings.Contains(result, `data-shape="collections"`) || !strings.Contains(result, "repeatAt=schedule(...)") || strings.Contains(result, "IgnoredWorker") {
					t.Fatal("неверный разбор пакетной обработки", e)
				}
				original := measure(d, d.options.Normalized())
				if original.width*original.height <= 16_000_000 || l.width*l.height > 16_000_000 {
					t.Fatal("не сработала повторная компоновка")
				}
				d.options.HorizontalSpacing = 150
				if _, err := arrange(d); err == nil {
					t.Fatal("явная настройка потеряна")
				}
			} else if !strings.Contains(result, `fill="gold"`) || strings.Contains(result, "group#gold") {
				t.Fatal("цвет заголовка потерян")
			}
			if tc.name == "tutorial" && (!strings.Contains(result, `data-delay="true"`) || !strings.Contains(result, "переход к следующему шагу")) {
				t.Fatal("исчезла пауза")
			}
		})
	}
}

func TestRefOverAndBranches(t *testing.T) {
	d, err := parseSource(t, `@startuml
participant A
participant B
participant C
autonumber
ref over B, C, A: <script>&
group#abc тест
activate A
A <--> B
else иначе
activate A
A --x C
end
deactivate A
...
A <- B
@enduml`)
	if err != nil {
		t.Fatal(err)
	}
	if d.events[0].from != "A" || d.events[0].to != "C" || d.events[3].from != "A" || d.events[3].to != "B" || d.events[3].number != "1" || d.events[len(d.events)-1].number != "3" {
		t.Fatal(d.events)
	}
	d.options.ReverseParticipants = true
	l, err := arrange(d)
	if err != nil {
		t.Fatal(err)
	}
	left, right := refBounds(d.events[0], l.positions, l.width)
	if left >= l.positions["C"] || right <= l.positions["A"] || left < 0 || right > l.width {
		t.Fatal(left, right, l.positions)
	}
	result, err := draw(d)
	if err != nil || !strings.Contains(result, "&lt;script&gt;&amp;") || !strings.Contains(result, `fill="#abc"`) || !strings.Contains(result, `marker-end="url(#cross)" stroke-dasharray="6 4"`) {
		t.Fatal("ссылка, цвет или стрелка", err)
	}
	for _, bad := range []string{"ref over A, X, B: ошибка", "ref over A,: ошибка", "ref over A, B:", "group#bogus X\nend", "group#red\" X\nend", "...не закрыто", "else ошибка"} {
		if _, err := parseSource(t, "@startuml\nparticipant A\nparticipant B\n"+bad+"\n@enduml"); err == nil || !strings.Contains(err.Error(), "строка 4") {
			t.Errorf("%q: %v", bad, err)
		}
	}
}

func TestVerificationTrailingElse(t *testing.T) {
	data, err := os.ReadFile("../testdata/examples/export-branches.puml")
	if err != nil {
		t.Fatal(err)
	}
	d, err := parseSource(t, string(data))
	if err != nil {
		t.Fatal(err)
	}
	last := d.events[len(d.events)-1]
	if last.kind != "end" || last.line != 55 || last.depth != 0 {
		t.Fatal(last)
	}
	result, err := draw(d)
	if err != nil || strings.Count(result, `marker-end=`) != 33 || strings.Count(result, `stroke-dasharray="4 4"`) != 7 || !strings.Contains(result, "обработка экспорта в PDF") {
		t.Fatal("неполная схема экспорта", err)
	}
	for _, s := range []string{"group", "group\nelse ошибка", "group\nelse\nA -> B", "group\nelse\nautonumber", "loop\nelse", "alt\nelse", "group\ngroup\nelse"} {
		if _, err := parseSource(t, "@startuml\n"+s+"\n@enduml"); err == nil || !strings.Contains(err.Error(), "не закрыт блок") {
			t.Errorf("потеряна диагностика %q: %v", s, err)
		}
	}
}

func TestConcertAndLiveActivity(t *testing.T) {
	for _, tc := range []struct {
		file                               string
		people, messages, blocks, dividers int
	}{
		{"concert-schedule", 5, 17, 2, 0},
		{"live-activity", 8, 27, 1, 3},
		{"live-activity-push", 8, 34, 2, 3},
	} {
		t.Run(tc.file, func(t *testing.T) {
			data, err := os.ReadFile("../testdata/examples/" + tc.file + ".puml")
			if err != nil {
				t.Fatal(err)
			}
			d, err := parseSource(t, string(data))
			if err != nil {
				t.Fatal(err)
			}
			result, err := draw(d)
			if err != nil {
				t.Fatal(err)
			}
			count, ends := 0, 0
			for _, e := range d.events {
				switch e.kind {
				case "message":
					count++
					if tc.dividers > 0 && e.number != strconv.Itoa(count) {
						t.Fatalf("нумерация: %+v", e)
					}
				case "end":
					ends++
				}
			}
			if len(d.people) != tc.people || count != tc.messages || ends != tc.blocks || strings.Count(result, `data-sequence-divider=`) != tc.dividers || strings.Count(result, `marker-end="url(#arrow)"`) != tc.messages {
				t.Fatalf("участники/сообщения/закрытия: %d/%d/%d", len(d.people), count, ends)
			}
			if tc.file == "concert-schedule" && (!strings.Contains(result, "Пользователь") || !strings.Contains(result, "server_slots") || !strings.Contains(result, "data-activation=")) {
				t.Fatal("неполная схема создания концерта")
			}
		})
	}
}

func TestNamedEndsAndNonBreakingSpaces(t *testing.T) {
	d, err := parseSource(t, "@startuml\nskinparam Style strictUML\nloop Повтор\nalt Проверка\nA\u00a0->\u202fB \u00a0: не\u00a0делить\nend alt \u00a0ветка\nend loop\n@enduml\u00a0")
	if err != nil {
		t.Fatal(err)
	}
	if e := d.events[2]; e.from != "A" || e.to != "B" || e.text != "не\u00a0делить" || e.line != 5 {
		t.Fatal(e)
	}
	for _, kind := range []string{"loop", "group", "opt", "alt", "par"} {
		if _, err := parseSource(t, "@startuml\n"+kind+"\nA -> B\nend "+kind+"\n@enduml"); err != nil {
			t.Error(err)
		}
	}
	for _, s := range []string{"loop\nend alt", "opt\nend ref", "end loop", "group\nend unknown", "skinparam style other", "skinparam style strictuml лишнее"} {
		if _, err := parseSource(t, "@startuml\n"+s+"\n@enduml"); err == nil {
			t.Errorf("принята конструкция %q", s)
		}
	}
}
