package kafka

import (
	"context"
	"errors"
	"testing"

	"stroka/internal/domain/connection"
)

// Подменяем только операции с брокером. Сценарий сам проверяет ввод,
// вычисляет диапазон и завершает сеанс после успеха или ошибки.
type fakeReader struct {
	opened, closed, read    bool
	topic                   string
	partition               int32
	first, end, start, stop int64
	onBounds                func()
}

func (f *fakeReader) Open(context.Context, connection.Profile) (Session, error) {
	f.opened = true
	return f, nil
}
func (f *fakeReader) Close() { f.closed = true }
func (f *fakeReader) Topics(context.Context) (connection.Result, error) {
	return connection.Result{Message: "топики"}, nil
}
func (f *fakeReader) Partitions(_ context.Context, topic string) (connection.Result, error) {
	f.topic = topic
	return connection.Result{Message: "разделы"}, nil
}
func (f *fakeReader) Bounds(_ context.Context, topic string, part int32) (int64, int64, error) {
	f.topic, f.partition = topic, part
	if f.onBounds != nil {
		f.onBounds()
	}
	return f.first, f.end, nil
}
func (f *fakeReader) Messages(_ context.Context, topic string, part int32, start, end int64) (connection.Result, error) {
	if f.topic != topic || f.partition != part {
		return connection.Result{}, errors.New("Изменился раздел")
	}
	f.read = true
	f.start, f.stop = start, end
	return connection.Result{Rows: [][]string{{"1", "time", "key", "value", ""}}}, nil
}

func TestValidationBeforeConnection(t *testing.T) {
	for _, q := range []connection.Query{
		{Kind: "unsupported"},
		{Kind: "partitions", Schema: " "},
		{Kind: "messages", Table: "0"},
		{Kind: "messages", Schema: "logs", Table: "-1"},
		{Kind: "messages", Schema: "logs", Table: "2147483648"},
		{Kind: "messages", Schema: "logs", Table: "1.0"},
		{Kind: "messages", Schema: "logs", Table: "0", Text: "-1"},
		{Kind: "messages", Schema: "logs", Table: "0", Text: "not-a-number"},
		{Kind: "messages", Schema: "logs", Table: "0", Text: "9223372036854775808"},
	} {
		f := &fakeReader{}
		_, err := (Client{Reader: f}).Run(t.Context(), connection.Profile{}, q)
		if err == nil || f.opened {
			t.Errorf("Передан неверный запрос %+v", q)
		}
	}
}

func TestNavigation(t *testing.T) {
	f := &fakeReader{}
	client := Client{Reader: f}
	result, err := client.Run(t.Context(), connection.Profile{}, connection.Query{Kind: "topics", Schema: "old"})
	if err != nil || result.Message != "топики" || !f.closed {
		t.Fatalf("%v %v", result, err)
	}
	result, err = client.Run(t.Context(), connection.Profile{}, connection.Query{Kind: "partitions", Schema: "logs"})
	if err != nil || result.Message != "разделы" || f.topic != "logs" || f.read {
		t.Fatalf("%v %v", result, err)
	}
}

func TestMessageRange(t *testing.T) {
	for _, tc := range []struct {
		name, offset          string
		first, end, wantStart int64
		wantRead, wantError   bool
	}{
		{"последние сто", "", 0, 900, 800, true, false},
		{"меньше ста", " ", 300, 330, 300, true, false},
		{"явный ноль", "0", 0, 900, 0, true, false},
		{"выбранное смещение", " 350 ", 300, 900, 350, true, false},
		{"удалённое смещение", "10", 20, 900, 0, false, true},
		{"пустой раздел", "", 100, 100, 0, false, false},
		{"за концом", "999", 100, 150, 0, false, false},
		{"неверные границы", "", 100, 90, 0, false, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := &fakeReader{first: tc.first, end: tc.end}
			q := connection.Query{Kind: "messages", Schema: "logs", Table: "12", Text: tc.offset}
			result, err := (Client{Reader: f}).Run(t.Context(), connection.Profile{}, q)
			if (err != nil) != tc.wantError || !f.closed || f.read != tc.wantRead || f.topic != "logs" || f.partition != 12 {
				t.Fatalf("Сеанс %+v, ошибка %v", f, err)
			}
			if tc.wantRead && (f.start != tc.wantStart || f.stop != tc.end || len(result.Rows) != 1 || len(result.Columns) != 5) {
				t.Fatalf("Диапазон %d–%d, результат %+v", f.start, f.stop, result)
			}
			if !tc.wantError && !tc.wantRead && result.Message == "" {
				t.Error("Не обозначен пустой диапазон")
			}
		})
	}
}

func TestCancelAfterBounds(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	f := &fakeReader{end: 200, onBounds: cancel}
	_, err := (Client{Reader: f}).Run(ctx, connection.Profile{}, connection.Query{Kind: "messages", Schema: "logs", Table: "0"})
	if !errors.Is(err, context.Canceled) || f.read || !f.closed {
		t.Fatalf("Сеанс %+v, ошибка %v", f, err)
	}
}
