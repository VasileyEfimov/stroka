package speech

import (
	"bytes"
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// В тестовом бинарнике выполняем тот же протокол дочернего процесса,
// что и в main.go. В обычных тестах сеть и настоящие библиотеки не нужны.
func TestMain(m *testing.M) {
	if len(os.Args) == 2 && os.Args[1] == Worker {
		os.Exit(Local{Directory: os.Getenv("STROKA_SPEECH_TEST_DIR")}.RunWorker(os.Stdin, os.Stdout))
	}
	os.Exit(m.Run())
}

func TestWorkerRejectsUnknownFiles(t *testing.T) {
	local := Local{Directory: t.TempDir()}
	t.Setenv("STROKA_SPEECH_TEST_DIR", local.Directory)
	if err := os.Mkdir(local.folder(), 0700); err != nil {
		t.Fatal(err)
	}
	text, err := local.Transcribe(t.Context(), []byte("тест"), func(string) {})
	if !errors.Is(err, errData) || text != "" {
		t.Fatal(text, err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if _, err := local.Transcribe(ctx, []byte("тест"), func(string) {}); !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
}

func TestVoskPhrases(t *testing.T) {
	var n int
	api := voskAPI{
		accept: func(_ uintptr, data []byte, size int32) int32 {
			n++
			if len(data) != int(size) || n == 1 && size != 8000 || n == 2 && size != 2 {
				t.Fatal(size)
			}
			return int32(n % 2)
		},
		result: func(uintptr) string { return `{"text":"первая фраза "}` },
		final:  func(uintptr) string { return `{"text":" вторая"}` },
	}
	text, err := api.read(1, bytes.NewReader(make([]byte, 8002)))
	if err != nil || text != "первая фраза вторая" {
		t.Fatal(text, err)
	}
	api.final = func(uintptr) string { return "данные из сообщения об ошибке" }
	if _, err := api.read(1, bytes.NewReader(nil)); !errors.Is(err, errRecognizer) {
		t.Fatal(err)
	}
	api.accept = func(uintptr, []byte, int32) int32 { return -1 }
	if _, err := api.read(1, bytes.NewReader([]byte{1, 1})); !errors.Is(err, errRecognizer) {
		t.Fatal(err)
	}
}

// Явный интеграционный режим только для публичного русского тестового PCM.
// Проверяем загрузку в чистый профиль, повторное распознавание и отмену.
func TestVoskIntegration(t *testing.T) {
	path := os.Getenv("STROKA_VOICE_TEST_PCM")
	if path == "" {
		t.Skip("укажите публичный тестовый образец PCM")
	}
	pcm, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	local := Local{Directory: filepath.Join(t.TempDir(), "профиль")}
	t.Setenv("STROKA_SPEECH_TEST_DIR", local.Directory)
	for i := range 2 {
		downloaded := false
		text, err := local.Transcribe(t.Context(), pcm, func(message string) {
			if strings.HasPrefix(message, "Загружаю") {
				downloaded = true
			}
		})
		if err != nil || !strings.Contains(text, "дуб зелёный") || downloaded != (i == 0) {
			t.Fatal(err, len(text), downloaded)
		}
	}
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	if _, err := local.Transcribe(ctx, pcm, func(string) { cancel() }); !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
}
