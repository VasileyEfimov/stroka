package desktop

import (
	"context"
	"errors"
	"github.com/wailsapp/wails/v2/pkg/runtime"
	"stroka/internal/usecase"
)

func (a *App) ConfigureTerminals(t *usecase.Terminals) {
	a.terminals = t
	t.OnReady(func(id int) {
		if a.ctx != nil {
			runtime.EventsEmit(a.ctx, "terminal-ready", id)
		}
	})
}
func (a *App) Shutdown(_ context.Context) {
	if a.codeIndex != nil {
		a.codeIndex.Shutdown()
	}
	if a.voice != nil {
		a.voice.Shutdown()
	}
	if a.clients.Service != nil {
		a.clients.Shutdown()
	}
	if a.agents != nil {
		a.agents.Shutdown()
	}
	a.closeImages()
	if a.diagnostics != nil {
		a.diagnostics.Close()
	}
	if a.projects != nil {
		a.projects.Close()
	}
	if a.terminals != nil {
		a.terminals.Shutdown()
	}
}
func (c *Commands) TerminalOpen(directory string, cols, rows int) (usecase.TerminalInfo, error) {
	if c.app.terminals == nil {
		return usecase.TerminalInfo{}, errors.New(c.app.t("Системный терминал недоступен"))
	}
	return c.app.terminals.Open(directory, cols, rows)
}
func (c *Commands) TerminalPoll(id int) (usecase.TerminalOutput, error) {
	if c.app.terminals == nil {
		return usecase.TerminalOutput{}, errors.New(c.app.t("Системный терминал недоступен"))
	}
	return c.app.terminals.Poll(id)
}
func (c *Commands) TerminalWrite(id int, data string) error {
	if c.app.terminals == nil {
		return errors.New(c.app.t("Системный терминал недоступен"))
	}
	return c.app.terminals.Write(id, data)
}
func (c *Commands) TerminalResize(id, cols, rows int) error {
	if c.app.terminals == nil {
		return errors.New(c.app.t("Системный терминал недоступен"))
	}
	return c.app.terminals.Resize(id, cols, rows)
}
func (c *Commands) TerminalClose(id int) error {
	if c.app.terminals == nil {
		return errors.New(c.app.t("Системный терминал недоступен"))
	}
	return c.app.terminals.Close(id)
}
