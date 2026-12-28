package usecase

import (
	"errors"
	"sync"

	"stroka/internal/domain"
)

type MemoryProfile interface {
	Load() domain.MemoryLimits
	Store(domain.MemoryLimits) error
}

type MemorySettings struct {
	StrokaMiB        int `json:"strokaMiB"`
	IndexMiB         int `json:"indexMiB"`
	InitialStrokaMiB int `json:"initialStrokaMiB"`
	InitialIndexMiB  int `json:"initialIndexMiB"`
}

// MemoryBudget меняет бюджет Go и лимит следующих вызовов анализатора
// вместе. Уже работающие процессы продолжают с прежним ограничением.
type MemoryBudget struct {
	mu       sync.Mutex
	profile  MemoryProfile
	apply    func(int64) int64
	initial  domain.MemoryLimits
	indexMiB int
}

func NewMemoryBudget(profile MemoryProfile, apply func(int64) int64) *MemoryBudget {
	initial := profile.Load()
	apply(int64(initial.StrokaMiB) << 20)
	return &MemoryBudget{profile: profile, apply: apply, initial: initial, indexMiB: initial.IndexMiB}
}

func (m *MemoryBudget) Configure(strokaMiB, indexMiB int) error {
	limits := domain.MemoryLimits{StrokaMiB: strokaMiB, IndexMiB: indexMiB}
	if !limits.Valid() {
		return errors.New("Недопустимый лимит памяти.")
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.profile.Store(limits); err != nil {
		return errors.New("Не удалось сохранить лимиты памяти.")
	}
	m.apply(int64(strokaMiB) << 20)
	m.indexMiB = indexMiB
	return nil
}

func (m *MemoryBudget) IndexMiB() int {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.indexMiB
}

// При открытии настроек учитываем изменения из других окон. На каждую
// команду навигации читать файл заново не требуется.
func (m *MemoryBudget) Settings() MemorySettings {
	m.mu.Lock()
	defer m.mu.Unlock()
	saved := m.profile.Load()
	return MemorySettings{
		StrokaMiB: saved.StrokaMiB, IndexMiB: saved.IndexMiB,
		InitialStrokaMiB: m.initial.StrokaMiB, InitialIndexMiB: m.initial.IndexMiB,
	}
}
