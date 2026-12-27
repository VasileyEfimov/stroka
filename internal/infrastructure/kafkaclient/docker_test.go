package kafkaclient

import (
	"context"
	"net"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"testing"
	"time"

	"stroka/internal/domain/connection"
	"stroka/internal/usecase/kafka"
)

// TestKafkaDocker запускают отдельно с STROKA_TEST_KAFKA_DOCKER=1.
// Все тестовые данные, настройки и ключи остаются в одноразовом контейнере.
// Для подготовки используется только его внутренний listener на loopback.
func TestKafkaDocker(t *testing.T) {
	run := kafka.Client{Reader: Client{}}.Run
	if os.Getenv("STROKA_TEST_KAFKA_DOCKER") != "1" {
		t.Skip("Отдельная проверка с Docker")
	}
	const image = "confluentinc/cp-kafka:7.0.1"
	ctx, cancel := context.WithTimeout(t.Context(), 2*time.Minute)
	defer cancel()
	docker := func(args ...string) string {
		t.Helper()
		output, err := exec.CommandContext(ctx, "docker", args...).Output()
		if err != nil {
			if e, ok := err.(*exec.ExitError); ok {
				t.Fatalf("docker %s: %v, %s", args[0], err, e.Stderr)
			}
			t.Fatal(err)
		}
		return strings.TrimSpace(string(output))
	}
	// Не загружаем образ автоматически и не меняем настройки Docker.
	docker("image", "inspect", "--format", "{{.Id}}", image)
	ln, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := ln.Addr().(*net.TCPAddr).Port
	ln.Close()
	external := strconv.Itoa(port)
	id := docker("run", "--rm", "-d", "--label", "stroka.test=kafka",
		"-p", "127.0.0.1:"+external+":29092",
		"-e", "HOST_PORT="+external, "-e", "KAFKA_HEAP_OPTS=-Xms128m -Xmx512m",
		"--entrypoint", "/bin/bash", image, "-ec", startBroker)
	t.Cleanup(func() {
		if t.Failed() {
			logs, _ := exec.Command("docker", "logs", "--tail", "20", id).CombinedOutput()
			t.Logf("Последние события брокера: %s", logs)
		}
		if err := exec.Command("docker", "rm", "-f", id).Run(); err != nil {
			t.Errorf("Не удалось удалить тестовый контейнер %s: %v", id, err)
		}
	})
	docker("exec", id, "/bin/bash", "-ec", seedBroker)
	ca := docker("exec", id, "cat", "/tmp/broker.crt")
	p := connection.Profile{Engine: "kafka", Host: "127.0.0.1", Port: port, TLS: true, CA: ca, User: "test", Password: "testpass"}
	result, err := run(ctx, p, connection.Query{Kind: "topics"})
	if err != nil || len(result.Rows) == 0 {
		t.Fatalf("Топики %+v, %v", result, err)
	}
	result, err = run(ctx, p, connection.Query{Kind: "partitions", Schema: "stroka-test"})
	if err != nil || len(result.Rows) != 1 || result.Rows[0][0] != "0" {
		t.Fatalf("Разделы %+v, %v", result, err)
	}
	result, err = run(ctx, p, connection.Query{Kind: "messages", Schema: "stroka-test", Table: "0"})
	if err != nil || len(result.Rows) != 1 || result.Rows[0][3] != "stroka-message" {
		t.Fatalf("Сообщения %+v, %v", result, err)
	}
	p.Password = "wrong"
	if _, err = run(ctx, p, connection.Query{Kind: "topics"}); err == nil {
		t.Error("Брокер принял неверный пароль")
	}
}

const startBroker = `
keytool -genkeypair -alias broker -dname CN=localhost -ext SAN=ip:127.0.0.1 \
    -keyalg RSA -validity 1 -keystore /tmp/broker.p12 -storetype PKCS12 \
    -storepass teststore -keypass teststore
keytool -exportcert -rfc -alias broker -keystore /tmp/broker.p12 \
    -storepass teststore -file /tmp/broker.crt
cat >/tmp/kafka.properties <<CONFIG
node.id=1
process.roles=broker,controller
controller.quorum.voters=1@127.0.0.1:9093
listeners=INTERNAL://127.0.0.1:9092,CONTROLLER://127.0.0.1:9093,EXTERNAL://0.0.0.0:29092
advertised.listeners=INTERNAL://127.0.0.1:9092,EXTERNAL://127.0.0.1:$HOST_PORT
controller.listener.names=CONTROLLER
inter.broker.listener.name=INTERNAL
listener.security.protocol.map=INTERNAL:PLAINTEXT,CONTROLLER:PLAINTEXT,EXTERNAL:SASL_SSL
ssl.keystore.type=PKCS12
ssl.keystore.location=/tmp/broker.p12
ssl.keystore.password=teststore
ssl.key.password=teststore
sasl.enabled.mechanisms=PLAIN
listener.name.external.plain.sasl.jaas.config=org.apache.kafka.common.security.plain.PlainLoginModule required user_test="testpass";
offsets.topic.replication.factor=1
log.dirs=/tmp/data
auto.create.topics.enable=false
CONFIG
kafka-storage format -t "$(kafka-storage random-uuid)" -c /tmp/kafka.properties
exec kafka-server-start /tmp/kafka.properties
`

const seedBroker = `
until (echo >/dev/tcp/127.0.0.1/9092) 2>/dev/null; do sleep 0.2; done
kafka-topics --bootstrap-server 127.0.0.1:9092 --create --topic stroka-test \
    --partitions 1 --replication-factor 1
echo stroka-message | kafka-console-producer --bootstrap-server 127.0.0.1:9092 --topic stroka-test
`
