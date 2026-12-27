package microphone

import (
	"testing"
	"unsafe"
)

func TestWaveHeaderLayout(t *testing.T) {
	var h waveHeader
	word := unsafe.Sizeof(uintptr(0))
	if unsafe.Sizeof(h) != 4*word+16 || unsafe.Offsetof(h.flags) != 2*word+8 || unsafe.Offsetof(h.recorded) != word+4 {
		t.Fatal("поля WAVEHDR не соответствуют WinMM")
	}
	var format waveFormat
	if unsafe.Offsetof(format.extra) != 16 || unsafe.Offsetof(format.rate) != 4 || unsafe.Offsetof(format.bits) != 14 {
		t.Fatal("поля WAVEFORMATEX не соответствуют WinMM")
	}
}

func TestWaveFinalBuffers(t *testing.T) {
	// Обрабатываем очередь после waveInReset, не открывая устройство.
	var w waveInput
	w.next = len(w.buffers) - 1
	for i, n := range []int{640, 18} {
		b := &w.buffers[(w.next+i)%len(w.buffers)]
		b.header.flags = waveDone
		b.header.recorded = uint32(n)
	}
	var sizes []int
	if err := w.read(func(data []byte) { sizes = append(sizes, len(data)) }, false); err != nil {
		t.Fatal(err)
	}
	if len(sizes) != 2 || sizes[0] != 640 || sizes[1] != 18 {
		t.Fatal(sizes)
	}
}
