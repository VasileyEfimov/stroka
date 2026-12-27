package processes

import (
	"os"
	"testing"
	"time"
)

func TestReadSelf(t *testing.T) {
	pid := os.Getpid()
	procs, _ := Read(pid)
	p, ok := procs[pid]
	if !ok || p.Start == 0 || p.RSS <= 0 || p.CPU < 0 || ticksPerSecond <= 0 {
		t.Fatal(p, ticksPerSecond)
	}
}

func TestStat(t *testing.T) {
	s := "31 (name ) with spaces) S 15 0 0 0 0 0 0 0 0 0 10 5 0 0 0 0 0 0 444 0 7"
	p, ok := parseStat(31, s)
	if !ok || p.Start != 444 || p.CPU != 15*(time.Second/time.Duration(ticksPerSecond)) || p.RSS != 7*int64(os.Getpagesize()) || p.Parent != 15 {
		t.Fatal(p, ok)
	}
	for _, s := range []string{"", ") S 1", "3 (x) Z"} {
		if _, ok := parseStat(3, s); ok {
			t.Fatal(s)
		}
	}
}
