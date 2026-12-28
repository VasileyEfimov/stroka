//go:build windows

package processes

import (
	"slices"
	"strconv"
	"strings"
	"unicode/utf16"
	"unsafe"
)

// PDH_FMT_COUNTERVALUE_ITEM_W для PDH_FMT_DOUBLE. Вместо перехода по
// адресу из нативного буфера проверяем смещение имени внутри этого буфера.
type pdhEngine struct {
	name   uintptr
	_      [8 - unsafe.Sizeof(uintptr(0))]byte
	status uint32
	_      uint32
	value  float64
}

func gpuEngineUsage(data []uint64, size, count uint32, pids []int) map[int]float64 {
	const stride = uint32(unsafe.Sizeof(pdhEngine{}))
	if count == 0 || count > size/stride || uint64(size) > uint64(len(data))*8 {
		return nil
	}
	start := unsafe.Pointer(&data[0])
	items := unsafe.Slice((*pdhEngine)(start), count)
	names := unsafe.Slice((*uint16)(start), size/2)
	wanted := make(map[int]bool, len(pids))
	for _, pid := range pids {
		wanted[pid] = true
	}
	type device struct {
		pid int
		id  string
	}
	peaks := map[device]float64{}
	for _, item := range items {
		// Только VALID_DATA и NEW_DATA. Нулевую нагрузку отличаем от
		// пропавшего экземпляра, ошибки драйвера и нечислового значения.
		if item.status > 1 || !(item.value >= 0 && item.value <= 100) {
			continue
		}
		offset := item.name - uintptr(start)
		if offset < uintptr(count*stride) || offset >= uintptr(size) || offset%2 != 0 {
			continue
		}
		name := names[offset/2:]
		end := slices.Index(name[:min(256, len(name))], 0)
		if end < 0 {
			continue
		}
		// pid_42_luid_0x00000000_0x0000abcd_phys_0_eng_1_engtype_3D
		instance, ok := strings.CutPrefix(string(utf16.Decode(name[:end])), "pid_")
		if !ok {
			continue
		}
		rawPID, tail, ok := strings.Cut(instance, "_luid_")
		pid, err := strconv.ParseUint(rawPID, 10, 32)
		if !ok || err != nil || pid == 0 || !wanted[int(pid)] {
			continue
		}
		id, engine, ok := strings.Cut(tail, "_eng_")
		if !ok || engine == "" || !strings.Contains(id, "_phys_") {
			continue
		}
		// Параллельные движки одной карты могут выполнять работу одновременно.
		// Вклад карты — её самый загруженный движок для данного процесса.
		key := device{int(pid), id}
		peaks[key] = max(peaks[key], item.value)
	}
	result := map[int]float64{}
	for key, value := range peaks {
		result[key.pid] += value
	}
	return result
}
