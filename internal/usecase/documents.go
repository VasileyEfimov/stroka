package usecase

import (
	"bytes"
	"encoding/base64"
	"encoding/xml"
	"errors"
	"image"
	_ "image/gif"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"io/fs"
	"net/http"
	"path/filepath"
	"strings"
	"stroka/internal/domain"
	"unicode/utf8"
)

// Files — порт хранения; конкретный способ доступа определяется внешним слоем.
type Files interface {
	Read(string) ([]byte, error)
	Write(string, []byte) error
}

type Documents struct{ files Files }

func NewDocuments(files Files) *Documents { return &Documents{files: files} }
func (d *Documents) Open(path string) (domain.Document, error) {
	return d.open(path, documentFormat(path))
}

// OpenText читает исходник по явной команде, включая SVG и специальные форматы Stroka.
func (d *Documents) OpenText(path string) (domain.Document, error) {
	return d.open(path, "text")
}

func (d *Documents) open(path, format string) (domain.Document, error) {
	data, err := d.files.Read(path)
	if err != nil {
		return domain.Document{}, err
	}
	if format == "image" {
		return imageDocument(path, data)
	}
	if bytes.IndexByte(data, 0) >= 0 {
		return domain.Document{}, errors.New("двоичный файл нельзя открыть как текст")
	}
	if !utf8.Valid(data) {
		return domain.Document{}, errors.New("файл должен быть в кодировке UTF-8")
	}
	return textDocument(path, format, data)
}

func imageDocument(path string, data []byte) (domain.Document, error) {
	mime, err := imageMIME(data)
	if err != nil {
		return domain.Document{}, err
	}
	return domain.Document{Path: path, Format: "image", ImageURL: "data:" + mime + ";base64," + base64.StdEncoding.EncodeToString(data)}, nil
}

func textDocument(path, format string, data []byte) (domain.Document, error) {
	if format == "mindmap" {
		if err := domain.ValidateMindmap(data); err != nil {
			return domain.Document{}, err
		}
	}
	return domain.Document{Path: path, Text: string(data), Format: format}, nil
}
func (d *Documents) Save(doc domain.Document) error {
	return d.save(doc, d.files.Write)
}

// Фоновая запись разрешена только хранилищу с проверкой исходного снимка.
func (d *Documents) Autosave(doc domain.Document, before string) error {
	writer, ok := d.files.(interface {
		WriteIfUnchanged(string, []byte, string) error
	})
	if !ok || !filepath.IsAbs(doc.Path) {
		return errors.New("автосохранение недоступно")
	}
	return d.save(doc, func(path string, data []byte) error {
		return writer.WriteIfUnchanged(path, data, before)
	})
}

func (d *Documents) save(doc domain.Document, write func(string, []byte) error) error {
	if doc.Path == "" {
		return errors.New("не выбран путь сохранения")
	}
	// Текстовый исходник SVG можно редактировать только в явно выбранном
	// текстовом режиме. Не затираем двоичный файл, даже если у него суффикс SVG.
	svgSource := doc.Format == "text" && strings.EqualFold(filepath.Ext(doc.Path), ".svg")
	if svgSource {
		if _, err := d.OpenText(doc.Path); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return err
		}
	}
	if doc.Format == "image" || documentFormat(doc.Path) == "image" && !svgSource {
		return errors.New("изображения доступны только для просмотра")
	}
	if doc.Format == "mindmap" && documentFormat(doc.Path) != "mindmap" {
		return errors.New("сохраните майнд-карту с расширением .stroka")
	}
	if documentFormat(doc.Path) == "mindmap" {
		if err := domain.ValidateMindmap([]byte(doc.Text)); err != nil {
			return err
		}
		if doc.Text == "" {
			doc.Text = domain.EmptyMindmap
		}
	}
	return write(doc.Path, []byte(doc.Text))
}

// Тип определяется по пути; неизвестные расширения читаются как обычный UTF-8.
func documentFormat(path string) string {
	switch strings.ToLower(filepath.Ext(path)) {
	case ".md", ".markdown":
		return "md"
	case ".stroka":
		return "mindmap"
	case ".puml":
		return "puml"
	case ".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".ico", ".svg":
		return "image"
	default:
		return "text"
	}
}

const imageLimit = 32 << 20

// Изображение передается только как data URL в изолированный img. Имя файла
// не определяет MIME: сигнатура проверяется до передачи данных в WebView.
func imageMIME(data []byte) (string, error) {
	if len(data) > imageLimit {
		return "", errors.New("изображение превышает 32 MiB")
	}
	mime := http.DetectContentType(data)
	switch mime {
	case "image/png", "image/jpeg", "image/gif":
		config, _, err := image.DecodeConfig(bytes.NewReader(data))
		if err != nil {
			return "", errors.New("не удалось прочитать изображение")
		}
		if config.Width <= 0 || config.Height <= 0 || int64(config.Width)*int64(config.Height) > 64_000_000 {
			return "", errors.New("изображение превышает 64 млн пикселей")
		}
		return mime, nil
	case "image/webp", "image/bmp", "image/x-icon":
		return mime, nil
	}
	// SVG проверяется XML-декодером и никогда не вставляется как HTML или inline SVG.
	decoder := xml.NewDecoder(bytes.NewReader(data))
	root, depth, closed := false, 0, false
	for {
		token, err := decoder.Token()
		if err == io.EOF {
			break
		}
		if err != nil {
			return "", errors.New("неподдерживаемое или поврежденное изображение")
		}
		switch token := token.(type) {
		case xml.StartElement:
			if depth == 0 {
				if root || token.Name.Local != "svg" || token.Name.Space != "http://www.w3.org/2000/svg" {
					return "", errors.New("неподдерживаемый формат изображения")
				}
				root = true
			}
			depth++
		case xml.EndElement:
			depth--
			if depth == 0 {
				closed = true
			}
		case xml.Directive:
			return "", errors.New("директивы XML в SVG не поддерживаются")
		case xml.CharData:
			if depth == 0 && strings.TrimSpace(string(token)) != "" {
				return "", errors.New("данные за границами SVG")
			}
		}
	}
	if root && closed {
		return "image/svg+xml", nil
	}
	return "", errors.New("неподдерживаемое или поврежденное изображение")
}
