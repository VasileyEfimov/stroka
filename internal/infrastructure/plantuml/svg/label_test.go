package svg

import (
	"encoding/xml"
	"io"
	"strings"
	"testing"
)

func TestCompactLabelLines(t *testing.T) {
	var w strings.Builder
	WriteLabel(&w, 100, 100, "HTTP\\nдлинная подпись\\n\\n<script>", "middle")
	if strings.Contains(w.String(), "<script>") {
		t.Fatal("разметка не экранирована")
	}
	decoder := xml.NewDecoder(strings.NewReader("<svg>" + w.String() + "</svg>"))
	var widths []string
	for {
		token, err := decoder.Token()
		if err == io.EOF {
			break
		}
		if err != nil {
			t.Fatal(err)
		}
		if e, ok := token.(xml.StartElement); ok && e.Name.Local == "rect" {
			for _, a := range e.Attr {
				if a.Name.Local == "width" {
					widths = append(widths, a.Value)
				}
			}
		}
	}
	if len(widths) != 3 || widths[0] != "40.0" || widths[1] != "133.5" {
		t.Fatalf("подложки не соответствуют строкам: %v", widths)
	}
	if labelWidth("я") != labelWidth("A") || labelWidth("е\u0301") != labelWidth("e") || labelWidth("界") != 2*labelWidth("A") {
		t.Fatal("неверная ширина Unicode")
	}
}
