package diagnostics

import (
	"math"
	"sync/atomic"
	"time"
)

// GPUFactory открывает системные счётчики на один период сбора.
// Чтение последовательное, nil вместо списка PID освобождает ресурсы.
type GPUFactory func() func([]int) map[int]float64

type gpuSource struct {
	open   GPUFactory
	active atomic.Bool
}

type gpuRequest struct {
	pids   []int
	result chan map[int]float64
}

// Даже зависший драйвер не должен блокировать редактор, остановку
// мониторинга или остальные метрики. На окно допускаем только один
// вызов в работе, включая повторное включение диагностики.
func (g *gpuSource) start() chan gpuRequest {
	if g.open == nil || !g.active.CompareAndSwap(false, true) {
		return nil
	}
	jobs := make(chan gpuRequest)
	go func() {
		defer g.active.Store(false)
		read := g.open()
		defer read(nil)
		for job := range jobs {
			job.result <- read(job.pids)
		}
	}()
	return jobs
}

func (p *Point) sampleGPU(jobs chan gpuRequest, stop <-chan struct{}, previous, now map[int]Process) {
	if jobs == nil {
		return
	}
	// Список формируется после отсечения чужих окон и отделения завершённых
	// команд Git. Драйвер получает копию PID, доступа к истории у него нет.
	ids := make([]int, 0, len(p.Rows))
	rows := make([]int, 0, len(p.Rows))
	for i, row := range p.Rows {
		if row.Exited {
			continue
		}
		if old, ok := previous[row.PID]; ok && old.Start != now[row.PID].Start {
			continue
		}
		ids = append(ids, row.PID)
		rows = append(rows, i)
	}
	if len(ids) == 0 {
		return
	}
	result := make(chan map[int]float64, 1)
	deadline := time.NewTimer(350 * time.Millisecond)
	defer deadline.Stop()
	select {
	case jobs <- gpuRequest{ids, result}:
	case <-stop:
		return
	case <-deadline.C:
		return
	}
	select {
	case usage := <-result:
		for _, i := range rows {
			row := &p.Rows[i]
			if value, ok := usage[row.PID]; ok && value >= 0 && !math.IsInf(value, 1) {
				row.GPU = &value
			}
		}
	case <-stop:
	case <-deadline.C:
	}
}
