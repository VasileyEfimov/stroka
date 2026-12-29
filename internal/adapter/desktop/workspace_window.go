package desktop

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"slices"

	"stroka/internal/domain"
)

const workspaceFlag = "--workspace"
const restartWorkspaceFlag = "--restart-workspace"

// Явный корень принадлежит только этому запуску. Передача через общую
// настройку последнего пространства создала бы гонку между двумя окнами.
func (a *App) ConfigureWorkspaceWindow(args []string) {
	if len(args) == 2 && (args[0] == workspaceFlag || args[0] == restartWorkspaceFlag) {
		a.initialWorkspace = args[1]
		a.secondaryWindow = args[0] == workspaceFlag
	}
	a.openWindow = launchWorkspace
}

func workspaceWindowArgs(root string, primary bool) []string {
	if primary {
		if root == "" {
			return nil
		}
		return []string{restartWorkspaceFlag, root}
	}
	return []string{workspaceFlag, root}
}

func launchWorkspace(root string, primary bool) error {
	executable, err := os.Executable()
	if err != nil {
		return err
	}
	// Команда фиксирована, весь путь передаётся одним аргументом без оболочки.
	cmd := exec.Command(executable, workspaceWindowArgs(root, primary)...)
	if err = cmd.Start(); err != nil {
		return err
	}
	// Окно независимо от жизненного цикла родителя. Пока родитель жив,
	// забираем статус завершившегося процесса, не блокируя интерфейс.
	go func() { _ = cmd.Wait() }()
	return nil
}

func (c *Commands) checkWorkspace(root string) error {
	if c.app.workspaces == nil || !filepath.IsAbs(root) {
		return errors.New(c.app.t("выберите пространство из списка"))
	}
	paths, err := c.app.workspaces.List()
	if err != nil {
		return err
	}
	if !slices.Contains(paths, root) {
		return errors.New(c.app.t("пространство отсутствует в списке"))
	}
	stat, err := os.Lstat(root)
	if err != nil {
		return err
	}
	if !stat.IsDir() {
		return errors.New(c.app.t("пространство должно быть обычным каталогом"))
	}
	return nil
}

func (c *Commands) WorkspaceLast() (string, error) {
	if root := c.app.initialWorkspace; root != "" {
		if err := c.checkWorkspace(root); err != nil {
			return "", err
		}
		return root, nil
	}
	return c.app.workspaces.Last()
}

func (c *Commands) WorkspacePrepareWindow(path string, create bool) (domain.WorkspaceEntry, error) {
	return c.app.workspaces.PrepareWindow(path, create)
}

func (c *Commands) WorkspaceOpenWindow(root string) error {
	return c.openWorkspaceWindow(root, false)
}

func (c *Commands) openWorkspaceWindow(root string, primary bool) error {
	if err := c.checkWorkspace(root); err != nil {
		return err
	}
	if c.app.openWindow == nil {
		return errors.New(c.app.t("запуск нового окна недоступен"))
	}
	if err := c.app.openWindow(root, primary); err != nil {
		return fmt.Errorf("%s: %w", c.app.t("не удалось открыть новое окно"), err)
	}
	return nil
}

// Restart вызывается после сохранения сеансов и проверки правок. При ошибке
// запуска окно остаётся открытым. Остальные окна Stroka не затрагиваются.
func (c *Commands) Restart(root string) error {
	return c.restart(root, c.app.quit)
}

func (c *Commands) restart(root string, quit func()) error {
	if !c.app.beginQuit() {
		return nil
	}
	if err := c.startReplacement(root); err != nil {
		c.app.quitting.Store(false)
		return err
	}
	quit()
	return nil
}

func (c *Commands) startReplacement(root string) error {
	if root != "" {
		if c.app.workspaces == nil || !c.app.workspaces.Current(root) {
			return errors.New(c.app.t("пространство изменилось"))
		}
		return c.openWorkspaceWindow(root, !c.app.secondaryWindow)
	}
	if c.app.openWindow == nil {
		return errors.New(c.app.t("запуск нового окна недоступен"))
	}
	return c.app.openWindow("", !c.app.secondaryWindow)
}
