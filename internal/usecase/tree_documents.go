package usecase

import (
	"bytes"
	"errors"
	"io"
	"net/http"
	"path/filepath"
	"strings"
	"unicode/utf8"

	"stroka/internal/domain"
)

// TreeDocument возвращает nil без ошибки для документов, которым нужен
// внешний просмотрщик. Открытие исходника, поиск и восстановление сеанса
// по-прежнему идут через Documents и никогда не запускают приложения.
func (w *Workspaces) TreeDocument(root, rel string) (*domain.Document, error) {
	w.mu.Lock()
	if root == "" || root != w.root || rel == "" {
		w.mu.Unlock()
		return nil, errors.New("выберите файл текущего пространства")
	}
	file, err := w.store.OpenTreeEntry(root, rel)
	w.mu.Unlock()
	if err != nil {
		return nil, err
	}
	defer file.Close()

	// Внутри draw.io может быть обычный XML, а PDF или RTF — корректный UTF-8.
	// CSV, TSV и файлы исходников остаются текстом.
	switch strings.ToLower(filepath.Ext(rel)) {
	case ".drawio", ".dio", ".pdf", ".doc", ".docx", ".docm", ".dotx", ".dotm", ".rtf",
		".xls", ".xlsx", ".xlsm", ".xlsb", ".xlt", ".xltx", ".xltm",
		".ppt", ".pptx", ".pptm", ".pps", ".ppsx", ".ppsm",
		".odt", ".ods", ".odp", ".odg", ".ott", ".ots", ".otp", ".pages", ".numbers":
		return nil, nil
	}
	path := filepath.Join(root, filepath.FromSlash(rel))
	format := documentFormat(path)
	var doc domain.Document
	var data []byte
	if format == "image" {
		data, err = io.ReadAll(io.LimitReader(file, imageLimit+1))
		if err == nil {
			doc, err = imageDocument(path, data)
		}
	} else {
		data, err = readTreeText(file)
		if err != nil || data == nil {
			return nil, err
		}
		doc, err = textDocument(path, format, data)
	}
	if err != nil {
		return nil, err
	}
	return &doc, nil
}

// Не считываем многогигабайтный архив целиком ради проверки первого блока.
// Между блоками переносим в следующую проверку неполный символ UTF-8.
// Пустой текст отличается от nil, обозначающего двоичный файл.
func readTreeText(file io.Reader) ([]byte, error) {
	const block = 32 << 10
	data := make([]byte, 0, block)
	checked := 0
	for {
		start := len(data)
		data = append(data, make([]byte, block)...)
		n, err := io.ReadFull(file, data[start:])
		if err != nil && err != io.EOF && err != io.ErrUnexpectedEOF {
			return nil, err
		}
		data = data[:start+n]
		// Последовательность кодов управления может быть корректным UTF-8
		// даже без нулевых байтов. Проверяем сигнатуру только в начале.
		if start == 0 && http.DetectContentType(data) == "application/octet-stream" {
			return nil, nil
		}
		end := len(data)
		if err == nil {
			last := end - 1
			for last > end-utf8.UTFMax && !utf8.RuneStart(data[last]) {
				last--
			}
			if !utf8.FullRune(data[last:]) {
				end = last
			}
		}
		if bytes.IndexByte(data[start:], 0) >= 0 || !utf8.Valid(data[checked:end]) {
			return nil, nil
		}
		if err != nil {
			return data, nil
		}
		checked = end
	}
}
