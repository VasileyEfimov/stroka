package gitcli

import (
	"context"
	"os"
	"regexp"
	"strconv"
	"strings"
	"sync/atomic"
	"time"

	"stroka/internal/domain"
	"stroka/internal/usecase"
)

var consoleID atomic.Int64
var credentials = regexp.MustCompile("(?i)(authorization|password|access_token|token|secret)([=:][ \t]*)([^\r\n]+)")

func consoleText(s string) string {
	// Ограничиваем также объём работы при очень большом выводе. Если срез
	// попал в середину строки, её содержимое в окно не передаём.
	const limit = 8192
	if len(s) > limit {
		s = s[:limit]
		s = s[:max(0, strings.LastIndexAny(s, "\r\n"))] + "\n…"
	}
	s = credentials.ReplaceAllString(cleanError(s), "$1$2[скрыто]")
	return strings.ToValidUTF8(s, "�")
}

func consoleCommand(args []string) string {
	var words []string
	for i, s := range args {
		switch {
		case args[0] == "commit" && strings.HasPrefix(s, "--message="):
			s = "--message=…"
		case args[0] == "commit" && i > 0 && args[i-1] == "-m":
			s = "…"
		case args[0] == "clone" && i > 0 && args[i-1] == "--":
			s = "[источник]"
		case strings.ContainsAny(s, " \t\r\n\""):
			s = strconv.Quote(s)
		}
		words = append(words, s)
	}
	return consoleText("git " + strings.Join(words, " "))
}

// Читающие запросы, включая сам Log, в консоль не попадают. Список
// аргументов строится без параметров конфигурации и без содержимого stdin.
func startConsole(ctx context.Context, dir string, args []string, diag *output) func(*os.ProcessState, *output, error) {
	emit := usecase.GitConsole(ctx)
	if emit == nil || len(args) == 0 {
		return nil
	}
	switch args[0] {
	case "init", "clone", "fetch", "push", "add", "rm", "restore", "commit", "switch", "branch", "merge", "rebase", "reset":
	default:
		return nil
	}
	now := time.Now()
	entry := domain.GitConsoleEntry{ID: consoleID.Add(1), Time: now.UnixMilli(), Directory: dir, Command: consoleCommand(args)}
	emit(entry)
	// Пишущий поток stderr принадлежит os/exec. Wait дожидается его
	// завершения, поэтому окончательный результат не обгоняет прогресс.
	diag.progress = func(data []byte) {
		if time.Since(now) < 250*time.Millisecond {
			return
		}
		end := strings.LastIndexAny(string(data), "\r\n")
		if end < 0 {
			return
		}
		now = time.Now()
		entry.Error = consoleText(string(data[:end]))
		emit(entry)
	}
	return func(state *os.ProcessState, out *output, err error) {
		entry.Done = true
		entry.Exit = -1
		if state != nil {
			entry.Exit = state.ExitCode()
		}
		entry.Output = consoleText(string(out.buf.Bytes()[:min(out.buf.Len(), 8193)]))
		entry.Error = consoleText(diag.buf.String())
		if diag.overflow {
			entry.Error = "…\n" + entry.Error
		}
		if err != nil && entry.Error == "" {
			entry.Error = consoleText(err.Error())
		}
		emit(entry)
	}
}
