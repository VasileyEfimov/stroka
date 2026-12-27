// Package i18n предоставляет нативному интерфейсу те же переводы, что и WebView.
package i18n

import (
	"embed"
	"encoding/json"
	"sync"
)

//go:embed *.json
var catalogs embed.FS

var loaded sync.Map

func dictionary(code string) map[string]string {
	if cached, ok := loaded.Load(code); ok {
		return cached.(map[string]string)
	}
	data, err := catalogs.ReadFile(code + ".json")
	if err != nil {
		return nil
	}
	var entries map[string]string
	if err := json.Unmarshal(data, &entries); err != nil {
		return nil
	}
	loaded.Store(code, entries)
	return entries
}

// T принимает только неизменяемые подписи приложения, без данных пользователя.
func T(code, key string) string {
	if code == "ru" || code == "" {
		return key
	}
	if translated := dictionary(code)[key]; translated != "" {
		return translated
	}
	if translated := dictionary("en")[key]; translated != "" {
		return translated
	}
	return key
}
