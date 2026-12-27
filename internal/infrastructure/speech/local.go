package speech

import (
	"bytes"
	"context"
	"errors"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

// Worker запускает только встроенное распознавание. Ни модель, ни библиотеку
// нельзя указать параметром командной строки из проекта.
const Worker = "--stroka-voice-worker"

type Local struct{ Directory string }

func (l Local) folder() string { return filepath.Join(l.Directory, version+"-"+platform) }

func (l Local) Transcribe(ctx context.Context, pcm []byte, progress func(string)) (string, error) {
	lib, ok := libraries[platform]
	if !ok {
		return "", errors.New("Локальная диктовка недоступна на этой платформе.")
	}
	if err := install(ctx, l.folder(), downloader, []bundle{lib, russian}, progress); err != nil {
		if ctx.Err() != nil {
			return "", ctx.Err()
		}
		return "", err
	}
	progress("Распознаю речь на компьютере…")
	// Процесс ограничивает срок жизни нативной библиотеки и её потоков.
	// Отмена останавливает и долгую загрузку модели. Запись идёт по каналу
	// в памяти. В файлы, аргументы процесса и переменные окружения она не попадает.
	executable, err := os.Executable()
	if err != nil {
		return "", errRecognizer
	}
	ctx, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()
	cmd := exec.CommandContext(ctx, executable, Worker)
	cmd.Stdin = bytes.NewReader(pcm)
	var out bytes.Buffer
	cmd.Stdout = &out
	if err := cmd.Run(); err != nil {
		if ctx.Err() != nil {
			return "", ctx.Err()
		}
		if cmd.ProcessState != nil && cmd.ProcessState.ExitCode() == badData {
			return "", errData
		}
		return "", errRecognizer
	}
	return strings.TrimSpace(out.String()), nil
}

const badData = 3

var errRecognizer = errors.New("Не удалось запустить локальное распознавание Vosk.")

// RunWorker вызывается в дочернем процессе до создания окна и подключения
// к настройкам рабочего пространства. Пишем в stdout только итоговый текст.
func (l Local) RunWorker(input io.Reader, output io.Writer) int {
	lib, ok := libraries[platform]
	dir := l.folder()
	if !ok || !filepath.IsAbs(dir) || !verify(dir, []bundle{lib, russian}) {
		return badData
	}
	// Путь к модели в C API остаётся в ASCII и при кириллице в имени профиля Windows.
	if os.Chdir(dir) != nil {
		return badData
	}
	text, err := decode(dir, io.LimitReader(input, 120*16000*2))
	if err != nil {
		return 1
	}
	if _, err = io.WriteString(output, text); err != nil {
		return 1
	}
	return 0
}
