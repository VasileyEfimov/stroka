// Package entity разбирает ER-диаграммы независимо от грамматики классов.
package entity

type field struct {
	text               string
	divider, mandatory bool
}
type table struct {
	id, label, color string
	fields           []field
	notes            []note
	line             int
}
type note struct {
	text string
	line int
}
type relation struct {
	from, to           int
	left, right, label string
	dashed             bool
	line               int
}
type diagram struct {
	title     string
	tables    []table
	relations []relation
}
