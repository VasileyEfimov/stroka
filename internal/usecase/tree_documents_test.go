package usecase

import (
	"bytes"
	"io"
	"strings"
	"testing"
	"testing/iotest"
)

func TestTreeTextBlocks(t *testing.T) {
	const block = 32 << 10
	for _, str := range []string{"", "одна строка", strings.Repeat("x", block), strings.Repeat("ж", block*3), strings.Repeat("x", block-1) + "я",
		strings.Repeat("x", block-1) + "🌿", strings.Repeat("x", block-2) + "🌿", strings.Repeat("x", block-3) + "🌿", strings.Repeat("x", block-4) + "🌿"} {
		data, err := readTreeText(strings.NewReader(str))
		if data == nil || err != nil || string(data) != str {
			t.Fatalf("байт %d, прочитано %d: %v", len(str), len(data), err)
		}
	}
	for _, str := range []string{"\x01\x02\x03", "\xff", "x\x00", strings.Repeat("x", block) + "\x00", strings.Repeat("x", block-1) + "\xf0", strings.Repeat("x", block-1) + "\xf0ok"} {
		if data, err := readTreeText(strings.NewReader(str)); err != nil || data != nil {
			t.Fatalf("бинарник принят за текст, байт %d: %v", len(data), err)
		}
	}
	// Ошибка чтения сама по себе не даёт разрешения на запуск обработчика.
	if _, err := readTreeText(iotest.ErrReader(io.ErrClosedPipe)); err != io.ErrClosedPipe {
		t.Fatal(err)
	}
	input := bytes.NewReader(make([]byte, block*10))
	if data, err := readTreeText(input); err != nil || data != nil || input.Len() != block*9 {
		t.Fatal("архив прочитан дальше первого блока", err)
	}
}
