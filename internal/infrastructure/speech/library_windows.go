package speech

import (
	"path/filepath"

	"golang.org/x/sys/windows"
)

func openLibrary(dir string) (uintptr, error) {
	// Ищем зависимости только рядом с проверенной DLL и в системном каталоге.
	h, err := windows.LoadLibraryEx(filepath.Join(dir, "libvosk.dll"), 0, windows.LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR|windows.LOAD_LIBRARY_SEARCH_SYSTEM32)
	return uintptr(h), err
}
