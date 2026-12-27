// Пакет kafkaclient читает метаданные и сообщения Kafka без группы потребителей.
package kafkaclient

import (
	"context"
	"errors"
	"net"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/twmb/franz-go/pkg/kgo"
	"github.com/twmb/franz-go/pkg/kmsg"
	"github.com/twmb/franz-go/pkg/sasl/plain"

	"stroka/internal/domain/connection"
	"stroka/internal/infrastructure/clienttls"
	"stroka/internal/usecase/kafka"
)

type Client struct{}

type session struct{ *kgo.Client }

func (Client) Open(ctx context.Context, p connection.Profile) (kafka.Session, error) {
	if p.Port == 0 {
		p.Port = 9092
	}
	if p.Host == "" || p.Port < 1 || p.Port > 65535 {
		return nil, errors.New("Проверьте адрес и порт брокера Kafka")
	}
	if !p.TLS && (p.Password != "" || p.User != "" || p.CA != "") {
		return nil, errors.New("Для авторизации и сертификата CA нужен TLS")
	}
	if p.User == "" && p.Password != "" {
		return nil, errors.New("Укажите пользователя Kafka для SASL PLAIN")
	}
	// Нет ConsumerGroup и AllowAutoTopicCreation. У каждого запроса свой
	// клиент, поэтому отмена не затрагивает чтение из другой вкладки.
	options := []kgo.Opt{
		kgo.WithContext(ctx),
		kgo.ClientID("Stroka"),
		kgo.SeedBrokers(net.JoinHostPort(p.Host, strconv.Itoa(p.Port))),
		kgo.DialTimeout(8 * time.Second),
		kgo.RequestRetries(1),
		kgo.BrokerMaxReadBytes(4 * connection.MaxBytes),
		kgo.MaxConcurrentFetches(1),
		kgo.FetchMaxBytes(connection.MaxBytes),
		kgo.FetchMaxPartitionBytes(connection.MaxBytes),
		kgo.FetchMaxWait(200 * time.Millisecond),
		kgo.ConsumeResetOffset(kgo.NoResetOffset()),
	}
	if p.TLS {
		tlsConfig, err := clienttls.TLSConfig(p)
		if err != nil {
			return nil, err
		}
		options = append(options, kgo.DialTLSConfig(tlsConfig))
	}
	if p.User != "" {
		options = append(options, kgo.SASL(plain.Auth{User: p.User, Pass: p.Password}.AsMechanism()))
	}
	client, err := kgo.NewClient(options...)
	if err != nil {
		return nil, errors.New("Не удалось настроить подключение Kafka")
	}
	return session{client}, nil
}

func metadata(ctx context.Context, client *kgo.Client, name string) ([]kmsg.MetadataResponseTopic, error) {
	req := kmsg.NewMetadataRequest()
	req.AllowAutoTopicCreation = false
	topicsLabel := "all"
	if name != "" {
		req.Topics = []kmsg.MetadataRequestTopic{{Topic: &name}}
		topicsLabel = strconv.Quote(name)
	}
	connection.Report(ctx, "Metadata(topics="+topicsLabel+", allowAutoTopicCreation=false)")
	response, err := req.RequestWith(ctx, client)
	if err != nil {
		return nil, errors.New("Не удалось прочитать метаданные Kafka. Проверьте адрес, TLS и авторизацию")
	}
	topics := make([]kmsg.MetadataResponseTopic, 0, len(response.Topics))
	for _, topic := range response.Topics {
		if topic.Topic == nil || topic.ErrorCode != 0 || (name != "" && *topic.Topic != name) {
			continue
		}
		topics = append(topics, topic)
	}
	if name != "" && len(topics) == 0 {
		return nil, errors.New("Топик Kafka не найден или недоступен")
	}
	return topics, nil
}

func (s session) Topics(ctx context.Context) (connection.Result, error) {
	topics, err := metadata(ctx, s.Client, "")
	if err != nil {
		return connection.Result{}, err
	}
	result := connection.Result{Columns: []string{"Топик", "Разделов"}}
	slices.SortFunc(topics, func(a, b kmsg.MetadataResponseTopic) int { return strings.Compare(*a.Topic, *b.Topic) })
	for _, topic := range topics {
		if len(result.Rows) >= connection.MaxRows {
			result.Truncated = true
			break
		}
		result.Rows = append(result.Rows, []string{*topic.Topic, strconv.Itoa(len(topic.Partitions))})
	}
	return result, nil
}

func (s session) Partitions(ctx context.Context, name string) (connection.Result, error) {
	topics, err := metadata(ctx, s.Client, name)
	if err != nil {
		return connection.Result{}, err
	}
	topic := topics[0]
	result := connection.Result{Columns: []string{"Раздел", "Лидер"}}
	slices.SortFunc(topic.Partitions, func(a, b kmsg.MetadataResponseTopicPartition) int { return int(a.Partition) - int(b.Partition) })
	for _, part := range topic.Partitions {
		if len(result.Rows) >= connection.MaxRows {
			result.Truncated = true
			break
		}
		leader := strconv.Itoa(int(part.Leader))
		if part.Leader < 0 || part.ErrorCode != 0 {
			leader = "Недоступен"
		}
		result.Rows = append(result.Rows, []string{strconv.Itoa(int(part.Partition)), leader})
	}
	return result, nil
}
