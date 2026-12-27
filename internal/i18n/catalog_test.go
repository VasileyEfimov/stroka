package i18n

import (
	"regexp"
	"slices"
	"strings"
	"testing"
)

func TestCatalogs(t *testing.T) {
	base := dictionary("en")
	if len(base) == 0 {
		t.Fatal("нет резервного словаря")
	}
	spec := regexp.MustCompile(`\{[0-9]+\}|%0?\d*[dwsqx%]`)
	tokens := func(v string) []string {
		parts := spec.FindAllString(v, -1)
		// Имена подстановок JS допускают перестановку. Порядок параметров Go фиксирован.
		if strings.Contains(v, "{0}") {
			slices.Sort(parts)
		}
		return parts
	}
	for _, code := range []string{"en", "fr", "de", "it", "es", "pt", "zh", "ja", "ko"} {
		t.Run(code, func(t *testing.T) {
			t.Parallel()
			data := dictionary(code)
			if len(data) != len(base) {
				t.Fatalf("переведено %d из %d", len(data), len(base))
			}
			for key := range base {
				v := data[key]
				if strings.TrimSpace(v) == "" || v == key || !slices.Equal(tokens(key), tokens(v)) {
					t.Errorf("проверить перевод %q → %q", key, v)
				}
			}
		})
	}
}

func TestFallback(t *testing.T) {
	if T("ru", "Язык") != "Язык" || T("ko", "Язык") != "언어" || T("nl", "Язык") != "Language" || T("en", "example.md") != "example.md" {
		t.Fatal("неверный выбор языка или подмена неизвестного текста")
	}
}
