package svg

import (
	"strings"
	"testing"
)

func TestEscapingAndWrapping(t *testing.T) {
	var b strings.Builder
	WriteText(&b, 20, 20, `<script>alert("x")</script> & текст`, "start")
	if strings.Contains(b.String(), "<script>") || !strings.Contains(b.String(), "&lt;script&gt;") || !strings.Contains(b.String(), "&amp;") {
		t.Fatal(b.String())
	}
	for _, line := range TextLines(strings.Repeat("Я", 100)) {
		if len([]rune(line)) > 36 {
			t.Fatal("потерян лимит ширины")
		}
	}
}

func TestCyrillicAndWideTitle(t *testing.T) {
	label := "Платёж не подтверждён вовремя"
	if len(TextLines(label)) != 1 {
		t.Fatal("кириллица должна занимать одну ячейку", TextLines(label))
	}
	title := "Процесс проверки заявки: ветвления, параллелизм, обработка ошибок"
	if len(TitleLines(title)) != 1 {
		t.Fatal(TitleLines(title))
	}
	var b strings.Builder
	WriteTitle(&b, 400, title)
	if !strings.Contains(b.String(), `font-weight="700"`) {
		t.Fatal(b.String())
	}
}
