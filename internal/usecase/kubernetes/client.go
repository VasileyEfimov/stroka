// Пакет kubernetes отвечает за навигацию по ресурсам и ограничение выборки.
package kubernetes

import (
	"context"
	"errors"
	"regexp"

	"stroka/internal/domain/connection"
)

type Reader interface {
	Namespaces(context.Context, connection.Profile) (connection.Result, error)
	Pods(context.Context, connection.Profile, string) (connection.Result, error)
	Containers(context.Context, connection.Profile, string, string) (connection.Result, error)
	Logs(context.Context, connection.Profile, string, string, string) (connection.Result, error)
}

type Client struct{ Reader Reader }

var resourceName = regexp.MustCompile(`^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$`)

func (c Client) Run(ctx context.Context, p connection.Profile, q connection.Query) (connection.Result, error) {
	if q.Kind == "namespaces" {
		return c.Reader.Namespaces(ctx, p)
	}
	if resourceName.MatchString(q.Schema) {
		if q.Kind == "pods" {
			return c.Reader.Pods(ctx, p, q.Schema)
		}
		if resourceName.MatchString(q.Table) {
			if q.Kind == "containers" {
				return c.Reader.Containers(ctx, p, q.Schema, q.Table)
			}
			if q.Kind == "logs" && resourceName.MatchString(q.Text) {
				return c.Reader.Logs(ctx, p, q.Schema, q.Table, q.Text)
			}
		}
	}
	return connection.Result{}, errors.New("выберите ресурс Kubernetes из списка")
}
