//go:build !windows && (!desktop || !cgo || (!linux && !darwin))

package fileclip

import "errors"

func Copy(string) error {
	return errors.New("системный буфер файлов доступен в настольной сборке")
}

func Paths() []string { return nil }
