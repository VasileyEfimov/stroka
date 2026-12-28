//go:build !lang_index

// Package indexbin предоставляет путь к индексатору только в сборках с Rust.
package indexbin

import "errors"

func Path() (string, error) {
	return "", errors.New("В этой сборке нет индексатора кода")
}

func Close() {}
