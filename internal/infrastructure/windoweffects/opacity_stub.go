//go:build !desktop || (!linux && !windows && !darwin) || ((linux || darwin) && !cgo)

package windoweffects

import "errors"

func setOpacity(value float64) error {
	return errors.New("нативная прозрачность доступна в десктопной сборке")
}
