package fileclip

import (
	"errors"
	"runtime"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	user   = windows.NewLazySystemDLL("user32.dll")
	kernel = windows.NewLazySystemDLL("kernel32.dll")
)

// CF_HDROP содержит заголовок DROPFILES и список путей UTF-16 с двумя
// нулевыми символами в конце. После SetClipboardData память принадлежит ОС.
func Copy(path string) error {
	name, err := windows.UTF16FromString(path)
	if err != nil {
		return err
	}
	name = append(name, 0)
	const header = 20
	size := header + len(name)*2
	h, _, err := kernel.NewProc("GlobalAlloc").Call(0x42, uintptr(size))
	if h == 0 {
		return err
	}
	defer func() {
		if h != 0 {
			kernel.NewProc("GlobalFree").Call(h)
		}
	}()
	data, _, err := kernel.NewProc("GlobalLock").Call(h)
	if data == 0 {
		return err
	}
	buf := make([]byte, size)
	buf[0], buf[16] = header, 1
	copy(buf[header:], unsafe.Slice((*byte)(unsafe.Pointer(&name[0])), len(name)*2))
	kernel.NewProc("RtlMoveMemory").Call(data, uintptr(unsafe.Pointer(&buf[0])), uintptr(size))
	kernel.NewProc("GlobalUnlock").Call(h)
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	owner, _, _ := user.NewProc("GetForegroundWindow").Call()
	var pid uint32
	user.NewProc("GetWindowThreadProcessId").Call(owner, uintptr(unsafe.Pointer(&pid)))
	if owner == 0 || pid != windows.GetCurrentProcessId() {
		return errors.New("верните фокус окну Stroka")
	}
	open := user.NewProc("OpenClipboard")
	for i := 0; ; i++ {
		if ok, _, _ := open.Call(owner); ok != 0 {
			break
		}
		if i == 5 {
			return errors.New("буфер обмена занят")
		}
		time.Sleep(10 * time.Millisecond)
	}
	defer user.NewProc("CloseClipboard").Call()
	if ok, _, err := user.NewProc("EmptyClipboard").Call(); ok == 0 {
		return err
	}
	if ok, _, err := user.NewProc("SetClipboardData").Call(15, h); ok == 0 {
		return err
	}
	h = 0
	return nil
}

// CF_HDROP остаётся собственностью буфера, DragFinish здесь не вызываем.
func Paths() []string {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	if ok, _, _ := user.NewProc("OpenClipboard").Call(0); ok == 0 {
		return nil
	}
	defer user.NewProc("CloseClipboard").Call()
	h, _, _ := user.NewProc("GetClipboardData").Call(15)
	if h == 0 {
		return nil
	}
	query := windows.NewLazySystemDLL("shell32.dll").NewProc("DragQueryFileW")
	count, _, _ := query.Call(h, 0xffffffff, 0, 0)
	var paths []string
	for i := uintptr(0); i < count && i < 256; i++ {
		n, _, _ := query.Call(h, i, 0, 0)
		if n == 0 || n > 32767 {
			continue
		}
		buf := make([]uint16, n+1)
		if size, _, _ := query.Call(h, i, uintptr(unsafe.Pointer(&buf[0])), n+1); size == n {
			paths = append(paths, windows.UTF16ToString(buf))
		}
	}
	return paths
}
