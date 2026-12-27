package kafkaclient

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/twmb/franz-go/pkg/kgo"
	"github.com/twmb/franz-go/pkg/kmsg"

	"stroka/internal/domain/connection"
)

func (s session) Bounds(ctx context.Context, name string, part int32) (int64, int64, error) {
	topics, err := metadata(ctx, s.Client, name)
	if err != nil {
		return 0, 0, err
	}
	for _, p := range topics[0].Partitions {
		if p.Partition != part || p.ErrorCode != 0 || p.Leader < 0 {
			continue
		}
		first, err := offset(ctx, s.Client, name, part, -2)
		if err != nil {
			return 0, 0, err
		}
		end, err := offset(ctx, s.Client, name, part, -1)
		return first, end, err
	}
	return 0, 0, errors.New("Раздел Kafka недоступен")
}

func (s session) Messages(ctx context.Context, name string, part int32, start, end int64) (connection.Result, error) {
	var result connection.Result
	// Одна запись на весь запрошенный диапазон, независимо от количества
	// сетевых пакетов, внутренних повторов и строк результата.
	connection.Report(ctx, fmt.Sprintf("Fetch(topic=%q, partition=%d, offset=%d, endExclusive=%d)", name, part, start, end))
	s.AddConsumePartitions(map[string]map[int32]kgo.Offset{name: {part: kgo.NewOffset().At(start)}})
	bytesLeft := connection.MaxBytes
	for {
		// После уплотнения журнала некоторые смещения могут отсутствовать.
		// Ограничиваем и ожидание последней, уже удалённой, записи.
		pollCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
		fetches := s.PollRecords(pollCtx, connection.MaxRows+1-len(result.Rows))
		waitErr := pollCtx.Err()
		cancel()
		if ctx.Err() != nil {
			return connection.Result{}, ctx.Err()
		}
		if errors.Is(waitErr, context.DeadlineExceeded) && fetches.NumRecords() == 0 {
			result.Message = "За 3 секунды новых данных в выбранном диапазоне не получено"
			return result, nil
		}
		if len(fetches.Errors()) != 0 {
			return connection.Result{}, errors.New("Не удалось прочитать сообщения Kafka. Проверьте права и доступность раздела")
		}
		for _, record := range fetches.Records() {
			if record.Offset >= end {
				return result, nil
			}
			if len(result.Rows) >= connection.MaxRows || len(record.Key)+len(record.Value) > bytesLeft {
				result.Truncated = true
				return result, nil
			}
			row := messageRow(record)
			for _, field := range row {
				bytesLeft -= len(field) + 3
			}
			if bytesLeft < 0 {
				result.Truncated = true
				return result, nil
			}
			result.Rows = append(result.Rows, row)
			if record.Offset >= end-1 {
				return result, nil
			}
		}
	}
}

func offset(ctx context.Context, client *kgo.Client, name string, part int32, which int64) (int64, error) {
	req := kmsg.NewListOffsetsRequest()
	p := kmsg.NewListOffsetsRequestTopicPartition()
	p.Partition, p.Timestamp = part, which
	req.Topics = []kmsg.ListOffsetsRequestTopic{{Topic: name, Partitions: []kmsg.ListOffsetsRequestTopicPartition{p}}}
	connection.Report(ctx, fmt.Sprintf("ListOffsets(topic=%q, partition=%d, timestamp=%d)", name, part, which))
	response, err := req.RequestWith(ctx, client)
	if err == nil {
		for _, topic := range response.Topics {
			if topic.Topic != name {
				continue
			}
			for _, entry := range topic.Partitions {
				if entry.Partition == part && entry.ErrorCode == 0 && entry.Offset >= 0 {
					return entry.Offset, nil
				}
			}
		}
	}
	return 0, errors.New("Не удалось получить границы раздела Kafka")
}

func messageRow(record *kgo.Record) []string {
	// Массив заголовков сохраняет их порядок и повторяющиеся имена.
	headers := make([]string, len(record.Headers))
	for i, header := range record.Headers {
		headers[i] = header.Key + ": " + payload(header.Value)
	}
	return []string{
		strconv.FormatInt(record.Offset, 10),
		record.Timestamp.Format(time.RFC3339Nano),
		payload(record.Key), payload(record.Value), strings.Join(headers, "\n"),
	}
}

func payload(v []byte) string {
	if v == nil {
		return "NULL"
	}
	if utf8.Valid(v) {
		return string(v)
	}
	return "base64:" + base64.StdEncoding.EncodeToString(v)
}
