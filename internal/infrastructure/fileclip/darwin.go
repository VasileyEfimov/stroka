//go:build desktop && darwin && cgo

package fileclip

/*
#cgo LDFLAGS: -framework Cocoa
#include <stdlib.h>
int copy_file_url(const char *);
char *clipboard_file_paths(void);
*/
import "C"
import (
	"encoding/json"
	"errors"
	"unsafe"
)

func Copy(path string) error {
	p := C.CString(path)
	defer C.free(unsafe.Pointer(p))
	if C.copy_file_url(p) == 0 {
		return errors.New("не удалось передать файл в буфер обмена macOS")
	}
	return nil
}

func Paths() []string {
	raw := C.clipboard_file_paths()
	if raw == nil {
		return nil
	}
	defer C.free(unsafe.Pointer(raw))
	var paths []string
	if json.Unmarshal([]byte(C.GoString(raw)), &paths) != nil {
		return nil
	}
	return paths
}
