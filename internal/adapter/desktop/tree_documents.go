package desktop

import "stroka/internal/domain"

func (a *App) ConfigureSystemFiles(open func(string) error) { a.openSystemFile = open }

// В мост передаётся только путь относительно корня. Перед внешним открытием
// повторно проверяем принадлежность файла, даже если первый щелчок уже был.
func (c *Commands) WorkspaceTreeFile(root, rel string, doubleClick bool) (*domain.Document, error) {
	a := c.app
	doc, err := a.workspaces.TreeDocument(root, rel)
	if err != nil || !doubleClick {
		return doc, err
	}
	if doc != nil || a.openSystemFile == nil {
		return nil, nil
	}
	path, err := a.workspaces.EntryPath(root, rel, false)
	if err != nil {
		return nil, err
	}
	return nil, a.openSystemFile(path)
}
