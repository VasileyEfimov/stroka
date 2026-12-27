//go:build desktop && linux && cgo

package windoweffects

/*
#include <stdlib.h>
int stroka_install_sheets(int visible,char *k8s,char *redis,char *ssh,char *bash,char *postgres,char *scylla,char *clickhouse);
*/
import "C"

import (
	"embed"
	"sync"
	"unsafe"
)

// В процессе Stroka одно окно. Wails начинает принимать события после
// подключения обработчика WebView. В GTK передаём только встроенные значки.
var sheetCallback struct {
	sync.RWMutex
	open func(string)
	hint func(string, float64, uint)
}

var sheetNames = [...]string{"K8s", "Redis", "SSH", "Bash", "PostgreSQL", "ScyllaDB", "ClickHouse"}

func InstallSheetButtons(icons embed.FS, visible bool, open func(string), hint func(string, float64, uint)) bool {
	sheetCallback.Lock()
	sheetCallback.open = open
	sheetCallback.hint = hint
	sheetCallback.Unlock()
	if !visible {
		return C.stroka_install_sheets(0, nil, nil, nil, nil, nil, nil, nil) != 0
	}
	var images [7]*C.char
	for i, name := range []string{"k8s", "redis", "ssh", "bash", "postgres", "scylla", "clickhouse"} {
		data, err := icons.ReadFile("frontend/src/assets/sheets/" + name + ".svg")
		if err != nil {
			return false
		}
		images[i] = C.CString(string(data))
		defer C.free(unsafe.Pointer(images[i]))
	}
	return C.stroka_install_sheets(1, images[0], images[1], images[2], images[3], images[4], images[5], images[6]) != 0
}

//export stroka_open_sheet
func stroka_open_sheet(index C.int) {
	sheetCallback.RLock()
	open := sheetCallback.open
	sheetCallback.RUnlock()
	if open != nil && index >= 0 && int(index) < len(sheetNames) {
		go open(sheetNames[index])
	}
}

//export stroka_sheet_hint
func stroka_sheet_hint(index C.int, center C.double, seq C.uint) {
	sheetCallback.RLock()
	hint := sheetCallback.hint
	sheetCallback.RUnlock()
	if hint == nil {
		return
	}
	name := ""
	if index >= 0 && int(index) < len(sheetNames) {
		name = sheetNames[index]
	}
	// Не ждём WebView в главном потоке GTK. Порядок событий задан в GTK.
	go hint(name, float64(center), uint(seq))
}
