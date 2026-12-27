package dbnative

import (
	"errors"
	"fmt"
	"math"

	"go.mongodb.org/mongo-driver/v2/bson"

	"stroka/internal/domain/database"
)

// Дополнительный документ отличает усечённый результат от выборки ровно
// в MaxRows строк. Объём результата независимо проверяется в mongoDocument.
const mongoReadLimit = database.MaxRows + 1

func mongoField(doc bson.D, key string) *bson.E {
	for i := range doc {
		if doc[i].Key == key {
			return &doc[i]
		}
	}
	return nil
}

func mongoCursorCommand(cmd bson.D) bool {
	switch cmd[0].Key {
	case "aggregate":
		explain := mongoField(cmd, "explain")
		return explain == nil || explain.Value != true
	case "find", "listCollections", "listIndexes":
		return true
	}
	return false
}

func limitMongoRead(cmd bson.D) (bson.D, error) {
	if !mongoCursorCommand(cmd) {
		return cmd, nil
	}
	if cmd[0].Key == "find" {
		cmd, err := capMongoField(cmd, "limit", mongoReadLimit)
		if err != nil {
			return nil, err
		}
		return capMongoField(cmd, "batchSize", mongoBatchSize)
	}
	if cmd[0].Key == "aggregate" {
		stages := mongoField(cmd, "pipeline")
		if stages == nil {
			return nil, errors.New("Укажите pipeline для aggregate")
		}
		pipeline, ok := stages.Value.(bson.A)
		if !ok {
			return nil, errors.New("Для aggregate нужен массив pipeline")
		}
		var last bson.D
		if len(pipeline) > 0 {
			last, _ = pipeline[len(pipeline)-1].(bson.D)
		}
		// Ограничение перед $out или $merge поменяло бы состав записываемых
		// данных. Оставляем такую команду целиком без изменений.
		switch {
		case mongoField(last, "$out") != nil || mongoField(last, "$merge") != nil:
			return cmd, nil
		case mongoField(last, "$limit") != nil:
			if _, err := capMongoField(last, "$limit", mongoReadLimit); err != nil {
				return nil, err
			}
		case mongoField(last, "$changeStreamSplitLargeEvent") == nil && len(pipeline) < 1000:
			// Ограничиваем только итоговые документы. Ранний $limit может
			// менять смысл последующих группировок и раскрытия массивов.
			stages.Value = append(pipeline, bson.D{{Key: "$limit", Value: int32(mongoReadLimit)}})
		}
	}

	cursor := mongoField(cmd, "cursor")
	if cursor == nil {
		return append(cmd, bson.E{Key: "cursor", Value: bson.D{{Key: "batchSize", Value: int32(mongoBatchSize)}}}), nil
	}
	opts, ok := cursor.Value.(bson.D)
	if !ok {
		return nil, errors.New("Параметр cursor должен быть документом")
	}
	var err error
	cursor.Value, err = capMongoField(opts, "batchSize", mongoBatchSize)
	return cmd, err
}

// Значение 0 для find.limit отключает ограничение, для batchSize открывает
// курсор без первой порции. Меньшие явно заданные размеры сохраняем.
func capMongoField(doc bson.D, key string, maximum int32) (bson.D, error) {
	field := mongoField(doc, key)
	if field == nil {
		return append(doc, bson.E{Key: key, Value: maximum}), nil
	}
	var n float64
	switch v := field.Value.(type) {
	case int32:
		n = float64(v)
	case int64:
		n = float64(v)
	case float64:
		n = v
	default:
		return nil, fmt.Errorf("Для %s укажите целое число", key)
	}
	if n < 0 || math.Trunc(n) != n || math.IsInf(n, 0) || n == 0 && key == "$limit" {
		return nil, fmt.Errorf("Недопустимое значение %s для MongoDB", key)
	}
	if n > float64(maximum) || n == 0 && key == "limit" {
		field.Value = maximum
	}
	return doc, nil
}
