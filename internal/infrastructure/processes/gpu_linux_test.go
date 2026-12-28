//go:build linux && (amd64 || arm64)

package processes

import (
	"maps"
	"os"
	"strconv"
	"testing"
	"unsafe"
)

func simulatedNVML(devices ...[]nvmlSample) nvmlAPI {
	return nvmlAPI{
		count: func(count *uint32) int32 {
			*count = uint32(len(devices))
			return 0
		},
		device: func(index uint32, device *uintptr) int32 {
			*device = uintptr(index + 1)
			return 0
		},
		samples: func(device uintptr, first *nvmlSample, count *uint32, since uint64) int32 {
			rows := devices[device-1]
			buf := unsafe.Slice(first, *count)
			*count = uint32(len(rows))
			if len(rows) == 0 {
				return 6
			}
			if len(rows) > len(buf) {
				return 7
			}
			copy(buf, rows)
			return 0
		},
	}
}

func TestNVMLWindow(t *testing.T) {
	var s nvmlSample
	if unsafe.Sizeof(s) != 32 || unsafe.Offsetof(s.timestamp) != 8 || unsafe.Offsetof(s.sm) != 16 {
		t.Fatal("Нарушена совместимость с nvmlProcessUtilizationSample_t")
	}
	api := simulatedNVML([]nvmlSample{
		{pid: 70, timestamp: 120, sm: 100},
		{pid: 7, timestamp: 120, sm: 68, memory: 12, enc: 60, dec: 36},
		{pid: 7, timestamp: 110, sm: 2},
		{pid: 8, timestamp: 112, sm: ^uint32(0)},
		{pid: 9, timestamp: 100, sm: 75},
	}, nil, []nvmlSample{
		{pid: 7, timestamp: 125, sm: 52},
		{pid: 8, timestamp: 125, sm: 34},
		{pid: 11, timestamp: 125, sm: 0},
	})
	got := api.usage([]int{7, 7, 8, 9, 10, 11}, 100)
	if !maps.Equal(got, map[int]float64{7: 120, 9: 0, 10: 0, 11: 0}) {
		t.Fatal(got)
	}
	// Есть свежие показания, но они относятся к другому окну.
	got = api.usage([]int{55}, 100)
	if !maps.Equal(got, map[int]float64{55: 0}) {
		t.Fatal(got)
	}
}

func TestNVMLUnavailable(t *testing.T) {
	for _, api := range []nvmlAPI{
		simulatedNVML(),
		simulatedNVML(nil),
		simulatedNVML([]nvmlSample{{pid: 2, timestamp: 99, sm: 90}}),
		simulatedNVML([]nvmlSample{{pid: 2, timestamp: 101, sm: 101}}),
	} {
		if got := api.usage([]int{2}, 100); got != nil {
			t.Fatal(got)
		}
	}
	for _, code := range []int32{0, 3, 4, 7, 999} {
		api := simulatedNVML(nil)
		api.samples = func(_ uintptr, _ *nvmlSample, count *uint32, _ uint64) int32 {
			*count = ^uint32(0)
			return code
		}
		if got := api.usage([]int{1}, 100); got != nil {
			t.Fatal(code, got)
		}
	}
}

func TestNVMLBufferGrowth(t *testing.T) {
	rows := make([]nvmlSample, 500)
	rows[499] = nvmlSample{pid: 3, timestamp: 120, sm: 19}
	api := simulatedNVML(rows)
	if got := api.usage([]int{3}, 100); !maps.Equal(got, map[int]float64{3: 19}) {
		t.Fatal(got)
	}
}

// Не требует GPU на машине сборки. Для аппаратной проверки передать PID
// запущенного теста CUDA с ненулевой загрузкой в STROKA_TEST_NVIDIA_PID.
func TestNVMLDriver(t *testing.T) {
	pid := os.Getpid()
	target := os.Getenv("STROKA_TEST_NVIDIA_PID")
	if target != "" {
		var err error
		pid, err = strconv.Atoi(target)
		if err != nil || pid <= 0 {
			t.Fatal(target)
		}
	}
	read := NewGPU()
	defer read(nil)
	got := read([]int{pid})
	t.Log("Загрузка GPU окна", got)
	if len(got) > 1 || target != "" && got[pid] <= 0 {
		t.Fatal(got)
	}
	read(nil)
	if read([]int{pid}) != nil {
		t.Fatal("Получены данные после закрытия NVML")
	}
}
