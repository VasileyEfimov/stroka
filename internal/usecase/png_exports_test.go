package usecase

import (
	"bytes"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"hash/crc32"
	"image"
	"image/png"
	"path/filepath"
	"testing"
)

func pngFixture(t *testing.T) []byte {
	t.Helper()
	var b bytes.Buffer
	if err := png.Encode(&b, image.NewRGBA(image.Rect(0, 0, 3, 2))); err != nil {
		t.Fatal(err)
	}
	return b.Bytes()
}
func TestPNGValidation(t *testing.T) {
	data := pngFixture(t)
	url := "data:image/png;base64," + base64.StdEncoding.EncodeToString(data)
	decoded, err := DecodePNG(url)
	if err != nil || !bytes.Equal(decoded, data) {
		t.Fatal(err)
	}
	large := append([]byte(nil), data...)
	binary.BigEndian.PutUint32(large[16:20], 30000)
	binary.BigEndian.PutUint32(large[20:24], 30000)
	binary.BigEndian.PutUint32(large[29:33], crc32.ChecksumIEEE(large[12:29]))
	for _, invalid := range []string{"", "data:image/svg+xml;base64,AAAA", "data:image/png;base64,%%%", "data:image/png;base64," + base64.StdEncoding.EncodeToString(data[:40]), "data:image/png;base64," + base64.StdEncoding.EncodeToString(large)} {
		if _, err := DecodePNG(invalid); err == nil {
			t.Fatal("неверные данные приняты")
		}
	}
	storage := &memoryFiles{data: []byte("оригинал")}
	exports := NewPNGExports(storage)
	for _, path := range []string{"relative.png", filepath.Join(t.TempDir(), "source.puml")} {
		if err := exports.Save(path, data); err == nil {
			t.Fatal("неверный путь принят")
		}
	}
	path := filepath.Join(t.TempDir(), "image.PNG")
	if err := exports.Save(path, []byte("bad")); err == nil {
		t.Fatal("поврежденный PNG принят")
	}
	if string(storage.data) != "оригинал" {
		t.Fatal("оригинал изменен")
	}
	if err := exports.Save(path, data); err != nil || !bytes.Equal(storage.data, data) {
		t.Fatal(err)
	}
	storage.err = errors.New("нет места")
	if err := exports.Save(path, data); err == nil {
		t.Fatal("ошибка записи потеряна")
	}
}
