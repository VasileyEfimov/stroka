package kafkaclient

import (
	"context"
	"encoding/pem"
	"errors"
	"net"
	"net/http/httptest"
	"reflect"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/twmb/franz-go/pkg/kfake"
	"github.com/twmb/franz-go/pkg/kgo"
	"github.com/twmb/franz-go/pkg/kmsg"

	"stroka/internal/domain/connection"
	"stroka/internal/usecase/kafka"
)

func broker(t *testing.T, opts ...kfake.Opt) (*kfake.Cluster, connection.Profile) {
	t.Helper()
	cluster, err := kfake.NewCluster(append([]kfake.Opt{
		kfake.NumBrokers(1), kfake.SeedTopics(2, "logs"), kfake.AllowAutoTopicCreation(),
	}, opts...)...)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(cluster.Close)
	host, rawPort, err := net.SplitHostPort(cluster.ListenAddrs()[0])
	if err != nil {
		t.Fatal(err)
	}
	port, err := strconv.Atoi(rawPort)
	if err != nil {
		t.Fatal(err)
	}
	return cluster, connection.Profile{Engine: "kafka", Host: host, Port: port}
}

func TestReadOnly(t *testing.T) {
	run := kafka.Client{Reader: Client{}}.Run
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
	cluster, p := broker(t)
	// Данные для проверки есть только в памяти локального имитатора.
	seed, err := kgo.NewClient(kgo.SeedBrokers(cluster.ListenAddrs()...), kgo.RecordPartitioner(kgo.ManualPartitioner()))
	if err != nil {
		t.Fatal(err)
	}
	records := make([]*kgo.Record, connection.MaxRows+2)
	for i := range records {
		records[i] = &kgo.Record{Topic: "logs", Partition: 1, Key: []byte("ключ"), Value: []byte(strconv.Itoa(i)), Headers: []kgo.RecordHeader{{Key: "k", Value: []byte("one")}, {Key: "k", Value: []byte("two")}}}
	}
	err = seed.ProduceSync(ctx, records...).FirstErr()
	seed.Close()
	if err != nil {
		t.Fatal(err)
	}

	var changed atomic.Bool
	cluster.Control(func(req kmsg.Request) (kmsg.Response, error, bool) {
		switch r := req.(type) {
		case *kmsg.MetadataRequest:
			if r.AllowAutoTopicCreation {
				changed.Store(true)
			}
		case *kmsg.OffsetCommitRequest, *kmsg.JoinGroupRequest, *kmsg.ProduceRequest, *kmsg.CreateTopicsRequest:
			changed.Store(true)
		}
		return nil, nil, false
	})

	result, err := run(ctx, p, connection.Query{Kind: "topics"})
	if err != nil || !reflect.DeepEqual(result.Rows, [][]string{{"logs", "2"}}) {
		t.Fatalf("Топики %+v %v", result, err)
	}
	result, err = run(ctx, p, connection.Query{Kind: "partitions", Schema: "logs"})
	if err != nil || len(result.Rows) != 2 || result.Rows[1][0] != "1" || result.Rows[1][1] != "0" {
		t.Fatalf("Разделы %+v %v", result, err)
	}

	q := connection.Query{Kind: "messages", Schema: "logs", Table: "1"}
	var reports []string
	reportCtx := connection.WithReporter(ctx, func(command string) { reports = append(reports, command) })
	result, err = run(reportCtx, p, q)
	want := []string{
		"Metadata(topics=\"logs\", allowAutoTopicCreation=false)",
		"ListOffsets(topic=\"logs\", partition=1, timestamp=-2)",
		"ListOffsets(topic=\"logs\", partition=1, timestamp=-1)",
		"Fetch(topic=\"logs\", partition=1, offset=402, endExclusive=502)",
	}
	if !reflect.DeepEqual(reports, want) {
		t.Errorf("Неверная последовательность для диапазона Kafka %q", reports)
	}
	if err != nil || len(result.Rows) != 100 || result.Truncated {
		t.Fatalf("Последние 100 сообщений %d %v %v", len(result.Rows), result.Truncated, err)
	}
	if row := result.Rows[0]; row[0] != "402" || row[1] == "" || row[2] != "ключ" || row[3] != "402" || row[4] != "k: one\nk: two" {
		t.Errorf("Неверное сообщение %q", row)
	}
	q.Text = "0"
	result, err = run(ctx, p, q)
	if err != nil || len(result.Rows) != connection.MaxRows || !result.Truncated || result.Rows[0][0] != "0" {
		t.Fatalf("Чтение с нуля %d %v %v", len(result.Rows), result.Truncated, err)
	}
	q.Table = "0"
	result, err = run(ctx, p, q)
	if err != nil || len(result.Rows) != 0 || result.Message == "" {
		t.Fatalf("Пустой раздел %+v %v", result, err)
	}
	q.Schema = "no_such_topic"
	if _, err := run(ctx, p, q); err == nil || cluster.TopicInfo(q.Schema) != nil || changed.Load() {
		t.Fatal("Клиент изменил топики или состояние группы")
	}
}

func TestTLSAndAuthentication(t *testing.T) {
	run := kafka.Client{Reader: Client{}}.Run
	// Стандартный тестовый сертификат содержит адрес 127.0.0.1.
	certServer := httptest.NewTLSServer(nil)
	defer certServer.Close()
	tlsConfig := certServer.TLS.Clone()
	tlsConfig.NextProtos = nil
	_, p := broker(t, kfake.TLS(tlsConfig), kfake.EnableSASL(), kfake.User("PLAIN", "tester", "testpass"))
	p.TLS, p.User, p.Password = true, "tester", "testpass"
	p.CA = string(pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: certServer.Certificate().Raw}))
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
	var commands []string
	ctx = connection.WithReporter(ctx, func(command string) { commands = append(commands, command) })
	if _, err := run(ctx, p, connection.Query{Kind: "topics"}); err != nil {
		t.Fatal(err)
	}
	p.Password = "wrong-secret"
	if _, err := run(ctx, p, connection.Query{Kind: "topics"}); err == nil || strings.Contains(err.Error(), p.Password) {
		t.Fatal("Неверная обработка ошибки авторизации")
	}
	const metadataOnly = "Metadata(topics=all, allowAutoTopicCreation=false)"
	if !reflect.DeepEqual(commands, []string{metadataOnly, metadataOnly}) {
		t.Error("В событиях обнаружены лишние данные авторизации")
	}
	p.TLS = false
	p.CA = ""
	if _, err := (Client{}).Open(ctx, p); err == nil {
		t.Fatal("SASL PLAIN без TLS")
	}
}

func TestCancellation(t *testing.T) {
	run := kafka.Client{Reader: Client{}}.Run
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
	defer cancel()
	cluster, p := broker(t)
	cluster.ControlKey(int16(kmsg.Metadata), func(kmsg.Request) (kmsg.Response, error, bool) {
		cancel()
		return nil, nil, true
	})
	if _, err := run(ctx, p, connection.Query{Kind: "topics"}); !errors.Is(err, context.Canceled) {
		t.Fatalf("Ошибка отмены %v", err)
	}
}

func TestPayload(t *testing.T) {
	if payload(nil) != "NULL" || payload([]byte{}) != "" || payload([]byte{0xff}) != "base64:/w==" {
		t.Error("Не различаются пустое, двоичное и отсутствующее значения")
	}
}
