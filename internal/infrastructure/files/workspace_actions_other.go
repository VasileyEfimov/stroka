//go:build !linux

package files

import (
	"errors"
	"os"
	"path/filepath"
)

const copyOpenFlags = 0

func renameEntry(from *os.Root, src string, to *os.Root, target string) error {
	return moveExclusive(filepath.Join(from.Name(), src), filepath.Join(to.Name(), target))
}

func trashEntry(*os.Root, string) error {
	return errors.New("системная корзина для обычных каталогов доступна только в Linux")
}
