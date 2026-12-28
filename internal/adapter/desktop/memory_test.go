package desktop

import (
	"os"
	"path/filepath"
	"testing"

	"stroka/internal/infrastructure/files"
	"stroka/internal/usecase"
)

func TestMemoryLimits(t *testing.T) {
	profile := files.MemoryProfile{Directory: filepath.Join(t.TempDir(), "stroka")}
	var applied int64
	apply := func(size int64) int64 {
		old := applied
		applied = size
		return old
	}
	open := func() (*Commands, *usecase.MemoryBudget) {
		app := New(nil, nil, nil)
		budget := usecase.NewMemoryBudget(profile, apply)
		app.ConfigureMemoryBudget(budget)
		return app.Commands(), budget
	}
	c, budget := open()
	initial := usecase.MemorySettings{StrokaMiB: 512, IndexMiB: 256, InitialStrokaMiB: 512, InitialIndexMiB: 256}
	if got := c.MemoryLimits(); got != initial || applied != 512<<20 || budget.IndexMiB() != 256 {
		t.Fatal(got, applied, budget.IndexMiB())
	}
	for _, values := range [][2]int{{127, 256}, {16385, 256}, {512, 63}, {512, 4097}} {
		if c.ConfigureMemory(values[0], values[1]) == nil || c.MemoryLimits() != initial || applied != 512<<20 || budget.IndexMiB() != 256 {
			t.Fatal("принята недопустимая пара", values)
		}
	}
	for _, values := range [][2]int{{128, 64}, {16384, 4096}} {
		next := initial
		next.StrokaMiB, next.IndexMiB = values[0], values[1]
		if err := c.ConfigureMemory(values[0], values[1]); err != nil || c.MemoryLimits() != next || applied != int64(values[0])<<20 || budget.IndexMiB() != values[1] {
			t.Fatal(err, c.MemoryLimits(), applied, budget.IndexMiB())
		}
	}
	other, secondBudget := open()
	got := other.MemoryLimits()
	if got.InitialStrokaMiB != 16384 || applied != 16384<<20 || got.InitialIndexMiB != 4096 || secondBudget.IndexMiB() != 4096 {
		t.Fatal("лимиты не восстановились после перезапуска", got)
	}
	if err := other.ConfigureMemory(1024, 512); err != nil {
		t.Fatal(err)
	}
	if got := c.MemoryLimits(); got.StrokaMiB != 1024 || got.IndexMiB != 512 || got.InitialIndexMiB != 256 {
		t.Fatal("не виден выбор другого окна", got)
	}
	// Недоступный профиль не должен частично применять новые значения.
	bad := filepath.Join(t.TempDir(), "file")
	if err := os.WriteFile(bad, nil, 0600); err != nil {
		t.Fatal(err)
	}
	profile.Directory = bad
	c, budget = open()
	if err := c.ConfigureMemory(1024, 1024); err == nil || applied != 512<<20 || budget.IndexMiB() != 256 {
		t.Fatal("приняты несохранённые значения", err)
	}
}
