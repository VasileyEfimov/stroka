// Package activity сохраняет семантику условий, завершений и параллельных ветвей.
package activity

type step struct {
	label, kind, lane string
	line              int
}
type flow struct {
	from, to int
	label    string
	line     int
}
type diagram struct {
	title string
	steps []step
	flows []flow
}
type tail struct {
	from  int
	label string
}
type block struct {
	kind    string
	entry   int
	exits   []tail
	hasElse bool
}
