package processes

import (
	"encoding/binary"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"stroka/internal/usecase/diagnostics"
)

// AT_CLKTCK из вектора запуска ядра. Не вызываем getconf или ps в фоне.
var ticksPerSecond = clockRate()

func clockRate() int64 {
	data, _ := os.ReadFile("/proc/self/auxv")
	word := strconv.IntSize / 8
	read := func(b []byte) uint64 {
		if word == 4 {
			return uint64(binary.NativeEndian.Uint32(b))
		}
		return binary.NativeEndian.Uint64(b)
	}
	for len(data) >= word*2 {
		if read(data) == 17 {
			return int64(read(data[word:]))
		}
		data = data[word*2:]
	}
	return 0
}

func parseStat(pid int, data string) (diagnostics.Process, bool) {
	// comm в скобках может содержать пробелы и закрывающие скобки.
	// Берём только поля после последней скобки начиная с поля 3 (state).
	p := diagnostics.Process{PID: pid, CPU: -1, RSS: -1}
	end := strings.LastIndexByte(data, ')')
	if end < 0 {
		return p, false
	}
	f := strings.Fields(data[end+1:])
	if len(f) < 22 || f[0] == "Z" {
		return p, false
	}
	var err error
	if p.Parent, err = strconv.Atoi(f[1]); err != nil {
		return p, false
	}
	if p.Start, err = strconv.ParseUint(f[19], 10, 64); err != nil {
		return p, false
	}
	user, a := strconv.ParseInt(f[11], 10, 64)
	kernel, b := strconv.ParseInt(f[12], 10, 64)
	if a == nil && b == nil && ticksPerSecond > 0 {
		p.CPU = time.Duration(user+kernel) * (time.Second / time.Duration(ticksPerSecond))
	}
	if pages, err := strconv.ParseInt(f[21], 10, 64); err == nil && pages >= 0 {
		p.RSS = pages * int64(os.Getpagesize())
	}
	return p, true
}

// Каждый поток может породить дочерний процесс. Ограничиваем чтение
// потомками окна и отсекаем другой экземпляр до обхода его потоков.
func Read(root int) (map[int]diagnostics.Process, bool) {
	result := map[int]diagnostics.Process{}
	partial := false
	self, _ := os.Stat("/proc/self/exe")
	pending := []int{root}
	for len(pending) > 0 {
		pid := pending[0]
		pending = pending[1:]
		if _, ok := result[pid]; ok {
			continue
		}
		dir := "/proc/" + strconv.Itoa(pid)
		raw, err := os.ReadFile(dir + "/stat")
		if err != nil {
			if pid == root || !os.IsNotExist(err) {
				partial = true
			}
			continue
		}
		p, ok := parseStat(pid, string(raw))
		if !ok {
			continue
		}
		if pid != root {
			file, err := os.Stat(dir + "/exe")
			if err == nil && self != nil && os.SameFile(self, file) {
				continue
			}
			if name, err := os.Readlink(dir + "/exe"); err == nil {
				p.Name = strings.Clone(strings.TrimSuffix(filepath.Base(name), " (deleted)"))
			} else {
				partial = true
				// При недоступном exe используем только известные имена движка.
				if comm, _ := os.ReadFile(dir + "/comm"); strings.HasPrefix(string(comm), "WebKit") {
					p.Name = "WebKit"
				}
			}
		}
		result[pid] = p
		entries, err := os.ReadDir(dir + "/task")
		if err != nil {
			partial = true
			continue
		}
		for _, task := range entries {
			data, err := os.ReadFile(dir + "/task/" + task.Name() + "/children")
			if err != nil {
				if !os.IsNotExist(err) || task.Name() == strconv.Itoa(pid) {
					partial = true
				}
				continue
			}
			for _, name := range strings.Fields(string(data)) {
				if id, err := strconv.Atoi(name); err == nil {
					pending = append(pending, id)
				}
			}
		}
	}
	return result, partial
}
