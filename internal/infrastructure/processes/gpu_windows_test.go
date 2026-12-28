package processes

import (
	"maps"
	"math"
	"testing"
	"unicode/utf16"
	"unsafe"
)

func TestWindowsGPUEngineUsage(t *testing.T) {
	var item pdhEngine
	if unsafe.Sizeof(item) != 24 || unsafe.Offsetof(item.status) != 8 || unsafe.Offsetof(item.value) != 16 {
		t.Fatal("Нарушена раскладка PDH_FMT_COUNTERVALUE_ITEM_W")
	}
	const (
		device = "_luid_0x00000000_0x0000abcd_phys_0_eng_"
		render = device + "0_engtype_3D"
	)
	rows := []struct {
		name   string
		status uint32
		value  float64
	}{
		{"pid_42" + render, 1, 62.5},
		{"pid_42" + device + "1_engtype_Copy", 0, 41},
		{"pid_42_luid_0x00000000_0x0000abcd_phys_1_eng_0_engtype_3D", 1, 30},
		{"pid_42_luid_0x00000000_0x0000abce_phys_0_eng_0_engtype_3D", 1, 24},
		{"pid_43" + render, 0, 0},
		{"pid_44" + render, 0x800007d1, 0},
		{"pid_44" + render, 1, math.NaN()},
		{"pid_44" + render, 0, math.Inf(1)},
		{"pid_44" + render, 0, -1},
		{"pid_420" + render, 1, 90},
		{"pid_44_luid_x", 1, 95},
		{"_Total", 1, 99},
	}
	// Как в PDH, имена лежат после массива записей в том же буфере.
	data := make([]uint64, 64*len(rows))
	start := unsafe.Pointer(&data[0])
	items := unsafe.Slice((*pdhEngine)(start), len(rows))
	words := unsafe.Slice((*uint16)(start), 4*len(data))
	pos := len(rows) * 12
	for i, row := range rows {
		items[i] = pdhEngine{name: uintptr(unsafe.Pointer(&words[pos])), status: row.status, value: row.value}
		pos += copy(words[pos:], utf16.Encode([]rune(row.name))) + 1
	}
	read := func() map[int]float64 {
		return gpuEngineUsage(data, uint32(pos*2), uint32(len(rows)), []int{42, 43, 44})
	}
	if got := read(); !maps.Equal(got, map[int]float64{42: 116.5, 43: 0}) {
		t.Fatalf("Неверная загрузка GPU по PID: %v", got)
	}
	items[0].name = 0
	items[1].name++
	items[2].name = uintptr(start)
	items[3].name = uintptr(start) + uintptr(pos*2)
	if got := read(); !maps.Equal(got, map[int]float64{43: 0}) {
		t.Fatalf("Приняты имена вне границ буфера: %v", got)
	}
}

func TestWindowsGPUInvalidBuffer(t *testing.T) {
	for _, args := range [][2]uint32{{0, 0}, {24, 2}, {32, 1}, {24, math.MaxUint32}} {
		if got := gpuEngineUsage(make([]uint64, 3), args[0], args[1], []int{42}); len(got) != 0 {
			t.Fatalf("Повреждённые данные PDH приняты за загрузку: %v", got)
		}
	}
}
