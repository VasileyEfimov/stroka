// Package class разбирает классы и перечисления независимо от других грамматик.
package class

type entity struct {
	id, label, kind, color string
	members                []string
	line                   int
}
type relation struct {
	from, to    int
	label, kind string
	line        int
}
type diagram struct {
	title     string
	entities  []entity
	relations []relation
}
