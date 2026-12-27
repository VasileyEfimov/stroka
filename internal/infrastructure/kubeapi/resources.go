package kubeapi

import (
	"context"
	"net/url"
	"strconv"
	"strings"

	"stroka/internal/domain/connection"
)

// Декодируем только поля для таблицы, без env, томов и аннотаций пода.
type resource struct {
	Metadata struct{ Name string }
	Spec     struct {
		NodeName   string
		Containers []struct{ Name, Image string }
	}
	Status struct {
		Phase             string
		ContainerStatuses []containerStatus
	}
}
type containerStatus struct {
	Name         string
	Ready        bool
	RestartCount int
	State        struct {
		Running             *struct{}
		Waiting, Terminated *struct{ Reason string }
	}
}

func (s containerStatus) label() string {
	switch {
	case s.State.Running != nil:
		return "Running"
	case s.State.Waiting != nil:
		if s.State.Waiting.Reason != "" {
			return s.State.Waiting.Reason
		}
		return "Waiting"
	case s.State.Terminated != nil:
		if s.State.Terminated.Reason != "" {
			return s.State.Terminated.Reason
		}
		return "Terminated"
	default:
		return "—"
	}
}

type table struct {
	connection.Result
	size int
}

func (t *table) add(row ...string) bool {
	for _, cell := range row {
		t.size += len(cell) + 3
	}
	if len(t.Rows) >= connection.MaxRows || t.size > connection.MaxBytes {
		t.Truncated = true
		return false
	}
	t.Rows = append(t.Rows, row)
	return true
}

func list(ctx context.Context, p connection.Profile, path string, columns []string, row func(resource) []string) (connection.Result, error) {
	var response struct {
		Metadata struct{ Continue string }
		Items    []resource
	}
	if err := read(ctx, p, path, true, &response); err != nil {
		return connection.Result{}, err
	}
	var out table
	out.Columns = columns
	out.Truncated = response.Metadata.Continue != ""
	for _, item := range response.Items {
		if !out.add(row(item)...) {
			break
		}
	}
	return out.Result, nil
}
func (Client) Namespaces(ctx context.Context, p connection.Profile) (connection.Result, error) {
	return list(ctx, p, "", []string{"Пространство имён", "Статус"}, func(ns resource) []string { return []string{ns.Metadata.Name, ns.Status.Phase} })
}
func (Client) Pods(ctx context.Context, p connection.Profile, namespace string) (connection.Result, error) {
	return list(ctx, p, "/"+namespace+"/pods", []string{"Под", "Статус", "Готово", "Перезапуски", "Узел"}, func(pod resource) []string {
		ready, restarts := 0, 0
		for _, s := range pod.Status.ContainerStatuses {
			if s.Ready {
				ready++
			}
			restarts += s.RestartCount
		}
		return []string{pod.Metadata.Name, pod.Status.Phase, strconv.Itoa(ready) + "/" + strconv.Itoa(len(pod.Spec.Containers)), strconv.Itoa(restarts), pod.Spec.NodeName}
	})
}

func (Client) Containers(ctx context.Context, p connection.Profile, namespace, pod string) (connection.Result, error) {
	var item resource
	var out table
	if err := read(ctx, p, "/"+namespace+"/pods/"+pod, false, &item); err != nil {
		return out.Result, err
	}
	out.Columns = []string{"Контейнер", "Образ", "Состояние"}
	states := map[string]string{}
	for _, s := range item.Status.ContainerStatuses {
		states[s.Name] = s.label()
	}
	for _, container := range item.Spec.Containers {
		state := states[container.Name]
		if state == "" {
			state = "—"
		}
		if !out.add(container.Name, container.Image, state) {
			break
		}
	}
	return out.Result, nil
}

func (Client) Logs(ctx context.Context, p connection.Profile, namespace, pod, container string) (connection.Result, error) {
	var out table
	params := url.Values{"container": {container}, "tailLines": {"200"}, "limitBytes": {strconv.Itoa(connection.MaxBytes)}}
	data, err := get(ctx, p, "/"+namespace+"/pods/"+pod+"/log", params)
	if err != nil {
		return out.Result, err
	}
	out.Columns = []string{"Журнал · последние 200 строк"}
	if len(data) == 0 {
		return out.Result, nil
	}
	for line := range strings.SplitSeq(strings.TrimSuffix(string(data), "\n"), "\n") {
		if !out.add(strings.TrimSuffix(line, "\r")) {
			break
		}
	}
	return out.Result, nil
}
