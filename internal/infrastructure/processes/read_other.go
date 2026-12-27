//go:build !linux && !windows && (!darwin || !cgo)

package processes

import "stroka/internal/usecase/diagnostics"

func Read(pid int) (map[int]diagnostics.Process, bool) { return nil, true }
