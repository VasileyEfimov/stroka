package files

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
)

// Язык общий для всех пространств. Значение меняется только при явном
// выборе, поэтому закрытие окна со старой настройкой его не перезапишет.
type Language struct{ Directory string }

func (l Language) Load() string {
	path := filepath.Join(l.Directory, "language")
	for range 4 {
		if info, err := os.Lstat(path); err != nil || info.Size() > 32 {
			return ""
		}
		data, err := readWorkspaceData(path)
		if errors.Is(err, errWorkspaceFileChanged) {
			continue
		}
		if err != nil {
			return ""
		}
		return strings.TrimSpace(string(data))
	}
	return ""
}

func (l Language) Store(code string) error {
	unlock, err := lockSettings(l.Directory)
	if err != nil {
		return err
	}
	defer unlock()
	return (Local{}).Write(filepath.Join(l.Directory, "language"), []byte(code+"\n"))
}
