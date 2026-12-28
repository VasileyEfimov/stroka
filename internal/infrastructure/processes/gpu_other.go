//go:build !windows && (!linux || (!amd64 && !arm64))

package processes

func NewGPU() func([]int) map[int]float64 {
	return func([]int) map[int]float64 { return nil }
}
