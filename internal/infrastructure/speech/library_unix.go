//go:build linux || darwin

package speech

import (
	"path/filepath"
	"runtime"

	"github.com/ebitengine/purego"
)

func openLibrary(dir string) (uintptr, error) {
	name := "libvosk.so"
	if runtime.GOOS == "darwin" {
		name = "libvosk.dyld"
	}
	return purego.Dlopen(filepath.Join(dir, name), purego.RTLD_NOW|purego.RTLD_LOCAL)
}
