package connections

import (
	"context"
	"errors"
	"strconv"
	"testing"
	"time"

	"stroka/internal/domain/connection"
)

type jobStore struct{ Store }

func (jobStore) Get(root, kind, id string) (connection.Profile, error) {
	return connection.Profile{ID: id, Name: "Пример", Engine: "redis", Driver: "go", Host: "localhost", Port: 6379}, nil
}

func TestCancelBeforeRun(t *testing.T) {
	service := New(jobStore{}, func(string) bool { return true })
	scope := Scope{Root: "первое", Kind: connection.DB}
	other := Scope{Root: "второе", Kind: connection.DB}
	calls := 0
	run := func(where Scope, operation string) error {
		_, err := service.Run(t.Context(), where, "0123456789abcdef0123456789abcdef", operation, connection.Query{},
			func(context.Context, connection.Profile, connection.Query) (connection.Result, error) {
				calls++
				return connection.Result{}, nil
			})
		return err
	}
	service.Cancel(scope, "a")
	service.Cancel(scope, "a")
	if err := run(other, "a"); err != nil {
		t.Fatal(err)
	}
	if err := run(scope, "b"); err != nil {
		t.Fatal(err)
	}
	if err := run(scope, "a"); !errors.Is(err, context.Canceled) || calls != 2 {
		t.Fatalf("ранняя отмена потеряна, вызовов %d, ошибка %v", calls, err)
	}
	if err := run(scope, "a"); err != nil || calls != 3 {
		t.Fatalf("повторная отметка отменила следующий запуск: %v", err)
	}
}

func TestEarlyCancellationBounds(t *testing.T) {
	service := New(jobStore{}, func(string) bool { return true })
	scope := Scope{Root: "проект", Kind: connection.DB}
	for i := 0; i <= maxEarlyCancels; i++ {
		service.Cancel(scope, strconv.Itoa(i))
	}
	if len(service.early) != maxEarlyCancels || len(service.jobs) != 0 {
		t.Fatal("ранние отмены превысили лимит или заняли места активных запросов")
	}
	service.early[0].expires = time.Time{}
	if service.consumeCancel(service.early[0].key) {
		t.Fatal("сработала просроченная отмена")
	}
	if !service.consumeCancel(key{scope, strconv.Itoa(maxEarlyCancels)}) {
		t.Fatal("потеряна последняя отмена")
	}
	service.Shutdown()
	service.Cancel(scope, "ещё")
	if len(service.early) != 0 {
		t.Fatal("после закрытия остались ранние отмены")
	}
}
