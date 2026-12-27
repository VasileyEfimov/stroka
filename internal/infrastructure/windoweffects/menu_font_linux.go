//go:build desktop && linux && cgo

package windoweffects

/*
#cgo pkg-config: fontconfig pangoft2
void stroka_set_menu_font(int fd);
*/
import "C"

import (
	"embed"
	"os"
	"sync"

	"golang.org/x/sys/unix"
)

// Fontconfig повторно открывает шрифт по имени при смене масштаба.
// Держим один файл в памяти до выхода Stroka. Дочерние процессы
// не наследуют дескриптор, в профиль пользователя шрифт не попадает.
var menuFont struct {
	sync.Mutex
	enabled bool
	file    *os.File
}

func SetMenuFont(openMono bool, assets embed.FS) {
	menuFont.Lock()
	defer menuFont.Unlock()
	if menuFont.enabled == openMono {
		return
	}
	if openMono && menuFont.file == nil {
		font, err := assets.ReadFile("frontend/dist/fonts/OpenMono-Regular.ttf")
		if err != nil {
			return
		}
		fd, err := unix.MemfdCreate("OpenMono-Regular.ttf", unix.MFD_CLOEXEC)
		if err != nil {
			return
		}
		file := os.NewFile(uintptr(fd), "OpenMono-Regular.ttf")
		if _, err := file.Write(font); err != nil {
			file.Close()
			return
		}
		menuFont.file = file
	}
	menuFont.enabled = openMono
	if openMono {
		C.stroka_set_menu_font(C.int(menuFont.file.Fd()))
	} else {
		C.stroka_set_menu_font(-1)
	}
}
