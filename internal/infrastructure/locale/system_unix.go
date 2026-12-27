//go:build !windows && (!darwin || !cgo)

// Пакет locale читает язык интерфейса операционной системы.
package locale

import "os"

func System() string {
	for _, name := range []string{"LC_ALL", "LC_MESSAGES", "LANGUAGE", "LANG"} {
		if value := os.Getenv(name); value != "" {
			return value
		}
	}
	return ""
}
