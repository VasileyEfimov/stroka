//go:build linux && (amd64 || arm64)

package processes

import (
	"os"
	"runtime"
	"time"

	"github.com/ebitengine/purego"
	"stroka/internal/usecase/diagnostics"
)

// Двоичный формат nvmlProcessUtilizationSample_t. На 64-разрядных
// платформах перед отметкой времени есть выравнивание до восьми байт.
type nvmlSample struct {
	pid                  uint32
	timestamp            uint64
	sm, memory, enc, dec uint32
}

type nvmlAPI struct {
	count   func(*uint32) int32
	device  func(uint32, *uintptr) int32
	samples func(uintptr, *nvmlSample, *uint32, uint64) int32
}

// Библиотека поставляется с драйвером. Загружаем её один раз на время
// мониторинга из системных каталогов, без поиска в проекте или PATH.
func openNVML() uintptr {
	if _, err := os.Stat("/dev/nvidiactl"); err != nil {
		return 0
	}
	arch := "x86_64-linux-gnu"
	if runtime.GOARCH == "arm64" {
		arch = "aarch64-linux-gnu"
	}
	for _, dir := range []string{"/usr/lib/" + arch, "/usr/lib64", "/usr/lib", "/usr/lib/" + arch + "/nvidia/current", "/usr/lib64/nvidia"} {
		lib, err := purego.Dlopen(dir+"/libnvidia-ml.so.1", purego.RTLD_NOW|purego.RTLD_LOCAL)
		if err == nil {
			return lib
		}
	}
	return 0
}

func NewGPU() func([]int) map[int]float64 {
	unavailable := func([]int) map[int]float64 { return nil }
	lib := openNVML()
	if lib == 0 {
		return unavailable
	}
	bind := func(name string, target any) bool {
		symbol, err := purego.Dlsym(lib, name)
		if err != nil || symbol == 0 {
			return false
		}
		purego.RegisterFunc(target, symbol)
		return true
	}
	var api nvmlAPI
	var init, shutdown func() int32
	if !bind("nvmlInit_v2", &init) || !bind("nvmlShutdown", &shutdown) ||
		!bind("nvmlDeviceGetCount_v2", &api.count) ||
		!bind("nvmlDeviceGetHandleByIndex_v2", &api.device) ||
		!bind("nvmlDeviceGetProcessUtilization", &api.samples) || init() != 0 {
		purego.Dlclose(lib)
		return unavailable
	}
	// Вызовы монитора последовательны. После nil адреса функций уже
	// недействительны, в том числе при повторном закрытии.
	return func(pids []int) map[int]float64 {
		if lib == 0 {
			return nil
		}
		if pids == nil {
			shutdown()
			purego.Dlclose(lib)
			lib = 0
			return nil
		}
		since := time.Now().Add(-diagnostics.Interval).UnixMicro()
		return api.usage(pids, uint64(since))
	}
}

func (api nvmlAPI) usage(pids []int, since uint64) map[int]float64 {
	const (
		notFound         = 6
		insufficientSize = 7
	)
	var count uint32
	if len(pids) == 0 || api.count(&count) != 0 || count == 0 || count > 64 {
		return nil
	}
	totals := make(map[int]float64, len(pids))
	for _, pid := range pids {
		if pid > 0 {
			totals[pid] = 0
		}
	}

	// Один запрос на карту сразу для всех PID. При нехватке буфера
	// допускаем один повтор с ограничением памяти на случай сбоя драйвера.
	buf := make([]nvmlSample, 128)
	measured := false
	for i := range count {
		var device uintptr
		if api.device(i, &device) != 0 || device == 0 {
			return nil
		}
		n := uint32(len(buf))
		code := api.samples(device, &buf[0], &n, since)
		if code == insufficientSize && n > uint32(len(buf)) && n <= 8192 {
			buf = make([]nvmlSample, n)
			code = api.samples(device, &buf[0], &n, since)
		}
		if code == notFound {
			continue
		}
		if code != 0 || n > uint32(len(buf)) {
			return nil
		}

		// NVML перечисляет активные процессы. Учитываем только PID окна
		// и последний замер SM (3D и вычисления) каждой пары карта/PID.
		// Проценты занятости памяти и видеокодеков не суммируем с SM.
		latest := make(map[int]nvmlSample)
		for _, sample := range buf[:n] {
			if sample.timestamp <= since || sample.pid == 0 {
				continue
			}
			if sample.sm <= 100 {
				measured = true
			}
			pid := int(sample.pid)
			if _, wanted := totals[pid]; wanted && sample.timestamp > latest[pid].timestamp {
				latest[pid] = sample
			}
		}
		for pid, sample := range latest {
			if sample.sm > 100 {
				delete(totals, pid)
			} else {
				totals[pid] += float64(sample.sm)
			}
		}
	}
	// Ноль для отсутствующего PID имеет смысл, только если удалось
	// прочитать хотя бы один свежий счётчик. Иначе график оставит разрыв.
	if !measured {
		return nil
	}
	return totals
}
