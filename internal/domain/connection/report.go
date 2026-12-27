package connection

import "context"

// Наблюдатель существует только во время одной операции. Контекст не
// содержит настроек клиента, а текст не записывается в журнал.
type observerKey struct{}

func WithReporter(ctx context.Context, report func(string)) context.Context {
	return context.WithValue(ctx, observerKey{}, report)
}

func Report(ctx context.Context, command string) {
	if report, ok := ctx.Value(observerKey{}).(func(string)); ok && ctx.Err() == nil && command != "" {
		report(command)
	}
}
