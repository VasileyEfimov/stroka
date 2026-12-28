package diagnostics

import (
	"maps"
	"math"
	"slices"
	"testing"
	"testing/synctest"
	"time"
)

func TestGPUWindow(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var sampled []int
		var closed int
		source := func() func([]int) map[int]float64 {
			return func(ids []int) map[int]float64 {
				if ids == nil {
					closed++
					return nil
				}
				sampled = ids
				return map[int]float64{1: 0, 2: math.NaN(), 3: math.Inf(1), 4: -1, 5: 53.5, 6: 100}
			}
		}
		m := New(1, func(int) (map[int]Process, bool) { return processes(), false }, source, func() map[int]int { return map[int]int{4: 1} }, nil)
		m.Configure(true, false, 1)
		synctest.Wait()
		points := m.Configure(true, true, 2)
		if len(points) != 1 || !slices.Equal(sampled, []int{1, 2, 3, 4, 5}) {
			t.Fatal(sampled, len(points))
		}
		got := map[int]float64{}
		for _, row := range points[0].Rows {
			if row.GPU != nil {
				got[row.PID] = *row.GPU
			}
		}
		if !maps.Equal(got, map[int]float64{1: 0, 5: 53.5}) {
			t.Fatal(got)
		}
		m.Close()
		synctest.Wait()
		if closed != 1 {
			t.Fatal(closed)
		}
	})
}

func TestGPUStalePID(t *testing.T) {
	src := gpuSource{open: func() func([]int) map[int]float64 {
		return func(ids []int) map[int]float64 {
			if ids != nil && !slices.Equal(ids, []int{2}) {
				t.Errorf("Переданы PID %v", ids)
			}
			return map[int]float64{1: 50, 2: 15}
		}
	}}
	jobs := src.start()
	defer close(jobs)
	point := Point{Rows: []Usage{{PID: 1}, {PID: 2, Exited: true}, {PID: 2}}}
	point.sampleGPU(jobs, nil, map[int]Process{1: {Start: 1}}, map[int]Process{1: {Start: 2}, 2: {}})
	if point.Rows[0].GPU != nil || point.Rows[1].GPU != nil || point.Rows[2].GPU == nil || *point.Rows[2].GPU != 15 {
		t.Fatal(point.Rows)
	}
}

func TestGPUDriverTimeout(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		delayed := make(chan struct{})
		opened, closed := 0, 0
		m := New(1, func(int) (map[int]Process, bool) { return processes(), false }, func() func([]int) map[int]float64 {
			opened++
			return func(ids []int) map[int]float64 {
				if ids == nil {
					closed++
					return nil
				}
				<-delayed
				return map[int]float64{1: 15}
			}
		}, func() map[int]int { return nil }, func(int, *Point) {})
		m.Configure(true, false, 1)
		time.Sleep(Interval + time.Second)
		synctest.Wait()
		points := m.Configure(true, true, 2)
		if len(points) != 2 || points[0].Rows[0].GPU != nil || points[1].Rows[0].CPU == nil {
			t.Fatal("Драйвер заблокировал замеры")
		}
		m.Configure(false, false, 3)
		m.Configure(true, false, 4)
		synctest.Wait()
		if opened != 1 {
			t.Fatal(opened)
		}
		close(delayed)
		synctest.Wait()
		time.Sleep(Interval)
		synctest.Wait()
		m.Close()
		synctest.Wait()
		if closed != 2 || opened != 2 || points[0].Rows[0].GPU != nil {
			t.Fatal("Просроченный ответ", opened, closed)
		}
	})
}
