package processes

import (
	"unsafe"

	"golang.org/x/sys/windows"
)

// Один запрос PDH принадлежит одному запуску мониторинга. Соседние замеры
// дают пару значений для вычисления процента без ожидания внутри чтения.
// Вызовы последовательные, nil закрывает запрос вместе со всеми счётчиками.
func NewGPU() func([]int) map[int]float64 {
	unavailable := func([]int) map[int]float64 { return nil }
	handle, err := windows.LoadLibraryEx("pdh.dll", 0, windows.LOAD_LIBRARY_SEARCH_SYSTEM32)
	if err != nil {
		return unavailable
	}
	dll := &windows.DLL{Name: "pdh.dll", Handle: handle}
	open, _ := dll.FindProc("PdhOpenQueryW")
	add, _ := dll.FindProc("PdhAddEnglishCounterW")
	collect, _ := dll.FindProc("PdhCollectQueryData")
	read, _ := dll.FindProc("PdhGetFormattedCounterArrayW")
	closeQuery, _ := dll.FindProc("PdhCloseQuery")
	if open == nil || add == nil || collect == nil || read == nil || closeQuery == nil {
		dll.Release()
		return unavailable
	}

	var query, counter uintptr
	status, _, _ := open.Call(0, 0, uintptr(unsafe.Pointer(&query)))
	if status != 0 {
		dll.Release()
		return unavailable
	}
	closeGPU := func() {
		if query != 0 {
			closeQuery.Call(query)
			query = 0
			dll.Release()
		}
	}
	// Английский путь работает и в локализованной Windows. Маска (*)
	// позволяет подхватывать новые процессы без запроса на каждый PID.
	path, _ := windows.UTF16PtrFromString(`\GPU Engine(*)\Utilization Percentage`)
	status, _, _ = add.Call(query, uintptr(unsafe.Pointer(path)), 0, uintptr(unsafe.Pointer(&counter)))
	if status != 0 {
		closeGPU()
		return unavailable
	}

	warm := false
	return func(pids []int) map[int]float64 {
		if pids == nil || query == 0 {
			closeGPU()
			return nil
		}
		status, _, _ := collect.Call(query)
		if status != 0 {
			warm = false
			return nil
		}
		if !warm || len(pids) == 0 {
			warm = true
			return nil
		}

		const (
			pdhFmtDouble = 0x200
			pdhMoreData  = 0x800007d2
		)
		// В буфере вместе с элементами лежат имена экземпляров UTF-16.
		// При смене размера до второго вызова пропускаем точку без повторов.
		var size, count uint32
		status, _, _ = read.Call(counter, pdhFmtDouble, uintptr(unsafe.Pointer(&size)), uintptr(unsafe.Pointer(&count)), 0)
		if uint32(status) != pdhMoreData || size == 0 || size > 4<<20 {
			return nil
		}
		data := make([]uint64, (size+7)/8)
		status, _, _ = read.Call(counter, pdhFmtDouble, uintptr(unsafe.Pointer(&size)), uintptr(unsafe.Pointer(&count)), uintptr(unsafe.Pointer(&data[0])))
		if status != 0 {
			return nil
		}
		return gpuEngineUsage(data, size, count, pids)
	}
}
