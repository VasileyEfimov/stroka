//go:build windows

package files

import "golang.org/x/sys/windows"

func moveExclusive(source, target string) error {
	from, e := windows.UTF16PtrFromString(source)
	if e != nil {
		return e
	}
	to, e := windows.UTF16PtrFromString(target)
	if e != nil {
		return e
	}
	// Без MOVEFILE_REPLACE_EXISTING Windows атомарно отказывает при занятом имени.
	return windows.MoveFile(from, to)
}
