//go:build darwin && cgo

package processes

/*
#include <libproc.h>
#include <sys/proc_info.h>
#include <string.h>

// Читаем имя исполняемого файла, время процесса и резидентную память.
// Родителя проверяем повторно после получения списка потомков.
static int metrics(int pid, struct proc_taskallinfo *out) {
    return proc_pidinfo(pid, PROC_PIDTASKALLINFO, 0, out, sizeof(*out)) == sizeof(*out);
}
*/
import "C"

import (
	"os"
	"path/filepath"
	"time"
	"unsafe"

	"stroka/internal/usecase/diagnostics"
)

func Read(root int) (map[int]diagnostics.Process, bool) {
	result := map[int]diagnostics.Process{}
	self, _ := os.Executable()
	partial := false
	queue := []int{root}
	for len(queue) > 0 {
		pid := queue[0]
		queue = queue[1:]
		if _, ok := result[pid]; ok {
			continue
		}
		var data C.struct_proc_taskallinfo
		if C.metrics(C.int(pid), &data) == 0 {
			partial = true
			continue
		}
		b, t := data.pbsd, data.ptinfo
		name := C.GoStringN(&b.pbi_name[0], C.int(C.strnlen(&b.pbi_name[0], C.size_t(len(b.pbi_name)))))
		if pid != root && name == filepath.Base(self) {
			continue
		}
		result[pid] = diagnostics.Process{PID: pid, Parent: int(b.pbi_ppid), Name: name,
			Start: uint64(b.pbi_start_tvsec)*1000000 + uint64(b.pbi_start_tvusec),
			CPU:   time.Duration(t.pti_total_user + t.pti_total_system), RSS: int64(t.pti_resident_size)}
		n := C.proc_listpids(C.PROC_PPID_ONLY, C.uint32_t(pid), nil, 0)
		if n < 0 {
			partial = true
			continue
		}
		ids := make([]C.int, int(n)/4+16)
		size := C.int(len(ids) * 4)
		used := C.proc_listpids(C.PROC_PPID_ONLY, C.uint32_t(pid), unsafe.Pointer(&ids[0]), size)
		if used < 0 || used >= size {
			partial = true
			continue
		}
		for _, child := range ids[:used/4] {
			queue = append(queue, int(child))
		}
	}
	return result, partial
}
