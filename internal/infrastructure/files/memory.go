package files

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"runtime"

	"stroka/internal/domain"
)

type MemoryProfile struct{ Directory string }

func (p MemoryProfile) Load() domain.MemoryLimits {
	path := filepath.Join(p.Directory, "memory.json")
	// В Windows открытый для чтения файл мешает другому окну атомарно
	// заменить его через Rename. Не создаём профиль при первом запуске.
	if runtime.GOOS == "windows" {
		if _, err := os.Lstat(path); err != nil {
			return domain.DefaultMemoryLimits()
		}
		unlock, err := lockSettings(p.Directory)
		if err != nil {
			return domain.DefaultMemoryLimits()
		}
		defer unlock()
	}
	for range 4 {
		if info, err := os.Lstat(path); err != nil || !info.Mode().IsRegular() || info.Size() > 1024 {
			break
		}
		data, err := readWorkspaceData(path)
		if errors.Is(err, errWorkspaceFileChanged) {
			continue
		}
		var limits domain.MemoryLimits
		if err == nil && json.Unmarshal(data, &limits) == nil && limits.Valid() {
			return limits
		}
		break
	}
	return domain.DefaultMemoryLimits()
}

func (p MemoryProfile) Store(limits domain.MemoryLimits) error {
	if !limits.Valid() {
		return errors.New("Недопустимый лимит памяти.")
	}
	data, err := json.Marshal(limits)
	if err != nil {
		return err
	}
	unlock, err := lockSettings(p.Directory)
	if err != nil {
		return err
	}
	defer unlock()
	return (Local{}).Write(filepath.Join(p.Directory, "memory.json"), append(data, '\n'))
}
