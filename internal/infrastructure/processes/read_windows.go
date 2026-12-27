package processes

import (
	"os"
	"path/filepath"
	"strings"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
	"stroka/internal/usecase/diagnostics"
)

// Один системный снимок даёт родительские PID, время запуска, рабочие
// наборы и CPU в интервалах по 100 нс. Командные строки не запрашиваются.
func Read(root int) (map[int]diagnostics.Process, bool) {
	var data []byte
	for size := uint32(1 << 20); ; {
		if size > 128<<20 {
			return nil, true
		}
		data = make([]byte, size)
		var needed uint32
		err := windows.NtQuerySystemInformation(windows.SystemProcessInformation, unsafe.Pointer(&data[0]), size, &needed)
		if err == nil {
			break
		}
		if err != windows.STATUS_INFO_LENGTH_MISMATCH {
			return nil, true
		}
		size = max(needed, size*2)
	}
	self, _ := os.Executable()
	name := filepath.Base(self)
	result := map[int]diagnostics.Process{}
	for len(data) >= int(unsafe.Sizeof(windows.SYSTEM_PROCESS_INFORMATION{})) {
		p := (*windows.SYSTEM_PROCESS_INFORMATION)(unsafe.Pointer(&data[0]))
		pid := int(p.UniqueProcessID)
		if pid != 0 {
			image := filepath.Base(p.ImageName.String())
			result[pid] = diagnostics.Process{PID: pid, Parent: int(p.InheritedFromUniqueProcessID),
				Start: uint64(p.CreateTime), CPU: time.Duration(p.KernelTime+p.UserTime) * 100, RSS: int64(p.WorkingSetSize),
				Name: image, Instance: pid != root && strings.EqualFold(image, name)}
		}
		if p.NextEntryOffset == 0 {
			return result, false
		}
		if int(p.NextEntryOffset) > len(data) {
			break
		}
		data = data[p.NextEntryOffset:]
	}
	return result, true
}
