// Package indexcli запускает поставляемый с приложением анализатор исходников.
package indexcli

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"stroka/internal/domain"
	"stroka/internal/usecase/codeindex"
)

// Поставщик пути извлекает встроенный инструмент только по запросу.
// Исполняемый файл берём исключительно из конфигурации приложения.
type Local struct {
	Path      func() (string, error)
	MemoryMiB func() int
}

type input struct {
	Root    string             `json:"root"`
	Request *codeindex.Request `json:"request,omitempty"`
}

func (l Local) Index(ctx context.Context, root string, progress func(int, int)) (codeindex.Stats, error) {
	var stats codeindex.Stats
	err := l.run(ctx, input{Root: root}, func(r io.Reader) error {
		var err error
		stats, err = readIndex(r, progress)
		return err
	})
	return stats, err
}

func (l Local) Query(ctx context.Context, root string, request codeindex.Request) (codeindex.Result, error) {
	var result codeindex.Result
	err := l.run(ctx, input{Root: root, Request: &request}, func(r io.Reader) error {
		var err error
		result, err = readResult(r, request)
		return err
	})
	return result, err
}

var errResponse = errors.New("не удалось прочитать ответ stroka-index")

// Ограничиваем число элементов при чтении: даже в 8 МиБ умещаются
// миллионы пустых объектов. Полный ответ в памяти второй раз не держим.
func readResult(r io.Reader, request codeindex.Request) (codeindex.Result, error) {
	d := json.NewDecoder(r)
	delim := func(want json.Delim) bool {
		got, err := d.Token()
		return err == nil && got == want
	}
	if !delim('{') {
		return codeindex.Result{}, errResponse
	}
	var result codeindex.Result
	for d.More() {
		key, err := d.Token()
		if err != nil {
			return codeindex.Result{}, errResponse
		}
		switch key {
		case "items":
			if result.Items != nil || !delim('[') {
				return codeindex.Result{}, errResponse
			}
			result.Items = []codeindex.Symbol{}
			for d.More() {
				item := codeindex.Symbol{Start: -1}
				if len(result.Items) == request.ResultLimit() || d.Decode(&item) != nil || item.Start < 0 {
					return codeindex.Result{}, errResponse
				}
				if item.Path == request.Path {
					item.Path = request.Path
				}
				result.Items = append(result.Items, item)
			}
			if !delim(']') {
				return codeindex.Result{}, errResponse
			}
		case "truncated":
			if d.Decode(&result.Truncated) != nil {
				return codeindex.Result{}, errResponse
			}
		default:
			return codeindex.Result{}, errResponse
		}
	}
	if !delim('}') || result.Items == nil {
		return codeindex.Result{}, errResponse
	}
	if _, err := d.Token(); err != io.EOF {
		return codeindex.Result{}, errResponse
	}
	return result, nil
}

// Прогресс приходит по одной строке JSON. Только финальная статистика и
// успешный выход процесса подтверждают, что новый индекс готов к чтению.
func readIndex(r io.Reader, progress func(int, int)) (codeindex.Stats, error) {
	scanner := bufio.NewScanner(r)
	var result *codeindex.Stats
	for scanner.Scan() {
		var msg struct {
			Processed, Total, Files, Symbols, Skipped *int
			Parsed, Reused                            int
		}
		if result != nil || json.Unmarshal(scanner.Bytes(), &msg) != nil {
			return codeindex.Stats{}, errResponse
		}
		switch {
		case msg.Processed != nil && msg.Total != nil && msg.Files == nil:
			if *msg.Processed < 0 || *msg.Processed > *msg.Total {
				return codeindex.Stats{}, errResponse
			}
			if progress != nil {
				progress(*msg.Processed, *msg.Total)
			}
		case msg.Files != nil && msg.Symbols != nil && msg.Skipped != nil:
			if *msg.Files < 0 || *msg.Symbols < 0 || *msg.Skipped < 0 || msg.Parsed < 0 || msg.Reused < 0 {
				return codeindex.Stats{}, errResponse
			}
			result = &codeindex.Stats{Files: *msg.Files, Symbols: *msg.Symbols, Skipped: *msg.Skipped, Parsed: msg.Parsed, Reused: msg.Reused}
		default:
			return codeindex.Stats{}, errResponse
		}
	}
	if scanner.Err() != nil || result == nil {
		return codeindex.Stats{}, errResponse
	}
	return *result, nil
}

func (l Local) run(ctx context.Context, in input, read func(io.Reader) error) error {
	if ctx.Err() != nil {
		return ctx.Err()
	}
	program, err := l.Path()
	if err != nil {
		return err
	}
	// Не ищем в PATH и не запускаем одноимённый файл из пространства.
	if !filepath.IsAbs(program) {
		return errors.New("недопустимый путь к stroka-index")
	}
	info, err := os.Lstat(program)
	if err != nil || !info.Mode().IsRegular() {
		return errors.New("не найден исполняемый файл stroka-index")
	}
	limit := domain.DefaultMemoryLimits().IndexMiB
	if l.MemoryMiB != nil {
		limit = l.MemoryMiB()
	}
	return execute(ctx, program, in, read, limit)
}

// Не накапливаем журнал стороннего процесса в памяти. Даже при ошибке
// сериализации в аргументах процесса нет путей и несохранённого текста.
type diagnostic struct{ text bytes.Buffer }

func (d *diagnostic) Write(p []byte) (int, error) {
	d.text.Write(p[:min(len(p), 4096-d.text.Len())])
	return len(p), nil
}

func execute(ctx context.Context, program string, in input, read func(io.Reader) error, memoryMiB int) error {
	action := "index"
	if in.Request != nil {
		action = "query"
	}
	data, err := json.Marshal(in)
	if err != nil || len(data) > 100<<20 {
		return errors.New("слишком большой запрос к stroka-index")
	}
	child, stop := context.WithCancel(ctx)
	defer stop()
	cmd := exec.CommandContext(child, program, action)
	cmd.Dir = filepath.Dir(program)
	cmd.Env = append(cmd.Environ(), "STROKA_INDEX_MEMORY_MIB="+strconv.Itoa(memoryMiB))
	cmd.WaitDelay = time.Second
	hideWindow(cmd)
	var message diagnostic
	cmd.Stdin = bytes.NewReader(data)
	cmd.Stderr = &message
	out, err := cmd.StdoutPipe()
	if err != nil {
		return err
	}
	if err = cmd.Start(); err != nil {
		return err
	}
	reader := &io.LimitedReader{R: out, N: (8 << 20) + 1}
	decodeErr := read(reader)
	if reader.N == 0 {
		decodeErr = errors.New("ответ stroka-index превышает 8 МиБ")
	}
	if decodeErr != nil {
		stop()
	}
	err = cmd.Wait()
	if ctx.Err() != nil {
		return ctx.Err()
	}
	if err != nil && message.text.Len() != 0 {
		detail := strings.TrimSpace(message.text.String())
		lower := strings.ToLower(detail)
		if strings.Contains(lower, "memory allocation") || strings.Contains(lower, "out of memory") || strings.Contains(lower, "failed to allocate") ||
			strings.Contains(lower, "cannot allocate memory") || strings.Contains(lower, "allocation failed") {
			return errors.New("Индексатору не хватило памяти. Увеличьте лимит в настройках.")
		}
		return errors.New(detail)
	}
	if decodeErr != nil {
		return decodeErr
	}
	return err
}
