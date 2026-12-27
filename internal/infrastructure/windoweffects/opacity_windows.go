//go:build desktop && windows

package windoweffects

import (
	"errors"
	"golang.org/x/sys/windows"
	"os"
	"runtime"
	"unsafe"
)

var user32 = windows.NewLazySystemDLL("user32.dll")
var enumWindows = user32.NewProc("EnumWindows")
var getProcess = user32.NewProc("GetWindowThreadProcessId")
var getOwner = user32.NewProc("GetWindow")
var isVisible = user32.NewProc("IsWindowVisible")
var getStyle = user32.NewProc("GetWindowLongW")
var setStyle = user32.NewProc("SetWindowLongW")
var setAlpha = user32.NewProc("SetLayeredWindowAttributes")

// Win32 хранит callback до завершения процесса: создаем его один раз, а адрес
// результата передаем через LPARAM только на время синхронного EnumWindows.
var windowCallback = windows.NewCallback(func(hwnd, result uintptr) uintptr {
	var pid uint32
	getProcess.Call(hwnd, uintptr(unsafe.Pointer(&pid)))
	visible, _, _ := isVisible.Call(hwnd)
	owner, _, _ := getOwner.Call(hwnd, 4)
	if pid == uint32(os.Getpid()) && visible != 0 && owner == 0 {
		*(*uintptr)(unsafe.Pointer(result)) = hwnd
		return 0
	}
	return 1
})

func setOpacity(value float64) error {
	var target uintptr
	enumWindows.Call(windowCallback, uintptr(unsafe.Pointer(&target)))
	runtime.KeepAlive(&target)
	if target == 0 {
		return errors.New("окно Stroka еще не готово")
	}
	index := int32(-20)
	style, _, _ := getStyle.Call(target, uintptr(index))
	setStyle.Call(target, uintptr(index), style|0x80000)
	result, _, err := setAlpha.Call(target, 0, uintptr(value*255+.5), 2)
	if result == 0 {
		return err
	}
	return nil
}
