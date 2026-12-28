package domain

// Оба значения задаются в МиБ и сохраняются одной парой для всех окон.
type MemoryLimits struct {
	StrokaMiB int `json:"strokaMiB"`
	IndexMiB  int `json:"indexMiB"`
}

func DefaultMemoryLimits() MemoryLimits {
	return MemoryLimits{StrokaMiB: 512, IndexMiB: 256}
}

func (l MemoryLimits) Valid() bool {
	return l.StrokaMiB >= 128 && l.StrokaMiB <= 16384 && l.IndexMiB >= 64 && l.IndexMiB <= 4096
}
