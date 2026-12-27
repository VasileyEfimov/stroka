package plantuml

import (
	"encoding/base64"
	"encoding/xml"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
)

func svgResult(t *testing.T, source string) string {
	t.Helper()
	result, err := Render(source)
	if err != nil {
		t.Fatal(err)
	}
	svg, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(result, "data:image/svg+xml;base64,"))
	if err != nil {
		t.Fatal(err)
	}
	decoder := xml.NewDecoder(strings.NewReader(string(svg)))
	for {
		_, err = decoder.Token()
		if err == io.EOF {
			break
		}
		if err != nil {
			t.Fatalf("некорректный SVG: %v", err)
		}
	}
	return string(svg)
}
func TestSequence(t *testing.T) {
	source := `@startuml
title Проверка
actor "Пользователь" as A
participant B as "Сервис"
A -> B: Привет <script>alert(1)</script> & мир
activate B
alt Успех
loop Повтор
B --> A: Ответ\nВторая строка
B -> B: Проверка
end
else Ошибка
note over A, B
<image href="https://example.test"/>
end note
end
deactivate B
@enduml`
	svg := svgResult(t, source)
	for _, want := range []string{"Пользователь", "Сервис", "&lt;script&gt;", "&amp;", `stroke-dasharray="6 4"`, `h90 v24 h-90`, `data-line="5"`, "else Ошибка", "Вторая строка"} {
		if !strings.Contains(svg, want) {
			t.Errorf("нет %q", want)
		}
	}
	if strings.Contains(svg, "<script>") || strings.Contains(svg, "<image ") {
		t.Fatal("исходник внедрен как разметка")
	}
	again, _ := Render(source)
	first, _ := Render(source)
	if first != again {
		t.Fatal("недетерминированный SVG")
	}
}

func TestDiagnostics(t *testing.T) {
	cases := []struct{ body, want string }{
		{"unknownType Example", "строка 2"}, {"!include /etc/passwd", "строка 2"}, {"!includeurl https://example.test", "строка 2"},
		{"skinparam foo bar", "строка 2"}, {"else Нет", "else допустим"}, {"end", "end без"}, {"loop Да", "не закрыт блок"},
		{"participant A\nparticipant A", "уже объявлен"}, {"note right of A: x", "неизвестный"},
		{"participant A\nactivate B", "неизвестный участник"}, {"participant A\ndeactivate A", "несогласованная"},
		{"participant A\nnote over A\nx", "end note"}, {"A -> B: x\nactivate B\nactivate B", "несогласованная"},
	}
	for _, c := range cases {
		t.Run(c.body, func(t *testing.T) {
			_, err := Render("@startuml\n" + c.body + "\n@enduml")
			if err == nil || !strings.Contains(err.Error(), c.want) {
				t.Fatalf("ошибка: %v; ожидалось %s", err, c.want)
			}
		})
	}
	for _, source := range []string{"A -> B: x", "@startuml", "@startuml\n@enduml\nA -> B: x", strings.Repeat("x", (1<<20)+1), "@startuml\n" + strings.Repeat("A -> B: x\n", 501) + "@enduml", "@startuml\n" + strings.Repeat("loop x\n", 9) + "@enduml"} {
		if _, err := Render(source); err == nil {
			t.Fatal("нет ограничения/ошибки")
		}
	}
}
func TestEmptyAndConcurrent(t *testing.T) {
	svgResult(t, "@startuml\n@enduml")
	var wg sync.WaitGroup
	for i := 0; i < 16; i++ {
		wg.Add(1)
		go func() { defer wg.Done(); svgResult(t, "@startuml\nАлиса -> Боб: Привет\n@enduml") }()
	}
	wg.Wait()
}

func TestResourceAndXMLLimits(t *testing.T) {
	var people strings.Builder
	for i := 0; i < 33; i++ {
		fmt.Fprintf(&people, "participant P%d\n", i)
	}
	cases := []string{
		people.String(), strings.Repeat("' comment\n", 2001), "A -> B: \x00", "A -> B: \uffff",
		"participant " + strings.Repeat("A", 61), strings.Repeat("A", 61) + " -> B: x",
		"A -> B: " + strings.Repeat("x", 501), "participant A\nnote over A\n" + strings.Repeat("x\n", 31) + "end note",
		strings.Repeat("A -> B: "+strings.Repeat("Я", 400)+"\n", 100),
	}
	for i, body := range cases {
		if _, err := Render("@startuml\n" + body + "\n@enduml"); err == nil {
			t.Errorf("нет ограничения в примере %d", i)
		}
	}
}
func TestWithoutExternalPrograms(t *testing.T) {
	t.Setenv("PATH", t.TempDir())
	svgResult(t, "@startuml\nA -> B\nB <-- A: Ответ\n@enduml")
}

func TestCanvasAreaLimit(t *testing.T) {
	var source strings.Builder
	source.WriteString("@startuml\n")
	for i := 0; i < 32; i++ {
		fmt.Fprintf(&source, "participant P%d\n", i)
	}
	source.WriteString(strings.Repeat("P0 -> P31: x\n", 100))
	source.WriteString("@enduml")
	if _, err := Render(source.String()); err == nil || !strings.Contains(err.Error(), "площадь SVG") {
		t.Fatalf("нет ограничения площади: %v", err)
	}
}

// Проверяется совместное
// действие цветов, переносов, нумерации, разделителя и многострочной заметки.
func TestPrintPreview(t *testing.T) {
	source, err := os.ReadFile("testdata/examples/print-preview.puml")
	if err != nil {
		t.Fatal(err)
	}
	svg := svgResult(t, string(source))
	for _, want := range []string{`fill="palegreen"`, `fill="lightblue"`, `fill="red"`, "1. /steps", "Студия", "print-api"} {
		if !strings.Contains(svg, want) {
			t.Errorf("нет %q", want)
		}
	}
}
func TestSequenceExamples(t *testing.T) {
	for _, tc := range []struct {
		name     string
		messages int
		labels   []string
	}{
		{"mail-delivery", 11, []string{`data-participant="landing" data-kind="entity"`, "Лендинг", "λ", "send-mail-api", "mail-consumer", `fill="green"`, `fill="gold"`, `fill="brown"`, `fill="orange"`, `fill="lightyellow"`, "1.1. Отправка", "1.10. Обработка", "1.11. Отправка"}},
		{"metric-configuration", 17, []string{`data-participant="demo.configuration"`, "settings-api", "Графический", "X-Mode:preview", "pageId, layout", "204 No Content", "17. Обработка"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			data, err := os.ReadFile("testdata/examples/" + tc.name + ".puml")
			if err != nil {
				t.Fatal(err)
			}
			svg := svgResult(t, string(data))
			if n := strings.Count(svg, `data-participant="`); n != 6 {
				t.Fatalf("ожидалось 6 участников, получено %d", n)
			}
			if n := strings.Count(svg, `marker-end="`); n != tc.messages {
				t.Fatalf("ожидалось %d стрелок, получено %d", tc.messages, n)
			}
			for _, label := range tc.labels {
				if !strings.Contains(svg, label) {
					t.Errorf("нет %q", label)
				}
			}
		})
	}
}

func TestParticipantColors(t *testing.T) {
	for _, value := range []string{"red", "PaleGreen", "lightblue", "fF0", "A1b2C3", "RebeccaPurple"} {
		svgResult(t, "@startuml\nparticipant A #"+value+"\n@enduml")
	}
	for _, value := range []string{"unknown", "12", "12345", "12345678", "url(http://test)", `red" onload="alert(1)`} {
		_, err := Render("@startuml\nparticipant A #" + value + "\n@enduml")
		if err == nil || !strings.Contains(err.Error(), "строка 2") {
			t.Fatalf("цвет %q принят: %v", value, err)
		}
	}
}
func TestNumberingControls(t *testing.T) {
	source := "@startuml\nautonumber\nA -> B: один\n== этап ==\nnote over A: заметка\nA -> A: два\nautonumber stop\nB --> A: без номера\nautonumber resume\nA -> B: три\nautonumber\nB -> A: снова один\n@enduml"
	svgResult(t, source)
	for _, bad := range []string{"1..1", "1.", "-1", "1.2.3.4", "1.1 foo", "99999999999999999999"} {
		if _, err := Render("@startuml\nautonumber " + bad + "\n@enduml"); err == nil || !strings.Contains(err.Error(), "строка 2") {
			t.Fatalf("неверная диагностика для autonumber %s: %v", bad, err)
		}
	}
}

func TestLibraryUsecases(t *testing.T) {
	source, err := os.ReadFile("testdata/examples/library-usecases.puml")
	if err != nil {
		t.Fatal(err)
	}
	svg := svgResult(t, string(source))
	for _, want := range []string{"Диаграмма вариантов использования", "<ellipse", "<circle", `data-line="5"`, `data-line="12"`} {
		if !strings.Contains(svg, want) {
			t.Errorf("нет %s", want)
		}
	}
	// Вертикальное направление и подписи связей используют тот же безопасный SVG.
	svgResult(t, strings.Replace(string(source), "left to right direction", "top to bottom direction", 1))
	svgResult(t, "@startuml\ntitle Проверка\nactor A\nrectangle \"Система\" {\nusecase \"<script>\" as U #lightblue\n}\nU ..> A: ответ\nU -> U: повтор\n@enduml")
}
func TestUsecaseDiagnostics(t *testing.T) {
	cases := []string{
		"rectangle {\nrectangle {\n}\n}", "rectangle {\nusecase U", "usecase U\nA --> U", "usecase U\nusecase U",
		"usecase U\n}", "rectangle {\nactor A\n}", "usecase U #unknown", "usecase U\nclass C",
	}
	for _, body := range cases {
		_, err := Render("@startuml\n" + body + "\n@enduml")
		if err == nil || !strings.Contains(err.Error(), "строка") {
			t.Fatalf("нет ошибки %q: %v", body, err)
		}
	}
	// Текст заметки не должен переключать парсер последовательностей.
	svg := svgResult(t, "@startuml\nparticipant A\nnote over A\nusecase Example\nend note\n@enduml")
	if strings.Contains(svg, "<ellipse") {
		t.Fatal("заметка сменила тип диаграммы")
	}
}

func TestNewExamples(t *testing.T) {
	for _, name := range []string{"tls-components", "order-reservation"} {
		t.Run(name, func(t *testing.T) {
			data, err := os.ReadFile("testdata/examples/" + name + ".puml")
			if err != nil {
				t.Fatal(err)
			}
			svg := svgResult(t, string(data))
			if name == "tls-components" {
				if strings.Count(svg, `data-kind="component"`) != 7 || strings.Count(svg, `data-kind="node"`) != 7 {
					t.Fatal("неверное число узлов")
				}
			} else {
				for _, want := range []string{`data-kind="database"`, `data-kind="queue"`, "else Заказ валиден", "else Остатки есть"} {
					if !strings.Contains(svg, want) {
						t.Errorf("нет %s", want)
					}
				}
			}
		})
	}
}

// Весь каталог — контракт совместимости. Незавершенный пользовательский исходник
// проверяется как ошибка, а завершенные файлы должны давать валидный SVG.
func TestCompletedCorpus(t *testing.T) {
	err := filepath.WalkDir("testdata", func(path string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if entry.IsDir() || filepath.Ext(path) != ".puml" {
			return nil
		}
		t.Run(path, func(t *testing.T) {
			data, err := os.ReadFile(path)
			if err != nil {
				t.Fatal(err)
			}
			text := string(data)
			if !strings.HasSuffix(strings.TrimSpace(text), "@enduml") {
				_, err := Render(text)
				if err == nil {
					t.Fatal("незавершенный исходник принят")
				}
				return
			}
			svgResult(t, text)
		})
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
}

func TestRepeatedDiagramTerminator(t *testing.T) {
	data, err := os.ReadFile("testdata/examples/concert-usecase.puml")
	if err != nil {
		t.Fatal(err)
	}
	s := string(data)
	got := svgResult(t, s)
	single := strings.TrimSuffix(s, "@enduml\n")
	if got != svgResult(t, single) || strings.Count(got, "<ellipse") != 2 || strings.Count(got, "<circle") != 2 || strings.Count(got, "marker-end=") != 2 || !strings.Contains(got, `data-line="6"`) {
		t.Fatal("повторный маркер изменил схему вариантов использования")
	}
	if got != svgResult(t, single+"' Конец\n\n@enduml\n@enduml\n") {
		t.Fatal("дубли с комментариями")
	}
	for _, extra := range []string{"usecase B", "@startuml\nusecase B", "!include other.puml"} {
		if _, err := Render(single + extra + "\n@enduml"); err == nil || !strings.Contains(err.Error(), "строка 14") {
			t.Errorf("команда после первой схемы %q: %v", extra, err)
		}
	}
}

func TestCloudInContextDiagram(t *testing.T) {
	svg := svgResult(t, `@startuml
actor "Пользователь мобильного приложения / SDK" as USER
component "Сервис" as SVC
cloud "Внешний профиль" as PROFILE
USER --> SVC : сохраняет сгенерированный аватар
SVC --> PROFILE : сохраняет аватар в профиле пользователя
@enduml`)
	for _, want := range []string{`data-kind="actor"`, `data-kind="component"`, `data-kind="cloud"`, `data-shape="cloud"`, "Внешний профиль", "сохраняет"} {
		if !strings.Contains(svg, want) {
			t.Errorf("нет %q", want)
		}
	}
	if strings.Count(svg, `marker-end="url(#open)"`) != 2 {
		t.Fatal("ожидались две связи")
	}
	// Облако само определяет тип схемы, даже если component не объявлен.
	svg = svgResult(t, "@startuml\nactor A\ncloud \"A & B\" as B #abcdef\nA --> B\n@enduml")
	if !strings.Contains(svg, "A &amp; B") || !strings.Contains(strings.ToLower(svg), "#abcdef") {
		t.Fatal("потеряны подпись или цвет облака")
	}
}
