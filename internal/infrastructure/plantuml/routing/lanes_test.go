package routing

import "testing"

func TestOccupiedIntervalsStaySeparate(t *testing.T) {
	var lanes Lanes
	if lanes.Claim(100, 200) != 0 {
		t.Fatal("первая полоса")
	}
	if lanes.Claim(50, 150) != 1 {
		t.Fatal("пересечение заняло ту же полосу")
	}
	if lanes.Claim(300, 220) != 0 {
		t.Fatal("свободный участок не переиспользован")
	}
	if lanes.Claim(205, 210) != 1 {
		t.Fatal("не выдержан зазор между интервалами")
	}
	if lanes.Claim(80, 80) != 0 {
		t.Fatal("нулевой участок занял полосу")
	}
	for _, used := range lanes {
		for i, a := range used {
			for j, b := range used {
				if i < j && a[0] < b[1]+12 && a[1] > b[0]-12 {
					t.Fatal("слияние на занятой полосе")
				}
			}
		}
	}
}
