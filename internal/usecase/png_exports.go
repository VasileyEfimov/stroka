package usecase

import (
	"bytes"
	"encoding/base64"
	"errors"
	"image/png"
	"path/filepath"
	"strings"
)

const maxPNGBytes = 32 << 20

// PNGExports использует существующий порт Files, сохраняя атомарность реализации.
type PNGExports struct{ files Files }

func NewPNGExports(files Files) *PNGExports { return &PNGExports{files: files} }

// DecodePNG ограничивает память до декодирования пикселей и проверяет весь поток,
// чтобы поврежденный файл или подмена MIME не попадали на диск.
func DecodePNG(dataURL string) ([]byte, error) {
	const prefix = "data:image/png;base64,"
	if !strings.HasPrefix(dataURL, prefix) || len(dataURL) > len(prefix)+base64.StdEncoding.EncodedLen(maxPNGBytes) {
		return nil, errors.New("ожидается PNG размером не более 32 MiB")
	}
	data, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(dataURL, prefix))
	if err != nil {
		return nil, errors.New("поврежденные данные PNG")
	}
	config, err := png.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		return nil, errors.New("неверный формат PNG")
	}
	if config.Width <= 0 || config.Height <= 0 || config.Width > 32768 || config.Height > 32768 || int64(config.Width)*int64(config.Height) > 16_000_000 {
		return nil, errors.New("размер PNG превышает 32768 px или 16 млн пикселей")
	}
	if _, err = png.Decode(bytes.NewReader(data)); err != nil {
		return nil, errors.New("поврежденный поток PNG")
	}
	return data, nil
}
func (p *PNGExports) Save(path string, data []byte) error {
	if len(data) > maxPNGBytes {
		return errors.New("PNG превышает 32 MiB")
	}
	if !filepath.IsAbs(path) || !strings.EqualFold(filepath.Ext(path), ".png") {
		return errors.New("выберите абсолютный путь файла .png")
	}
	// Повторная проверка защищает сценарий независимо от вызывающего GUI-адаптера.
	if _, err := DecodePNG("data:image/png;base64," + base64.StdEncoding.EncodeToString(data)); err != nil {
		return err
	}
	return p.files.Write(path, data)
}
