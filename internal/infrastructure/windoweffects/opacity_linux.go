//go:build desktop && linux && cgo

package windoweffects

/*
#cgo pkg-config: gtk+-3.0
#cgo !webkit2_41 pkg-config: webkit2gtk-4.0
#cgo webkit2_41 pkg-config: webkit2gtk-4.1
#include <stdlib.h>
void stroka_install_context_menu_filter(void);
void stroka_agent_bell(void);
void stroka_set_light_popups(int light);
void stroka_set_git_menu(int enabled);
void stroka_set_menu_checks(const char *labels);
const char *stroka_set_opacity(double opacity);
const char *stroka_set_blur(double strength);
*/
import "C"

import (
	"errors"
	"strings"
	"unsafe"
)

// InstallContextMenuFilter убирает вставку эмодзи из штатных меню WebKitGTK.
func InstallContextMenuFilter() {
	C.stroka_install_context_menu_filter()
}

func AgentBell() bool {
	C.stroka_agent_bell()
	return true
}

func SetMenuChecks(labels []string) bool {
	data := C.CString(strings.Join(labels, "\n"))
	defer C.free(unsafe.Pointer(data))
	C.stroka_set_menu_checks(data)
	return true
}

func SetGitMenuEnabled(enabled bool) bool {
	var value C.int
	if enabled {
		value = 1
	}
	C.stroka_set_git_menu(value)
	return true
}

func SetLightPopups(light bool) {
	var enabled C.int
	if light {
		enabled = 1
	}
	C.stroka_set_light_popups(enabled)
}

func setOpacity(value float64) error {
	if msg := C.stroka_set_opacity(C.double(value)); msg != nil {
		return errors.New(C.GoString(msg))
	}
	return nil
}

func setBlur(strength float64) error {
	if msg := C.stroka_set_blur(C.double(strength)); msg != nil {
		return errors.New(C.GoString(msg))
	}
	return nil
}
