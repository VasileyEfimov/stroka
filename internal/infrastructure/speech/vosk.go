package speech

import (
	"encoding/json"
	"io"
	"strings"

	"github.com/ebitengine/purego"
)

// Объявления повторяют vosk_api.h. API оперирует 32-битными int и float,
// указатели модели и распознавателя принадлежат библиотеке до *_free.
type voskAPI struct {
	logLevel       func(int32)
	model          func(string) uintptr
	freeModel      func(uintptr)
	recognizer     func(uintptr, float32) uintptr
	freeRecognizer func(uintptr)
	accept         func(uintptr, []byte, int32) int32
	result, final  func(uintptr) string
}

func decode(dir string, input io.Reader) (string, error) {
	handle, err := openLibrary(dir)
	if err != nil {
		return "", err
	}
	// Дескриптор остаётся загруженным до выхода одноразового процесса.
	var api voskAPI
	purego.RegisterLibFunc(&api.logLevel, handle, "vosk_set_log_level")
	purego.RegisterLibFunc(&api.model, handle, "vosk_model_new")
	purego.RegisterLibFunc(&api.freeModel, handle, "vosk_model_free")
	purego.RegisterLibFunc(&api.recognizer, handle, "vosk_recognizer_new")
	purego.RegisterLibFunc(&api.freeRecognizer, handle, "vosk_recognizer_free")
	purego.RegisterLibFunc(&api.accept, handle, "vosk_recognizer_accept_waveform")
	purego.RegisterLibFunc(&api.result, handle, "vosk_recognizer_result")
	purego.RegisterLibFunc(&api.final, handle, "vosk_recognizer_final_result")
	api.logLevel(-1)
	model := api.model(".")
	if model == 0 {
		return "", errData
	}
	defer api.freeModel(model)
	rec := api.recognizer(model, 16000)
	if rec == 0 {
		return "", errRecognizer
	}
	defer api.freeRecognizer(rec)
	return api.read(rec, input)
}

// Длинные паузы разделяют диктовку на фразы. Сохраняем каждую законченную
// фразу и хвост, который Vosk возвращает только по окончании записи.
func (api voskAPI) read(rec uintptr, input io.Reader) (string, error) {
	var parts []string
	appendText := func(raw string) error {
		var item struct {
			Text string `json:"text"`
		}
		if json.Unmarshal([]byte(raw), &item) != nil {
			return errRecognizer
		}
		if text := strings.TrimSpace(item.Text); text != "" {
			parts = append(parts, text)
		}
		return nil
	}
	var buf [8000]byte
	for {
		n, err := io.ReadFull(input, buf[:])
		if err != nil && err != io.EOF && err != io.ErrUnexpectedEOF {
			return "", errRecognizer
		}
		if n == 0 {
			break
		}
		if n%2 != 0 {
			return "", errRecognizer
		}
		switch api.accept(rec, buf[:n], int32(n)) {
		case 0:
		case 1:
			if err := appendText(api.result(rec)); err != nil {
				return "", err
			}
		default:
			return "", errRecognizer
		}
	}
	if err := appendText(api.final(rec)); err != nil {
		return "", err
	}
	return strings.Join(parts, " "), nil
}
