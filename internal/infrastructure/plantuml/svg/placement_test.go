package svg

import "testing"

func TestLabelsStayOnOwnSegmentAndAvoidEachOther(t *testing.T) {
	var placement LabelPlacement
	placement.Avoid(0, 0, 100, 100)
	points := [][2]float64{{100, 50}, {500, 50}, {500, 350}, {100, 350}}
	x, y := placement.Place(points, "Первая подпись", 500, 200)
	x2, y2 := placement.Place(points, "Вторая подпись", 500, 200)
	w, h := LabelSize("Первая подпись")
	if x-w/2 < 24 || y-h/2 < 24 {
		t.Fatal("подпись вышла за холст", x, y)
	}
	if x == x2 && y == y2 {
		t.Fatal("подписи совпали")
	}
	if y != 50 && y != 350 && x != 500 {
		t.Fatal("подпись потеряла связь с маршрутом", x, y)
	}
}
