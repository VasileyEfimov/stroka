package domain

import "testing"

func TestWindowOpacity(t *testing.T) {
	for percent, want := range map[int]float64{0: 1, 1: 0.99, 7: 0.93, 14: 0.86, 15: 0.85} {
		if got, err := WindowOpacity(percent); err != nil || got != want {
			t.Errorf("%d%%: ожидалось %.2f, получено %.2f, ошибка %v", percent, want, got, err)
		}
	}
	for _, percent := range []int{-1, 16, 80} {
		if _, err := WindowOpacity(percent); err == nil {
			t.Errorf("принята недопустимая прозрачность %d%%", percent)
		}
	}
}
