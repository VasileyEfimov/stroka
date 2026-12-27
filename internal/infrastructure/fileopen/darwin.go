//go:build desktop && darwin && cgo

package fileopen

/*
#cgo LDFLAGS: -framework Cocoa
#include <stdlib.h>
void open_document(const char *);
*/
import "C"
import "unsafe"

func openAssociated(path string) error {
	p := C.CString(path)
	defer C.free(unsafe.Pointer(p))
	C.open_document(p)
	return nil
}
