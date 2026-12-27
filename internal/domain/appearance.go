package domain

import "fmt"

const (
	MaxWindowTransparency = 15
	MaxWindowBlur         = 15
)

// WindowOpacity переводит процент прозрачности в непрозрачность окна для ОС.
func WindowOpacity(percent int) (float64, error) {
	if percent < 0 || percent > MaxWindowTransparency {
		return 0, fmt.Errorf("прозрачность окна должна быть от 0 до %d%%", MaxWindowTransparency)
	}
	return float64(100-percent) / 100, nil
}

// ValidateWindowBlur проверяет уровень размытия фона всего окна.
func ValidateWindowBlur(level int) error {
	if level < 0 || level > MaxWindowBlur {
		return fmt.Errorf("уровень размытия фона должен быть от 0 до %d", MaxWindowBlur)
	}
	return nil
}
