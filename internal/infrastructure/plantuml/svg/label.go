package svg

import (
	"fmt"
	"io"
	"strings"
	"unicode"
)

// labelWidth соответствует моноширинному шрифту 14 px из Start. Кириллица
// занимает одну ячейку; широкие символы CJK — две, комбинируемые знаки — ноль.
// Небольшой запас покрывает округление метрик без прежней подложки 330 px.
func labelWidth(line string) float64 {
	cells := 0
	for _, r := range line {
		switch {
		case unicode.Is(unicode.Mn, r) || unicode.Is(unicode.Me, r) || unicode.Is(unicode.Cf, r):
		case r == '\t':
			cells += 4
		case r >= 0x1100 && (r <= 0x115f || r >= 0x2e80 && r <= 0xa4cf || r >= 0xac00 && r <= 0xd7a3 || r >= 0xf900 && r <= 0xfaff || r >= 0xfe10 && r <= 0xfe6f || r >= 0xff01 && r <= 0xff60 || r >= 0xffe0 && r <= 0xffe6 || r >= 0x1f300):
			cells += 2
		default:
			cells++
		}
	}
	return float64(cells) * 8.5
}

// WriteLabel маскирует линии только непосредственно под каждой строкой текста.
// Пустая строка не закрывает стрелку, короткая строка не наследует ширину длинной.
func WriteLabel(w io.Writer, x, y float64, label, anchor string) {
	lines := TextLines(label)
	for i, line := range lines {
		if strings.TrimSpace(line) == "" {
			continue
		}
		width := labelWidth(line)
		left := x
		switch anchor {
		case "middle":
			left -= width / 2
		case "end":
			left -= width
		}
		baseline := y + float64(i*20)
		fmt.Fprintf(w, `<g data-arrow-label="true"><rect x="%.1f" y="%.1f" width="%.1f" height="18" fill="#f8fafc" stroke="none"/>`, left-3, baseline-14, width+6)
		WriteText(w, x, baseline, line, anchor)
		io.WriteString(w, `</g>`)
	}
}

// LabelSize возвращает размеры всей подписи с теми же переносами и запасом,
// что WriteLabel; раскладка использует их до выбора свободной полосы.
func LabelSize(label string) (width, height float64) {
	if strings.TrimSpace(label) == "" {
		return 0, 0
	}
	lines := TextLines(label)
	for _, line := range lines {
		width = max(width, labelWidth(line)+6)
	}
	return width, float64(len(lines) * 20)
}
