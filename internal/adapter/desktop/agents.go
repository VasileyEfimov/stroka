package desktop

import (
	"errors"
	"fmt"

	"github.com/wailsapp/wails/v2/pkg/runtime"
	"stroka/internal/usecase/agents"
)

func (a *App) ConfigureAgents(manager *agents.Manager) { a.agents = manager }
func (a *App) ConfigureAgentBell(ring func() bool)     { a.agentBell = ring }
func (c *Commands) AgentBell() bool {
	return c.app.agentBell != nil && c.app.agentBell()
}

func (c *Commands) AgentAvailability() map[string]bool { return c.app.agents.Available() }
func (c *Commands) agentUpdate(event agents.Event) {
	if c.app.ctx != nil {
		runtime.EventsEmit(c.app.ctx, "agent-update", event)
	}
}

// WebView выбирает действие по постоянному признаку ошибки, независимо
// от языка человека и текста, который вернул внешний клиент.
func agentError(err error) error {
	if errors.Is(err, agents.ErrLogin) {
		return fmt.Errorf("AGENT_LOGIN_REQUIRED:%w", err)
	}
	return err
}

func (c *Commands) AgentChats(id, agent, root, cursor string) (agents.Page, error) {
	page, err := c.app.agents.Chats(id, agent, root, cursor)
	return page, agentError(err)
}
func (c *Commands) AgentChangeChat(id, agent, root, chat, action, title string) error {
	return c.app.agents.ChangeChat(id, agent, root, chat, action, title)
}
func (c *Commands) AgentChildren(id, agent, root, parent, child string) ([]agents.Child, error) {
	return c.app.agents.Children(id, agent, root, parent, child)
}
func (c *Commands) AgentLoad(id, agent, root, chat string) ([]agents.Line, error) {
	lines, err := c.app.agents.Load(id, agent, root, chat)
	return lines, agentError(err)
}
func (c *Commands) AgentSend(id, agent, root, text, chat string) (agents.Result, error) {
	result, err := c.app.agents.Run(id, agent, root, text, chat, c.agentUpdate)
	return result, agentError(err)
}
func (c *Commands) AgentLogin(id, agent, root, key string) error {
	return c.app.agents.Login(id, agent, root, key, c.agentUpdate)
}
func (c *Commands) AgentStop(id string) { c.app.agents.Stop(id) }
func (c *Commands) AgentAnswer(id string, ticket int, choice string) bool {
	return c.app.agents.Answer(id, ticket, choice)
}
func (c *Commands) AgentReset(agent, root string) error { return c.app.agents.Reset(agent, root) }

func (c *Commands) AgentSettings(id, agent, root, chat, control, value string) (agents.Settings, error) {
	return c.app.agents.Settings(id, agent, root, chat, control, value)
}
func (c *Commands) AgentSteer(id, text string) (bool, error) { return c.app.agents.Steer(id, text) }
func (c *Commands) AgentChooseFiles() ([]string, error) {
	return runtime.OpenMultipleFilesDialog(c.app.ctx, runtime.OpenDialogOptions{Title: c.app.t("Добавить файлы к сообщению"), ShowHiddenFiles: true})
}
