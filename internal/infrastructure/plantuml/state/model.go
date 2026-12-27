// Package state реализует самостоятельную грамматику и компоновку состояний.
package state

import "stroka/internal/domain"

type node struct {
	id, label                   string
	parent                      int
	compound, terminal, initial bool
}
type edge struct {
	from, to int
	label    string
}
type note struct {
	target     int
	side, text string
}
type diagram struct {
	options              domain.DiagramOptions
	title                string
	hideEmptyDescription bool
	nodes                []node
	edges                []edge
	notes                []note
}
type box struct{ x, y, w, h float64 }
