package domain

import (
	"strings"
	"testing"
)

func TestMindmapValidation(t *testing.T) {
	valid := `{"type":"stroka-mindmap","version":1,"nodes":[{"id":"a","x":40,"y":60,"text":"Русский текст","children":["Один","Два"]},{"id":"b","x":400,"y":100,"text":"","children":[]}],"edges":[{"id":"e","from":"a","to":"b"}]}`
	for _, text := range []string{"", EmptyMindmap, valid} {
		if err := ValidateMindmap([]byte(text)); err != nil {
			t.Fatal(err)
		}
	}
	for _, text := range []string{"null", "{}", valid + "{}", strings.Replace(valid, `"type":`, `"Type":`, 1), strings.Replace(valid, `"text":"Русский текст",`, "", 1), strings.Replace(valid, `"text":"Русский текст"`, `"text":null`, 1), strings.Replace(valid, `"children":["Один","Два"]`, `"children":[null]`, 1), string([]byte{0xff}), strings.Replace(valid, `"version":1`, `"version":2`, 1), strings.Replace(valid, `"x":40`, `"x":-1`, 1), strings.Replace(valid, `"to":"b"`, `"to":"missing"`, 1), strings.Replace(valid, `"id":"b"`, `"id":"a"`, 1), strings.Replace(valid, `"children":[]`, `"children":null`, 1), strings.Replace(valid, `"version":1`, `"extra":1,"version":1`, 1)} {
		if ValidateMindmap([]byte(text)) == nil {
			t.Fatalf("Принят поврежденный документ: %s", text)
		}
	}
}
