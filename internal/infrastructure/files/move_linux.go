//go:build linux

package files

import "golang.org/x/sys/unix"

// RENAME_NOREPLACE не перезаписывает объект, появившийся после проверки имени.
func moveExclusive(source, target string) error {
	return unix.Renameat2(unix.AT_FDCWD, source, unix.AT_FDCWD, target, unix.RENAME_NOREPLACE)
}
