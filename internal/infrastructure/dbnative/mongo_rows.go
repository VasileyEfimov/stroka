package dbnative

import (
	"context"
	"errors"
	"fmt"
	"time"

	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"

	"stroka/internal/domain/connection"
	"stroka/internal/domain/database"
)

const mongoBatchSize = 64

func mongoCollections(ctx context.Context, client *mongo.Client, name string) (database.Result, error) {
	names := []string{name}
	if name == "" {
		var err error
		connection.Report(ctx, "db.adminCommand({listDatabases: 1, nameOnly: true, authorizedDatabases: true})")
		names, err = client.ListDatabaseNames(ctx, bson.D{}, options.ListDatabases().SetAuthorizedDatabases(true))
		if err != nil {
			return database.Result{}, mongoError(err)
		}
	}
	out := newOutput([]string{"База", "Коллекция"})
	for _, db := range names {
		opts := options.ListCollections().SetNameOnly(true).SetAuthorizedCollections(true).SetBatchSize(mongoBatchSize)
		connection.Report(ctx, fmt.Sprintf("db.getSiblingDB(%q).runCommand({listCollections: 1, nameOnly: true, authorizedCollections: true, cursor: {batchSize: %d}})", db, mongoBatchSize))
		cursor, err := client.Database(db).ListCollections(ctx, bson.D{}, opts)
		if err != nil {
			return database.Result{}, mongoError(err)
		}
		for cursor.Next(ctx) {
			name, ok := cursor.Current.Lookup("name").StringValueOK()
			if ok && !out.add(db, name) {
				break
			}
		}
		closeMongoCursor(cursor)
		if err := cursor.Err(); err != nil {
			return database.Result{}, mongoError(err)
		}
		if out.Truncated {
			break
		}
	}
	return out.Result, nil
}

func mongoDocuments(ctx context.Context, cursor *mongo.Cursor) (database.Result, error) {
	defer closeMongoCursor(cursor)
	cursor.SetBatchSize(mongoBatchSize)
	out := newOutput([]string{"Документ (Extended JSON)"})
	for cursor.TryNext(ctx) {
		if err := mongoDocument(out, cursor.Current); err != nil {
			return database.Result{}, err
		}
		if out.Truncated {
			break
		}
	}
	if err := cursor.Err(); err != nil {
		return database.Result{}, mongoError(err)
	}
	if cursor.ID() != 0 {
		out.Truncated = true
	}
	return out.Result, nil
}

func mongoDocument(out *output, raw bson.Raw) error {
	if len(raw) > database.MaxBytes || len(out.Rows) >= database.MaxRows {
		out.Truncated = true
		return nil
	}
	// Полный документ сохраняет поля, которые встречаются лишь в части
	// строк, вложенные массивы и специальные типы BSON (ObjectId, Date).
	data, err := bson.MarshalExtJSON(raw, false, false)
	if err != nil {
		return errors.New("Не удалось представить документ MongoDB в Extended JSON")
	}
	out.add(string(data))
	return nil
}

func closeMongoCursor(cursor *mongo.Cursor) {
	// Закрываем серверный курсор и после досрочного выхода из выборки.
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	cursor.Close(ctx)
}
