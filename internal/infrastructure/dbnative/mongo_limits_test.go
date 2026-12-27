package dbnative

import (
	"reflect"
	"testing"

	"go.mongodb.org/mongo-driver/v2/bson"
)

func TestMongoReadLimits(t *testing.T) {
	for _, tc := range []struct{ name, input, want string }{
		{"без лимита", `{"find":"items"}`, `{"find":"items","limit":501,"batchSize":64}`},
		{"ноль не ограничивает find", `{"find":"items","limit":0,"batchSize":0}`, `{"find":"items","limit":501,"batchSize":0}`},
		{"слишком большой размер", `{"find":"items","batchSize":1000,"limit":{"$numberLong":"9223372036854775807"}}`, `{"find":"items","batchSize":64,"limit":501}`},
		{"меньший размер", `{"find":"items","limit":{"$numberLong":"15"},"batchSize":5}`, ""},
		{"явный меньший лимит", `{"find":"items","limit":11}`, `{"find":"items","limit":11,"batchSize":64}`},
		{"пустой конвейер", `{"aggregate":"items","pipeline":[]}`, `{"aggregate":"items","pipeline":[{"$limit":501}],"cursor":{"batchSize":64}}`},
		{"ограничение после разворачивания", `{"aggregate":"items","pipeline":[{"$limit":1},{"$unwind":"$items"}],"cursor":{"batchSize":30}}`, `{"aggregate":"items","pipeline":[{"$limit":1},{"$unwind":"$items"},{"$limit":501}],"cursor":{"batchSize":30}}`},
		{"большой итоговый лимит", `{"aggregate":"items","pipeline":[{"$limit":750}],"cursor":{"batchSize":800}}`, `{"aggregate":"items","pipeline":[{"$limit":501}],"cursor":{"batchSize":64}}`},
		{"меньший итоговый лимит", `{"aggregate":"items","pipeline":[{"$limit":11}],"cursor":{}}`, `{"aggregate":"items","pipeline":[{"$limit":11}],"cursor":{"batchSize":64}}`},
		{"список коллекций", `{"listCollections":1,"nameOnly":true}`, `{"listCollections":1,"nameOnly":true,"cursor":{"batchSize":64}}`},
		{"список индексов", `{"listIndexes":"items","cursor":{"batchSize":30}}`, ""},
		{"план запроса", `{"aggregate":"items","pipeline":[],"explain":true}`, ""},
		{"завершающая стадия", `{"aggregate":"items","pipeline":[{"$changeStream":{}},{"$changeStreamSplitLargeEvent":{}}],"cursor":{"batchSize":10}}`, ""},
		{"команда без курсора", `{"ping":1}`, ""},
		// Только разбор документа в памяти. Сервер не вызывается.
		{"не изменять $out", `{"aggregate":"items","pipeline":[{"$match":{}},{"$out":"archive"}],"cursor":{}}`, ""},
		{"не изменять $merge", `{"aggregate":"items","pipeline":[{"$merge":{"into":"archive"}}],"cursor":{"batchSize":1024}}`, ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if tc.want == "" {
				tc.want = tc.input
			}
			var want bson.D
			if err := bson.UnmarshalExtJSON([]byte(tc.want), false, &want); err != nil {
				t.Fatal(err)
			}
			got, err := mongoCommand(tc.input)
			if err != nil || !reflect.DeepEqual(got, want) {
				t.Fatalf("Получено %+v, ожидалось %+v, ошибка %v", got, want, err)
			}
		})
	}
}

func TestMongoInvalidBounds(t *testing.T) {
	for _, text := range []string{
		`{"find":"items","limit":-1}`, `{"find":"items","limit":0.5}`, `{"find":"items","batchSize":"80"}`,
		`{"aggregate":"items","pipeline":[{"$limit":0}]}`, `{"aggregate":"items","pipeline":{}}`,
		`{"aggregate":"items","pipeline":[],"cursor":"invalid"}`,
	} {
		if _, err := mongoCommand(text); err == nil {
			t.Errorf("Принята команда с неверным ограничением %s", text)
		}
	}
}
