//go:build desktop && darwin && cgo

package windoweffects

/*
#cgo LDFLAGS: -framework Cocoa
void stroka_set_opacity(double value);
*/
import "C"

func setOpacity(value float64) error { C.stroka_set_opacity(C.double(value)); return nil }
