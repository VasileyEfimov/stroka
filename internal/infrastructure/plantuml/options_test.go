package plantuml

import (
	"encoding/base64"
	"encoding/xml"
	"io"
	"os"
	"strconv"
	"strings"
	"stroka/internal/domain"
	"sync"
	"testing"
)

func optionSVG(t *testing.T, text string, o domain.DiagramOptions) string {
	t.Helper()
	result, err := RenderWithOptions(text, o)
	if err != nil {
		t.Fatal(err)
	}
	data, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(result, "data:image/svg+xml;base64,"))
	if err != nil {
		t.Fatal(err)
	}
	decoder := xml.NewDecoder(strings.NewReader(string(data)))
	for {
		_, err = decoder.Token()
		if err == io.EOF {
			break
		}
		if err != nil {
			t.Fatal(err)
		}
	}
	return string(data)
}
func dimensions(t *testing.T, document string) (int, int) {
	t.Helper()
	decoder := xml.NewDecoder(strings.NewReader(document))
	token, err := decoder.Token()
	if err != nil {
		t.Fatal(err)
	}
	root := token.(xml.StartElement)
	w, h := 0, 0
	for _, a := range root.Attr {
		if a.Name.Local == "width" {
			w, _ = strconv.Atoi(a.Value)
		}
		if a.Name.Local == "height" {
			h, _ = strconv.Atoi(a.Value)
		}
	}
	return w, h
}
func TestSequenceCompactOptions(t *testing.T) {
	text := "@startuml\ntitle заголовок для проверки\nparticipant \"Клиент\" as A\ndatabase \"Данные\" as B\nautonumber\nA -> B: сохранить\nactivate B\nnote over B: заметка для проверки\nB --> A: ответ\ndeactivate B\n@enduml"
	normal := optionSVG(t, text, domain.DiagramOptions{})
	w, h := dimensions(t, normal)
	if w >= 1080 {
		t.Fatalf("прежняя избыточная ширина: %d", w)
	}
	compact := optionSVG(t, text, domain.DiagramOptions{HorizontalSpacing: 50, VerticalSpacing: 50, ParticipantWidth: 120})
	cw, ch := dimensions(t, compact)
	if cw >= w || ch >= h {
		t.Fatalf("не уплотнилось %dx%d -> %dx%d", w, h, cw, ch)
	}
	hidden := optionSVG(t, text, domain.DiagramOptions{HideTitle: true, HideNotes: true, HideLifelines: true, HideActivations: true, Numbering: "off"})
	for _, value := range []string{"заголовок для проверки", "заметка для проверки", `data-lifeline="true"`, `data-activation="true"`, `1. сохранить`} {
		if strings.Contains(hidden, value) {
			t.Fatalf("не скрыто: %s", value)
		}
	}
	footer := optionSVG(t, text, domain.DiagramOptions{FooterParticipants: true, ReverseParticipants: true})
	if strings.Count(footer, `data-footer="true"`) != 2 {
		t.Fatal("не повторены участники")
	}
	numbered := optionSVG(t, strings.Replace(text, "autonumber\n", "", 1), domain.DiagramOptions{Numbering: "on"})
	if !strings.Contains(numbered, "1. сохранить") {
		t.Fatal("нет номера")
	}
}
func TestOptionsPaletteScaleAndText(t *testing.T) {
	text := "@startuml\nA -> B: literal #e2e8f0 & <data>\n@enduml"
	normal := optionSVG(t, text, domain.DiagramOptions{})
	w, h := dimensions(t, normal)
	dark := optionSVG(t, text, domain.DiagramOptions{Palette: "dark", Scale: 200, TransparentBackground: true})
	dw, dh := dimensions(t, dark)
	if dw != w*2 || dh != h*2 {
		t.Fatal("масштаб не изменил разрешение")
	}
	if !strings.Contains(dark, "literal #e2e8f0") || !strings.Contains(dark, "&lt;data&gt;") {
		t.Fatal("палитра изменила текст")
	}
	if !strings.Contains(dark, `width="100%" height="100%" fill="none"`) {
		t.Fatal("фон не прозрачен")
	}
	if !strings.Contains(dark, `fill="#e2e8f0"`) {
		t.Fatal("текст не оформлен темной палитрой")
	}
	mono := optionSVG(t, text, domain.DiagramOptions{Palette: "mono"})
	if strings.Contains(mono, `fill="#e2e8f0"`) {
		t.Fatal("заливка не монохромная")
	}
}
func TestGraphDirectionAndDetails(t *testing.T) {
	text := "@startuml\nclass A {\nsecretField\n}\nclass B\nA --> B\n@enduml"
	normal := optionSVG(t, text, domain.DiagramOptions{})
	right := optionSVG(t, text, domain.DiagramOptions{Direction: "right", HideDetails: true})
	if strings.Contains(right, "secretField") {
		t.Fatal("поля не скрыты")
	}
	if normal == right {
		t.Fatal("направление не изменилось")
	}
	rw, rh := dimensions(t, right)
	if rw <= rh {
		t.Fatalf("нет горизонтальной раскладки %dx%d", rw, rh)
	}
	compact := optionSVG(t, text, domain.DiagramOptions{Direction: "right", HorizontalSpacing: 50})
	cw, _ := dimensions(t, compact)
	wide := optionSVG(t, text, domain.DiagramOptions{Direction: "right", HorizontalSpacing: 180})
	ww, _ := dimensions(t, wide)
	if cw >= ww {
		t.Fatal("нет управления интервалом")
	}
}
func TestOptionsEveryEngineAndParallelIsolation(t *testing.T) {
	samples := []string{
		"participant A\nqueue B\nA -> B: привет", "usecase A\nusecase B\nA --> B", "component A\ncomponent B\nA --> B", "class A\nclass B\nA --> B", "start\n:действие;\nstop", "state A\nstate B\nA --> B: шаг", "entity A {\nid\n}\nentity B {\nid\n}\nA ||--o{ B",
	}
	profiles := []domain.DiagramOptions{{}, {HorizontalSpacing: 75, VerticalSpacing: 75, Direction: "right", Palette: "dark"}, {HorizontalSpacing: 150, VerticalSpacing: 150, Direction: "down", Palette: "mono", HideNotes: true}}
	type request struct {
		text     string
		options  domain.DiagramOptions
		expected string
	}
	var requests []request
	for _, sample := range samples {
		for _, options := range profiles {
			text := "@startuml\n" + sample + "\n@enduml"
			optionSVG(t, text, options)
			expected, err := RenderWithOptions(text, options)
			if err != nil {
				t.Fatal(err)
			}
			requests = append(requests, request{text, options, expected})
		}
	}
	var wg sync.WaitGroup
	for repeat := 0; repeat < 3; repeat++ {
		for _, r := range requests {
			wg.Add(1)
			go func(r request) {
				defer wg.Done()
				got, err := RenderWithOptions(r.text, r.options)
				if err != nil || got != r.expected {
					t.Errorf("запросы влияют друг на друга: %v", err)
				}
			}(r)
		}
	}
	wg.Wait()
}
func TestRealWorkflowCompact(t *testing.T) {
	original, err := os.ReadFile("testdata/examples/config-driven-workflow.puml")
	if err != nil {
		t.Fatal(err)
	}
	normal := optionSVG(t, string(original), domain.DiagramOptions{})
	w, _ := dimensions(t, normal)
	if w >= 3960 {
		t.Fatalf("участники остались прежней ширины: %d", w)
	}
	optionSVG(t, string(original), domain.DiagramOptions{HorizontalSpacing: 75, VerticalSpacing: 75, ParticipantWidth: 120})
	after, _ := os.ReadFile("testdata/examples/config-driven-workflow.puml")
	if string(after) != string(original) {
		t.Fatal("исходник изменен")
	}
}

func TestNoteRightOfReferenceFitsCanvas(t *testing.T) {
	text := "@startuml\nparticipant A\nparticipant B\nref \"Внешний шаг\" as external\nA -> B: x\nend ref\nnote right of external: правая заметка\n@enduml"
	document := optionSVG(t, text, domain.DiagramOptions{HorizontalSpacing: 50, ParticipantWidth: 120})
	width, _ := dimensions(t, document)
	decoder := xml.NewDecoder(strings.NewReader(document))
	for {
		token, err := decoder.Token()
		if err == io.EOF {
			break
		}
		if err != nil {
			t.Fatal(err)
		}
		element, ok := token.(xml.StartElement)
		if !ok || element.Name.Local != "rect" {
			continue
		}
		x, w := 0, 0
		for _, a := range element.Attr {
			if a.Name.Local == "x" {
				x, _ = strconv.Atoi(a.Value)
			}
			if a.Name.Local == "width" {
				w, _ = strconv.Atoi(a.Value)
			}
		}
		if x+w > width {
			t.Fatalf("заметка выходит за холст: %d+%d > %d", x, w, width)
		}
	}
}

func TestFooterIsInsideParticipantGroup(t *testing.T) {
	document := optionSVG(t, "@startuml\nbox \"backend\"\nparticipant A\nparticipant B\nend box\nA -> B: x\n@enduml", domain.DiagramOptions{FooterParticipants: true})
	decoder := xml.NewDecoder(strings.NewReader(document))
	groupBottom, footerBottom := 0, 0
	stack := []string{}
	for {
		token, err := decoder.Token()
		if err == io.EOF {
			break
		}
		if err != nil {
			t.Fatal(err)
		}
		switch e := token.(type) {
		case xml.StartElement:
			kind := ""
			if len(stack) > 0 {
				kind = stack[len(stack)-1]
			}
			for _, a := range e.Attr {
				if a.Name.Local == "data-sequence-box" {
					kind = "group"
				}
				if a.Name.Local == "data-footer" && a.Value == "true" {
					kind = "footer"
				}
			}
			stack = append(stack, kind)
			if e.Name.Local == "rect" {
				y, h := 0, 0
				for _, a := range e.Attr {
					if a.Name.Local == "y" {
						y, _ = strconv.Atoi(a.Value)
					}
					if a.Name.Local == "height" {
						h, _ = strconv.Atoi(a.Value)
					}
				}
				if kind == "group" {
					groupBottom = max(groupBottom, y+h)
				}
				if kind == "footer" {
					footerBottom = max(footerBottom, y+h)
				}
			}
		case xml.EndElement:
			stack = stack[:len(stack)-1]
		}
	}
	if footerBottom == 0 || footerBottom > groupBottom {
		t.Fatalf("нижние участники выходят из группы: %d > %d", footerBottom, groupBottom)
	}
}

func TestComponentGroupsAndOptions(t *testing.T) {
	data, err := os.ReadFile("testdata/examples/component-groups.puml")
	if err != nil {
		t.Fatal(err)
	}
	text := string(data)
	normal := optionSVG(t, text, domain.DiagramOptions{})
	for kind, want := range map[string]int{"actor": 1, "node": 2, "component": 4, "rectangle": 1, "frame": 1, "note": 4} {
		if got := strings.Count(normal, `data-kind="`+kind+`"`); got != want {
			t.Errorf("%s: получили %d, ожидали %d", kind, got, want)
		}
	}
	if strings.Count(normal, `marker-end="url(#open)"`) != 5 || !strings.Contains(normal, "&lt;script&gt; &amp;") {
		t.Fatal("потеряны связи или не экранирована заметка")
	}
	const icon = `width="16" height="10"`
	plain := svgResult(t, strings.Replace(text, "skinparam componentStyle rectangle", "", 1))
	if strings.Contains(normal, icon) || !strings.Contains(plain, icon) {
		t.Fatal("стиль компонента не меняется")
	}
	if normal != optionSVG(t, text, domain.DiagramOptions{Direction: "down"}) {
		t.Fatal("направление из исходника не применяется")
	}
	right := optionSVG(t, text, domain.DiagramOptions{Direction: "right"})
	if right == normal || right != svgResult(t, strings.Replace(text, "top to bottom", "left to right", 1)) {
		t.Fatal("явное направление должно переопределять исходник")
	}
	hidden := optionSVG(t, text, domain.DiagramOptions{HideNotes: true})
	_, h := dimensions(t, normal)
	_, hh := dimensions(t, hidden)
	if hh >= h || strings.Contains(hidden, `data-kind="note"`) || strings.Contains(hidden, "Сверка подписи") {
		t.Fatal("скрытые заметки остались на холсте")
	}
}

func TestComponentStyleSizing(t *testing.T) {
	const text = "@startuml\ntop to bottom direction\npackage P {\ncomponent A\ncomponent B\n}\ncomponent C\nA --> C\n@enduml"
	with := func(style string) string {
		return strings.Replace(text, "package P", "skinparam "+style+"\npackage P", 1)
	}
	normal := svgResult(t, text)
	w, h := dimensions(t, normal)
	for _, param := range []string{"padding 2", "margin 5", "nodeSep 20", "rankSep 30"} {
		cw, ch := dimensions(t, svgResult(t, with(param)))
		if cw > w || ch >= h {
			t.Errorf("%s: %d×%d вместо уменьшения %d×%d", param, cw, ch, w, h)
		}
	}
	small := with("defaultFontSize 10")
	fw, fh := dimensions(t, svgResult(t, small))
	if fw != (w*10+7)/14 || fh != (h*10+7)/14 {
		t.Fatalf("масштаб шрифта: %d×%d", fw, fh)
	}
	dw, dh := dimensions(t, optionSVG(t, small, domain.DiagramOptions{Scale: 200}))
	if dw != fw*2 || dh != fh*2 {
		t.Fatalf("масштаб экспорта: %d×%d", dw, dh)
	}
	if _, err := Render(with("defaultFontSize 256")); err == nil || !strings.Contains(err.Error(), "площадь SVG") {
		t.Fatal("масштаб обошёл лимит холста", err)
	}
}

func TestActivitySwimlanes(t *testing.T) {
	text := "@startuml\n|Клиент / SDK|\nstart\n:Запрос;\n|Сервис & <API>|\nif (Ответ?) then (нет)\n:Ошибка;\nstop\nelse (да)\nendif\n|Клиент / SDK|\n:Результат;\nstop\n@enduml"
	for _, dir := range []string{"down", "right"} {
		image := optionSVG(t, text, domain.DiagramOptions{Direction: dir})
		for _, want := range []string{"Клиент / SDK", "Сервис &amp; &lt;API&gt;", "Ошибка", "Результат", ">да<", ">нет<"} {
			if strings.Count(image, want) != 1 {
				t.Errorf("%s: потеря или повтор %q", dir, want)
			}
		}
		if strings.Count(image, `data-lane="true"`) != 2 {
			t.Fatal("повторная смена исполнителя создала дорожку")
		}
	}
	for _, bad := range []string{"||", "|  |", "|Незакрытая", "|Роль|ещё|"} {
		if _, err := Render("@startuml\n" + bad + "\nstart\nstop\n@enduml"); err == nil || !strings.Contains(err.Error(), "строка 2") {
			t.Errorf("%s: %v", bad, err)
		}
	}
}

func TestERBottomNotes(t *testing.T) {
	text := "@startuml\nhide circle\nskinparam linetype ortho\nentity \"Счёт\" as A {\n* id : bigint\n}\nentity B\nA ||--o{ B\nnote bottom of A\nСтрока & <tag>\nend note\nnote bottom of B: Вторая\n@enduml"
	image := svgResult(t, text)
	if strings.Count(image, `data-note="true"`) != 2 || !strings.Contains(image, "Строка &amp; &lt;tag&gt;") || !strings.Contains(image, "Вторая") {
		t.Fatal("утеряна заметка")
	}
	for _, opt := range []domain.DiagramOptions{{HideNotes: true}, {HideDetails: true, Direction: "right"}} {
		result := optionSVG(t, text, opt)
		if strings.Contains(result, "Вторая") == opt.HideNotes || strings.Contains(result, "bigint") == opt.HideDetails {
			t.Fatal("поля и заметки должны скрываться независимо")
		}
	}
	for _, bad := range []string{"note bottom of B: ошибка", "note bottom of A\nбез конца", "note bottom of A\n" + strings.Repeat("x\n", 31) + "end note", "hide unknown"} {
		if _, err := RenderWithOptions("@startuml\nentity A\n"+bad+"\n@enduml", domain.DiagramOptions{HideNotes: true}); err == nil {
			t.Errorf("принята конструкция %q", bad)
		}
	}
}
