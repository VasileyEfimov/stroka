package graph

import (
	"reflect"
	"testing"
)

// Два соседних слоя имеют одинаковые колонки. Разные количества входящих
// и исходящих связей раньше давали один X для участков разных стрелок.
func TestPortsSeparateAlignedLayers(t *testing.T) {
	d := Diagram{Nodes: make([]Node, 6), Edges: []Edge{{From: 0, To: 2}, {From: 1, To: 3}, {From: 2, To: 4}, {From: 2, To: 5}, {From: 2, To: 4}, {From: 2, To: 5}}}
	for i := range d.Nodes {
		d.Nodes[i].Label = "Узел"
	}
	layout, err := arrange(d)
	if err != nil {
		t.Fatal(err)
	}
	ports, err := connectionPorts(d, layout)
	if err != nil {
		t.Fatal(err)
	}
	if ports[3][0].x == ports[4][1].x {
		t.Fatal("совпали вертикальные участки разных стрелок")
	}
	for i := 0; i < 20; i++ {
		again, err := connectionPorts(d, layout)
		if err != nil || !reflect.DeepEqual(ports, again) {
			t.Fatal("порты зависят от порядка обхода map", err)
		}
	}
}

func TestLaneGrid(t *testing.T) {
	d := Diagram{Nodes: []Node{{Lane: "Один"}, {Lane: "Два"}, {Lane: "Два"}, {Lane: "Один"}}, Edges: []Edge{{From: 0, To: 1}, {From: 0, To: 2}, {From: 1, To: 3}, {From: 2, To: 3}}}
	for _, dir := range []string{"down", "right"} {
		d.Options.Direction = dir
		l, err := arrange(d)
		if err != nil {
			t.Fatal(err)
		}
		for i, node := range l.boxes {
			lane := l.lanes[0]
			if i == 1 || i == 2 {
				lane = l.lanes[1]
			}
			if node.x < lane.x || node.y < lane.y || node.x+node.w > lane.x+lane.w || node.y+node.h > lane.y+lane.h {
				t.Fatal("шаг вне дорожки", dir, i)
			}
		}
		a, b := l.boxes[1], l.boxes[2]
		if b.x < a.x+a.w && b.y < a.y+a.h {
			t.Fatal("параллельные шаги перекрылись", dir)
		}
	}
}
