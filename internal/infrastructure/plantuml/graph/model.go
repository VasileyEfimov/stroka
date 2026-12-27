// Package graph размещает и рисует общие узлы ориентированного графа.
// Грамматики PlantUML и семантика ветвления остаются в движках class/activity.
package graph

import "stroka/internal/domain"

type Shape uint8

const (
	Box Shape = iota
	Decision
	Start
	End
	Fork
	Detach
)

type Node struct {
	Label, Fill string
	Lane        string
	Notes       []Note
	Body        []string
	Rows        []Row
	Shape       Shape
	Line        int
}
type Note struct {
	Text string
	Line int
}
type Edge struct {
	From, To               int
	Label, Style           string
	Line                   int
	StartMarker, EndMarker Marker
}
type Diagram struct {
	Options domain.DiagramOptions
	Title   string
	Nodes   []Node
	Edges   []Edge
}

// Row описывает строку графической таблицы, не зная синтаксиса полей PlantUML.
type Row struct {
	Text          string
	Divider, Bold bool
}

// Marker задает концевой графический знак кратности без доступа к грамматике.
type Marker uint8

const (
	NoMarker Marker = iota
	ExactlyOne
	OptionalOne
	OneOrMore
	ZeroOrMore
)
