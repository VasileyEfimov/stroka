package graph

import (
	"fmt"
	"strings"
)

func markerAttributes(start, end Marker) string {
	var b strings.Builder
	// Идентификаторы берутся только из перечисления, поэтому произвольные SVG-атрибуты исключены.
	if start >= ExactlyOne && start <= ZeroOrMore {
		fmt.Fprintf(&b, ` marker-start="url(#cardinality-%d)"`, start)
	}
	if end >= ExactlyOne && end <= ZeroOrMore {
		fmt.Fprintf(&b, ` marker-end="url(#cardinality-%d)"`, end)
	}
	return b.String()
}
func writeCardinalityMarkers(b *strings.Builder) {
	b.WriteString(`<defs>`)
	shapes := []string{
		`<path d="M14 -6V6 M22 -6V6"/>`,
		`<circle cx="6" cy="0" r="4" fill="#f8fafc"/><path d="M22 -6V6"/>`,
		`<path d="M4 -6V6 M22 -7L11 0L22 7"/>`,
		`<circle cx="5" cy="0" r="4" fill="#f8fafc"/><path d="M22 -7L11 0L22 7"/>`,
	}
	// Знак находится перед границей узла, а auto-start-reverse зеркалит начало связи.
	for i, shape := range shapes {
		fmt.Fprintf(b, `<marker id="cardinality-%d" viewBox="0 -9 24 18" refX="24" refY="0" markerWidth="24" markerHeight="18" markerUnits="userSpaceOnUse" orient="auto-start-reverse" overflow="visible"><g fill="none" stroke="#334155" stroke-width="1.5">%s</g></marker>`, i+1, shape)
	}
	b.WriteString(`</defs>`)
}
