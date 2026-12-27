package desktop

import (
	"context"
	"errors"

	"github.com/wailsapp/wails/v2/pkg/runtime"
	"stroka/internal/usecase/voice"
)

func (c *Commands) voiceUnavailable() error {
	return errors.New(c.app.t("Диктовка в этом окне недоступна"))
}

func (a *App) ConfigureVoice(start func(context.Context, func([]byte), func(error)) (func() error, error), transcribe func(context.Context, []byte, func(string)) (string, error)) {
	a.voice = voice.New(start, transcribe, func(id, state, message string) {
		runtime.EventsEmit(a.ctx, "agent-voice-state", id, state, message)
	}, func(id string, level float64) {
		runtime.EventsEmit(a.ctx, "agent-voice-level", id, level)
	})
}

func (c *Commands) AgentVoiceStart(id string) error {
	if c.app.voice == nil {
		return c.voiceUnavailable()
	}
	return c.app.voice.Start(id)
}

func (c *Commands) AgentVoiceFinish(id string) (string, error) {
	if c.app.voice == nil {
		return "", c.voiceUnavailable()
	}
	return c.app.voice.Finish(id)
}

func (c *Commands) AgentVoiceCancel(id string) error {
	if c.app.voice == nil {
		return c.voiceUnavailable()
	}
	return c.app.voice.Cancel(id)
}
