//go:build !windows && (!darwin || !cgo)

package locale

import "testing"

func TestLocalePriority(t *testing.T) {
	for _, key := range []string{"LC_ALL", "LC_MESSAGES", "LANGUAGE", "LANG"} {
		t.Setenv(key, "")
	}
	if System() != "" {
		t.Fatal(System())
	}
	for _, pair := range [][2]string{{"LANG", "es_MX"}, {"LANGUAGE", "fr:es"}, {"LC_MESSAGES", "de_DE"}, {"LC_ALL", "ru_RU"}} {
		t.Setenv(pair[0], pair[1])
		if System() != pair[1] {
			t.Fatal(pair[0], System())
		}
	}
}
