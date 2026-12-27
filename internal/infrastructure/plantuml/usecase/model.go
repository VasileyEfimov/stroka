package usecase

import "stroka/internal/domain"

type node struct {
	id, label, kind, color string
	group, line            int
}
type boundary struct {
	label string
	line  int
}
type link struct {
	from, to, label, arrow string
	line                   int
}
type diagram struct {
	options   domain.DiagramOptions
	nodes     []node
	groups    []boundary
	links     []link
	leftRight bool
	title     string
}
