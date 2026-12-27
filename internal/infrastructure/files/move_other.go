//go:build !linux && !darwin && !windows

package files

import "errors"

func moveExclusive(source, target string) error {
	return errors.New("безопасный перенос не поддерживается на этой ОС")
}
