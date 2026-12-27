package component

import "stroka/internal/domain"

type node struct {
	id, label, kind, color string
	parent, line           int
	children               []int
	container, implicit    bool
}
type connection struct {
	from, to, line int
	label, arrow   string
}
type note struct {
	target     int
	side, text string
	line       int
}

// Размеры заданы в единицах базовой сетки SVG. Отступы не могут
// уменьшать место, зарезервированное для подписей и портов связей.
type style struct {
	fontSize, padding, margin, nodeSep, rankSep int
}

type diagram struct {
	style          style
	options        domain.DiagramOptions
	nodes          []node
	roots          []int
	links          []connection
	notes          []note
	title          string
	rectangleStyle bool
}

func (n node) heading() string {
	switch n.kind {
	case "container", "service":
		return "«" + n.kind + "»\n" + n.label
	}
	return n.label
}
