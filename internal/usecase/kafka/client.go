// Пакет kafka проверяет запросы и выбирает диапазон сообщений независимо
// от протокола и драйвера брокера.
package kafka

import (
	"context"
	"errors"
	"fmt"
	"strconv"
	"strings"

	"stroka/internal/domain/connection"
)

type Reader interface {
	Open(context.Context, connection.Profile) (Session, error)
}

// Session принадлежит одной операции. Границы и сообщения запрашиваются
// через одно подключение без вступления в группу потребителей.
type Session interface {
	Topics(context.Context) (connection.Result, error)
	Partitions(ctx context.Context, topic string) (connection.Result, error)
	Bounds(ctx context.Context, topic string, partition int32) (first, end int64, err error)
	Messages(ctx context.Context, topic string, partition int32, start, end int64) (connection.Result, error)
	Close()
}

type Client struct{ Reader Reader }

func (c Client) Run(ctx context.Context, p connection.Profile, q connection.Query) (connection.Result, error) {
	var result connection.Result
	if err := ctx.Err(); err != nil {
		return result, err
	}
	var part int32
	var offset *int64
	switch q.Kind {
	case "topics":
	case "partitions", "messages":
		if strings.TrimSpace(q.Schema) == "" {
			return result, errors.New("Выберите топик Kafka")
		}
		if q.Kind == "messages" {
			id, err := strconv.ParseInt(strings.TrimSpace(q.Table), 10, 32)
			if err != nil || id < 0 {
				return result, errors.New("Укажите номер раздела Kafka")
			}
			part = int32(id)
			if text := strings.TrimSpace(q.Text); text != "" {
				value, err := strconv.ParseInt(text, 10, 64)
				if err != nil || value < 0 {
					return result, errors.New("Начальное смещение должно быть неотрицательным целым числом")
				}
				offset = &value
			}
		}
	default:
		return result, errors.New("Неизвестная операция Kafka")
	}

	session, err := c.Reader.Open(ctx, p)
	if err != nil {
		return result, err
	}
	defer session.Close()
	switch q.Kind {
	case "topics":
		result, err = session.Topics(ctx)
	case "partitions":
		result, err = session.Partitions(ctx, q.Schema)
	case "messages":
		result, err = messages(ctx, session, q.Schema, part, offset)
	}
	if ctx.Err() != nil {
		return connection.Result{}, ctx.Err()
	}
	return result, err
}

func messages(ctx context.Context, session Session, topic string, part int32, offset *int64) (connection.Result, error) {
	first, end, err := session.Bounds(ctx, topic, part)
	if err != nil {
		return connection.Result{}, err
	}
	if ctx.Err() != nil {
		return connection.Result{}, ctx.Err()
	}
	if first < 0 || end < first {
		return connection.Result{}, errors.New("Изменились границы раздела Kafka. Повторите запрос")
	}

	// Конечное смещение не входит в диапазон. Явный ноль отличается
	// от пустого поля, при котором нужны последние сто смещений.
	start := max(first, end-100)
	if offset != nil {
		start = *offset
		if start < first {
			return connection.Result{}, fmt.Errorf("Минимальное доступное смещение Kafka — %d", first)
		}
	}
	var result connection.Result
	if start >= end {
		result.Message = "В выбранном диапазоне нет сообщений"
	} else {
		result, err = session.Messages(ctx, topic, part, start, end)
		if err != nil {
			return connection.Result{}, err
		}
	}
	result.Columns = []string{"Смещение", "Время", "Ключ", "Значение", "Заголовки"}
	return result, nil
}
