package fileopen

import (
	"path/filepath"
	"runtime"
	"unsafe"

	"golang.org/x/sys/windows"
)

// Порядок полей соответствует SHELLEXECUTEINFOW из shellapi.h.
type shellExecuteInfo struct {
	size, mask                        uint32
	window                            uintptr
	verb, file, parameters, directory *uint16
	show                              int32
	instance, idList, class, classKey uintptr
	hotKey                            uint32
	icon, process                     uintptr
}

func openAssociated(path string) error {
	suffix := filepath.Ext(path)
	if len(suffix) < 2 {
		return nil
	}
	ext, err := windows.UTF16PtrFromString(suffix)
	if err != nil {
		return err
	}
	shlwapi := windows.NewLazySystemDLL("shlwapi.dll")
	if unsafeType, _, _ := shlwapi.NewProc("AssocIsDangerous").Call(uintptr(unsafe.Pointer(ext))); unsafeType != 0 {
		return nil
	}

	// Проверяем регистрацию до ShellExecuteEx, иначе Windows предлагает
	// выбрать программу вручную. Не формируем командную строку из пути.
	const assocStrProgID = 20
	var id [512]uint16
	n := uint32(len(id))
	hr, _, _ := shlwapi.NewProc("AssocQueryStringW").Call(0, assocStrProgID, uintptr(unsafe.Pointer(ext)), 0, uintptr(unsafe.Pointer(&id[0])), uintptr(unsafe.Pointer(&n)))
	if hr != 0 || id[0] == 0 {
		return nil
	}
	file, err := windows.UTF16PtrFromString(path)
	if err != nil {
		return err
	}
	verb, _ := windows.UTF16PtrFromString("open")
	const noUI, noAsync = 0x400, 0x100
	request := shellExecuteInfo{mask: noUI | noAsync, verb: verb, file: file, show: windows.SW_SHOWNORMAL}
	request.size = uint32(unsafe.Sizeof(request))
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	if err := windows.CoInitializeEx(0, windows.COINIT_APARTMENTTHREADED); err == nil || err == windows.Errno(1) {
		defer windows.CoUninitialize()
	}
	ok, _, err := windows.NewLazySystemDLL("shell32.dll").NewProc("ShellExecuteExW").Call(uintptr(unsafe.Pointer(&request)))
	if ok == 0 && err != windows.ERROR_NO_ASSOCIATION && err != windows.ERROR_FILE_NOT_FOUND {
		return err
	}
	return nil
}
