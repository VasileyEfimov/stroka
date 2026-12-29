// Package gitcli запускает системный Git. Список операций фиксирован, оболочка не нужна.
package gitcli

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"regexp"
	"strings"
	"time"

	"stroka/internal/usecase/diagnostics"
)

// Продолжаем дренировать канал даже при достижении лимита, чтобы не
// прерывать процесс посередине операции из-за многословного вывода.
type output struct {
	buf      bytes.Buffer
	limit    int
	overflow bool
	progress func([]byte)
	tail     bool
}

func (w *output) Write(p []byte) (int, error) {
	// Подробный --progress не должен вытеснить ошибку в конце stderr.
	// При переполнении сохраняем последние полные строки.
	if w.tail && w.buf.Len()+len(p) > w.limit {
		w.overflow = true
		keep := max(0, w.limit-len(p))
		if w.buf.Len() > keep {
			w.buf.Next(w.buf.Len() - keep)
		}
		if len(p) > w.limit {
			w.buf.Write(p[len(p)-w.limit:])
		} else {
			w.buf.Write(p)
		}
		if i := bytes.IndexAny(w.buf.Bytes(), "\r\n"); i >= 0 {
			w.buf.Next(i + 1)
		}
		if w.progress != nil {
			w.progress(w.buf.Bytes())
		}
		return len(p), nil
	}
	n := min(len(p), w.limit-w.buf.Len())
	w.buf.Write(p[:n])
	if w.progress != nil && n > 0 {
		w.progress(w.buf.Bytes())
	}
	if n < len(p) {
		w.overflow = true
	}
	return len(p), nil
}

var address = regexp.MustCompile("(?i)[a-z][a-z0-9+.-]*://[^\\s'\\\"]+")

func cleanError(msg string) string {
	return address.ReplaceAllString(strings.TrimSpace(msg), "[адрес скрыт]")
}

func run(ctx context.Context, dir, input string, args ...string) (string, error) {
	return runGit(ctx, dir, input, "file:https:http:ssh:git", args...)
}

func runGit(ctx context.Context, dir, input, protocols string, args ...string) (string, error) {
	return runGitOutput(ctx, dir, input, protocols, nil, args...)
}

func runGitOutput(ctx context.Context, dir, input, protocols string, stream io.Writer, args ...string) (string, error) {
	options := []string{"--no-pager", "-c", "color.ui=false", "-c", "core.fsmonitor=false"}
	// check-ignore отвергает --literal-pathspecs. Передаём ему только
	// имена с префиксом ./ через --stdin -z, без разбора магии pathspec.
	if len(args) == 0 || args[0] != "check-ignore" {
		options = append(options, "--literal-pathspecs")
	}
	cmd := exec.CommandContext(ctx, "git", append(options, args...)...)
	cmd.Dir = dir
	// Запуск из чужого репозитория не должен подменять корень, индекс или параметры.
	for _, kv := range os.Environ() {
		key, _, _ := strings.Cut(kv, "=")
		switch strings.ToUpper(key) {
		case "GIT_DIR", "GIT_COMMON_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_PREFIX", "GIT_NAMESPACE", "GIT_CONFIG_COUNT", "GIT_CONFIG_PARAMETERS", "GIT_TERMINAL_PROMPT", "GIT_ALLOW_PROTOCOL", "GIT_OPTIONAL_LOCKS", "GIT_ASKPASS", "SSH_ASKPASS", "GIT_MERGE_AUTOEDIT", "GIT_LITERAL_PATHSPECS", "GIT_GLOB_PATHSPECS", "GIT_ICASE_PATHSPECS", "GIT_NOGLOB_PATHSPECS":
			continue
		}
		cmd.Env = append(cmd.Env, kv)
	}
	cmd.Env = append(cmd.Env, "GIT_TERMINAL_PROMPT=0", "GIT_ALLOW_PROTOCOL="+protocols, "GIT_OPTIONAL_LOCKS=0", "GIT_MERGE_AUTOEDIT=no")
	cmd.WaitDelay = 2 * time.Second
	cmd.Stdin = strings.NewReader(input)
	out, diag := &output{limit: 16 << 20}, &output{limit: 8 << 10, tail: true}
	cmd.Stdout = out
	if stream != nil {
		cmd.Stdout = stream
	}
	cmd.Stderr = diag
	// Для нового файла diff --no-index возвращает 1 при наличии различий.
	// Другие команды с кодом 1 по-прежнему сообщают об ошибке.
	noIndex := len(args) > 1 && args[0] == "diff" && args[1] == "--no-index"
	command := args
	for len(command) > 2 && command[0] == "-c" {
		command = command[2:]
	}
	done := startConsole(ctx, dir, command, diag)
	err := cmd.Start()
	if err == nil {
		finish := diagnostics.GitStarted(ctx, cmd.Process.Pid, len(command) > 0 && command[0] == "status")
		err = cmd.Wait()
		if finish != nil {
			elapsed := time.Duration(-1)
			if state := cmd.ProcessState; state != nil {
				elapsed = state.UserTime() + state.SystemTime()
			}
			finish(elapsed)
		}
	}
	if done != nil {
		done(cmd.ProcessState, out, err)
	}
	if err != nil && !(noIndex && exitCode(err, 1)) {
		if ctx.Err() != nil {
			return "", errors.New("время ожидания Git истекло, проверьте состояние репозитория")
		}
		if errors.Is(err, exec.ErrNotFound) {
			return "", errors.New("системный Git не найден в PATH")
		}
		msg := cleanError(diag.buf.String())
		if msg == "" && out.buf.Len() < 8192 {
			msg = cleanError(out.buf.String())
		}
		return "", fmt.Errorf("Git %s (%w) %s", command[0], err, msg)
	}
	if out.overflow {
		return "", errors.New("слишком большой ответ Git (свыше 16 МиБ)")
	}
	return out.buf.String(), nil
}

func git(ctx context.Context, dir string, args ...string) (string, error) {
	out, err := run(ctx, dir, "", args...)
	return strings.TrimSuffix(out, "\n"), err
}

func exitCode(err error, n int) bool {
	var e *exec.ExitError
	return errors.As(err, &e) && e.ExitCode() == n
}
