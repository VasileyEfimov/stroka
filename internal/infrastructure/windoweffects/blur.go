package windoweffects

import "stroka/internal/domain"

// SetBlur меняет фон под окном. Нулевой уровень оставляет матовой только строку меню.
func SetBlur(level int) error {
	if err := domain.ValidateWindowBlur(level); err != nil {
		return err
	}
	return setBlur(float64(level) / domain.MaxWindowBlur)
}
