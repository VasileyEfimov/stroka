package database

import "stroka/internal/domain/connection"

type Connection = connection.Profile

type Query = connection.Query
type Result = connection.Result

const MaxRows = connection.MaxRows
const MaxBytes = connection.MaxBytes
