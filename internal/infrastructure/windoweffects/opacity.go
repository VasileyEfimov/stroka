// Package windoweffects применяет эффект к собственному окну приложения.
package windoweffects

import "stroka/internal/domain"

// SetTransparency принимает процент прозрачности, оставляя минимум 85% видимости.
// Нативные обращения выполняются только в GUI-потоке соответствующей платформы.
func SetTransparency(percent int) error {
	opacity, err := domain.WindowOpacity(percent)
	if err != nil {
		return err
	}
	return setOpacity(opacity)
}
