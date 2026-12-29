package desktop

import (
	"context"
	"errors"
	"fmt"
	"github.com/wailsapp/wails/v2/pkg/menu"
	"github.com/wailsapp/wails/v2/pkg/runtime"
	"path/filepath"
	"stroka/internal/domain"
	"stroka/internal/usecase"
	"stroka/internal/usecase/agents"
	"stroka/internal/usecase/codeindex"
	"stroka/internal/usecase/diagnostics"
	"stroka/internal/usecase/voice"
	"sync"
	"sync/atomic"
	"time"
)

// App переводит вызовы Wails в независимые от GUI сценарии документов.
type App struct {
	showWindow         sync.Once
	clients            Clients
	imagesMu           sync.Mutex
	pastedImages       []string
	imagesClosed       bool
	clipboardFiles     func() []string
	clipboardImage     func() []byte
	agentFiles         AgentFiles
	agentSave          func(runtime.SaveDialogOptions) (string, error)
	sheets             *usecase.CommandSheets
	copyFile           func(string) error
	openSystemFile     func(string) error
	sheetButtons       func(bool, func(string), func(string, float64, uint)) bool
	diagnostics        *diagnostics.Monitor
	memory             *usecase.MemoryBudget
	initialWorkspace   string
	secondaryWindow    bool
	openWindow         func(root string, primary bool) error
	saveWindow         func()
	projects           ProjectObserver
	codeIndex          *codeindex.Manager
	git                *usecase.Git
	windowTransparency func(int) error
	windowBlur         func(int) error
	lightPopups        func(bool)
	menuMu             sync.Mutex
	language           string
	preference         string
	saveLanguage       func(string) error
	checked            map[string]bool
	menuChecks         func([]string) bool
	menuFont           func(bool)
	gitEnabled         bool
	gitMenu            func(bool) bool
	terminals          *usecase.Terminals
	agents             *agents.Manager
	voice              *voice.Manager
	agentBell          func() bool
	ctx                context.Context
	documents          *usecase.Documents
	session            *usecase.Session
	navigation         *usecase.Navigation
	renderer           usecase.DiagramRenderer
	workspaces         *usecase.Workspaces
	quitting           atomic.Bool
	pngExports         *usecase.PNGExports
	pngDialog          func(runtime.SaveDialogOptions) (string, error)
	pngOverwrite       func(string) (bool, error)
}

func New(documents *usecase.Documents, session *usecase.Session, navigation *usecase.Navigation, renderer ...usecase.DiagramRenderer) *App {
	app := &App{documents: documents, session: session, navigation: navigation, language: "ru", preference: "auto"}
	if len(renderer) > 0 {
		app.renderer = renderer[0]
	}
	return app
}
func (a *App) Startup(ctx context.Context, frame func()) {
	a.ctx = ctx
	runtime.EventsOnce(ctx, "startup:splash", func(...interface{}) { frame(); a.ShowWindow(ctx) })
}

// Событие заставки обычно приходит первым. OnDomReady страхует запуск
// без раннего скрипта. Повторный показ мог бы перехватить фокус у другого окна.
func (a *App) ShowWindow(ctx context.Context) {
	a.showWindow.Do(func() { runtime.WindowShow(ctx) })
}

func (a *App) open() (*domain.Document, error) {
	path, err := runtime.OpenFileDialog(a.ctx, runtime.OpenDialogOptions{Title: a.t("Открыть документ"), ShowHiddenFiles: true, Filters: []runtime.FileFilter{{DisplayName: a.t("Все файлы"), Pattern: "*"}, {DisplayName: a.t("Документы Stroka"), Pattern: "*.md;*.markdown;*.puml;*.stroka"}, {DisplayName: a.t("Изображения"), Pattern: "*.png;*.jpg;*.jpeg;*.gif;*.webp;*.bmp;*.ico;*.svg"}, {DisplayName: a.t("Текстовые файлы"), Pattern: "*.txt;*.log;*.json;*.yaml;*.yml;*.xml;*.csv;*.go;*.java;*.js;*.css"}}})
	if err != nil || path == "" {
		return nil, err
	}
	doc, err := a.documents.Open(path)
	if err != nil {
		return nil, err
	}
	return &doc, nil
}
func (a *App) saveTyped(path, text string, saveAs bool, occupied []string, format string) (*domain.Document, error) {
	if format == "image" {
		return nil, errors.New(a.t("изображения доступны только для просмотра"))
	}
	if path == "" || saveAs {
		filename := filepath.Base(path)
		if path == "" {
			ext := map[string]string{"mindmap": ".stroka", "puml": ".puml", "text": ".txt"}[format]
			if ext == "" {
				ext = ".md"
			}
			filename = a.t("Без названия") + ext
		}
		selected, err := runtime.SaveFileDialog(a.ctx, runtime.SaveDialogOptions{Title: a.t("Сохранить документ"), DefaultFilename: filename, ShowHiddenFiles: true, Filters: []runtime.FileFilter{{DisplayName: a.t("Все файлы"), Pattern: "*"}, {DisplayName: a.t("Документы"), Pattern: "*.md;*.puml;*.stroka;*.txt"}}})
		if err != nil || selected == "" {
			return nil, err
		}
		if format == "mindmap" {
			selected, err = mindmapSavePath(selected, func(path string) (bool, error) {
				return a.confirmOverwrite("Заменить майнд-карту?", path)
			})
			if err != nil || selected == "" {
				return nil, err
			}
		}
		path = selected
	}
	// Не перезаписываем файл другой вкладки через «Сохранить как».
	for _, other := range occupied {
		if other != "" && filepath.Clean(other) == filepath.Clean(path) {
			return nil, errors.New(a.t("файл уже открыт в другой вкладке"))
		}
	}
	doc := domain.Document{Path: path, Text: text, Format: format}
	if err := a.documents.Save(doc); err != nil {
		return nil, err
	}
	a.codeSaved(doc.Path)
	return &doc, nil
}

// Закрытие проходит через интерфейс, где находится актуальный несохраненный текст.
func (a *App) BeforeClose(ctx context.Context) bool {
	if a.quitting.Load() {
		return false
	}
	runtime.EventsEmit(ctx, "command", "close")
	return true
}
func (a *App) quit() { runtime.Quit(a.ctx) }

// Нативное меню вызывает те же команды, что и кнопки интерфейса.
func (a *App) Menu() *menu.Menu {
	a.menuMu.Lock()
	defer a.menuMu.Unlock()
	return a.menu(a.gitEnabled)
}

func (a *App) menu(gitEnabled bool) *menu.Menu {
	root := menu.NewMenu()
	groups := []struct {
		key   string
		label string
		items [][2]string
	}{
		{"file", "Файл", [][2]string{{"Новый", "new"}, {"Создать файл…", "createFile"}, {"Новая майнд-карта", "newMindmap"}, {"Открыть…", "open"}, {"Открыть как текст…", "openText"}, {"Открыть папку…", "openFolder"}, {"Сохранить", "save"}, {"Сохранить как…", "saveAs"}, {"Закрыть вкладку", "closeTab"}, {"Выход", "close"}}},
		{"edit", "Правка", [][2]string{{"Отменить", "undo"}, {"Повторить", "redo"}, {"Вырезать", "cut"}, {"Копировать", "copy"}, {"Вставить", "paste"}, {"Выделить всё", "selectAll"}, {"Найти…", "find"}, {"Заменить…", "replace"}, {"Найти в пространстве…", "workspaceFind"}, {"Заменить в пространстве…", "workspaceReplace"},
			{"Структура файла", "codeOutline"}, {"Символы пространства", "codeSymbols"},
			{"Перейти к объявлению", "codeDefinition"}, {"Найти реализации", "codeImplementation"},
			{"Назад по коду", "codeBack"}, {"Вперёд по коду", "codeForward"}}},
		{"view", "Вид", [][2]string{{"Эффекты окна…", "appearance"}, {"Параметры диаграммы…", "diagramSettings"}, {"Редактирование", "edit"}, {"Разделённый экран", "split"}, {"Просмотр", "preview"}, {"Показать/скрыть миникарту редактора", "toggleMinimap"}, {"Показать/скрыть миникарту пространства", "toggleWorkspaceMinimap"}, {"Показать/скрыть навигацию", "toggleNavigation"}, {"Показать/скрыть календарь", "toggleCalendar"}, {"Показать/скрыть диагностику", "toggleDiagnostics"}, {"Показать/скрыть шпаргалки", "toggleSheets"}}},
		{"git", "Git", [][2]string{{"Ветки и теги…", "gitBranches"}, {"Fetch…", "gitFetch"}, {"Log и Console", "gitLog"}, {"Clone…", "gitClone"}, {"Merge…", "gitMerge"}, {"Rollback…", "gitRollback"}, {"Pull…", "gitPull"}, {"Commit…", "gitCommit"}, {"Push…", "gitPush"}}},
		{"settings", "Настройки", [][2]string{{"Имя агента…", "agentName"}, {"Показать вводный ролик", "showTour"}, {"Отключить превью", "disableStartupPreview"}, {"Анализ кода", "codeAnalysis"}, {"Системные логи", "systemLog"}, {"Автосохранение каждые 30 секунд", "autosave30"}, {"Автосохранение каждую минуту", "autosave60"}, {"Без автосохранения", "autosaveOff"}, {"Поддержка экранного диктора в терминале", "terminalReader"}}},
		{"help", "Справка", [][2]string{{"Инструкция пользователя", "manual"}, {"Инструкция Git", "gitManual"}, {"Базы данных", "databaseManual"}, {"Kafka", "kafkaManual"}, {"Kubernetes", "kubernetesManual"}, {"Инструкция по агенту", "agentManual"}, {"Архитектура агентов", "agentArchitecture"}, {"О программе", "about"}}},
	}
	add := func(sub *menu.Menu, label, command string) *menu.MenuItem {
		click := func(_ *menu.CallbackData) { runtime.EventsEmit(a.ctx, "command", command) }
		switch command {
		case "edit", "split", "preview", "toggleMinimap", "toggleWorkspaceMinimap", "toggleNavigation",
			"toggleCalendar", "toggleDiagnostics", "toggleSheets", "terminalReader", "systemLog", "gitLog",
			"disableStartupPreview", "codeAnalysis", "autosave30", "autosave60", "autosaveOff":
			return sub.AddCheckbox(label, a.checked[command], nil, click)
		}
		return sub.AddText(label, nil, click)
	}
	for _, group := range groups {
		sub := root.AddSubmenu(a.t(group.label))
		if group.key == "settings" {
			add(sub, a.t("Все настройки…"), "preferences")
			a.languageMenu(sub, func(command string) { runtime.EventsEmit(a.ctx, "command", command) })
			font := sub.AddSubmenu(a.t("Шрифт интерфейса"))
			mono := a.useOpenMono()
			font.AddCheckbox(a.t("Системный"), !mono, nil, func(_ *menu.CallbackData) { runtime.EventsEmit(a.ctx, "command", "uiFont:system") })
			font.AddCheckbox("OpenMono Regular", mono, nil, func(_ *menu.CallbackData) { runtime.EventsEmit(a.ctx, "command", "uiFont:openmono") })
		}
		if group.key == "view" {
			zoom := sub.AddSubmenu(a.t("Масштаб IDE"))
			for value := 100; value >= 75; value -= 5 {
				command := fmt.Sprintf("ideZoom:%d", value)
				zoom.AddCheckbox(fmt.Sprintf("%d%%", value), a.checked[command], nil, func(_ *menu.CallbackData) { runtime.EventsEmit(a.ctx, "command", command) })
			}
		}
		for _, item := range group.items {
			command := item[1]
			entry := add(sub, a.t(item[0]), command)
			entry.Disabled = group.key == "git" && command != "gitClone" && !gitEnabled
		}
		if group.key == "view" {
			a.addWindowEffectsMenu(sub, func(command string) { runtime.EventsEmit(a.ctx, "command", command) })
			schemes := sub.AddSubmenu(a.t("Цветовая схема"))
			for _, theme := range [][2]string{{"Графит", "graphite"}, {"Светлая", "light"}, {"Океан", "ocean"}, {"Аметист", "amethyst"}, {"Индиго", "indigo"}, {"Какао", "cocoa"}, {"Тёмная умбра", "umber"}, {"Слоновая кость", "ivory"}, {"Дневная", "daylight"}, {"Светлая лаванда", "lavender"}, {"Бумага", "paper"}, {"Светлая мята", "mint"}, {"Полночь", "midnight"}, {"Тёмный лес", "forest"}, {"Серая", "gray"}, {"Песочная", "sand"}, {"Белая ночь", "noontime"}, {"Серебро", "cource"}, {"Ночь", "cource-night"}} {
				command := "theme:" + theme[1]
				schemes.AddCheckbox(a.t(theme[0]), a.checked[command], nil, func(_ *menu.CallbackData) { runtime.EventsEmit(a.ctx, "command", command) })
			}
		}
	}
	return root
}

func (a *App) ConfigureGitMenu(update func(bool) bool)        { a.gitMenu = update }
func (a *App) ConfigureMenuChecks(update func([]string) bool) { a.menuChecks = update }
func (a *App) ConfigureMenuFont(update func(bool))            { a.menuFont = update }

func (a *App) useOpenMono() bool { return !a.checked["uiFont:system"] }

// Состояние определяет интерфейс окна, включая выбор через кнопки вне меню.
// В GTK передаём только подписи из локальной модели меню. Снимок хранится
// вместе с доступностью Git, чтобы одно обновление не отменяло другое.
func (c *Commands) SetMenuChecks(commands []string) {
	a := c.app
	a.menuMu.Lock()
	defer a.menuMu.Unlock()
	// До первого снимка меню уже отмечено значение по умолчанию,
	// но GTK ещё не загружал шрифт.
	wasMono := a.checked != nil && a.useOpenMono()
	a.checked = make(map[string]bool, len(commands))
	for _, name := range commands {
		a.checked[name] = true
	}
	if mono := a.useOpenMono(); a.menuFont != nil && mono != wasMono {
		a.menuFont(mono)
	}
	a.refreshMenuChecks()
}

func (a *App) refreshMenuChecks() {
	root := a.menu(a.gitEnabled)
	if a.menuChecks != nil && a.menuChecks(checkedLabels(root)) {
		return
	}
	if a.ctx != nil {
		runtime.MenuSetApplicationMenu(a.ctx, root)
	}
}

func checkedLabels(root *menu.Menu) []string {
	var labels []string
	for _, item := range root.Items {
		if item.SubMenu != nil {
			labels = append(labels, checkedLabels(item.SubMenu)...)
		} else if item.Checked {
			labels = append(labels, item.Label)
		}
	}
	return labels
}

// На GTK обновляем существующие пункты, на остальных платформах передаём
// Wails новое меню без изменения объектов, которые уже использует окно.
func (c *Commands) SetGitMenuEnabled(enabled bool) {
	a := c.app
	a.menuMu.Lock()
	defer a.menuMu.Unlock()
	a.gitEnabled = enabled
	if a.gitMenu != nil && a.gitMenu(enabled) {
		return
	}
	if a.ctx != nil {
		runtime.MenuSetApplicationMenu(a.ctx, a.menu(enabled))
	}
}

// Commands ограничивает мост Wails пользовательскими операциями: служебные
// методы жизненного цикла и структуры нативного меню не попадают в bindings.
type Commands struct{ app *App }

func (a *App) Commands() *Commands                  { return &Commands{app: a} }
func (c *Commands) Open() (*domain.Document, error) { return c.app.open() }

// OpenText принимает путь из дерева либо запрашивает его для команды меню «Файл».
func (c *Commands) OpenText(path string) (*domain.Document, error) {
	if path == "" {
		selected, err := runtime.OpenFileDialog(c.app.ctx, runtime.OpenDialogOptions{Title: c.app.t("Открыть как текст"), ShowHiddenFiles: true})
		if err != nil || selected == "" {
			return nil, err
		}
		path = selected
	}
	doc, err := c.app.documents.OpenText(path)
	if err != nil {
		return nil, err
	}
	return &doc, nil
}

func (c *Commands) Save(path, text string, saveAs bool, occupied []string) (*domain.Document, error) {
	return c.app.saveTyped(path, text, saveAs, occupied, "md")
}
func (c *Commands) Autosave(path, text, before, format string) error {
	if err := c.app.documents.Autosave(domain.Document{Path: path, Text: text, Format: format}, before); err != nil {
		return err
	}
	if text != before {
		c.app.codeSaved(path)
	}
	return nil
}
func (c *Commands) Quit() {
	if c.app.beginQuit() {
		c.app.quit()
	}
}

func (c *Commands) Restore() (*domain.Document, error) { return c.app.session.Restore() }
func (c *Commands) Remember(path string) error         { return c.app.session.Remember(path) }
func (c *Commands) RestoreWorkspaceSession(root string, startup bool) (usecase.RestoredSession, error) {
	// В новом окне не подмешиваем старый сеанс без пространства.
	return c.app.session.RestoreWorkspaceSession(root, startup && c.app.initialWorkspace == "")
}
func (c *Commands) RememberWorkspaceSession(root string, paths []string, activePath string) error {
	return c.app.session.RememberWorkspaceSession(root, paths, activePath)
}
func (c *Commands) RestoreSession() (usecase.RestoredSession, error) {
	return c.app.session.RestoreSession()
}
func (c *Commands) RememberSession(paths []string, activePath string) error {
	return c.app.session.RememberSession(paths, activePath)
}

// Выбор родительского каталога нужен для нового сеанса без открытого файла.
func (c *Commands) ChooseDirectory() (string, error) {
	return runtime.OpenDirectoryDialog(c.app.ctx, runtime.OpenDialogOptions{Title: c.app.t("Выберите каталог"), ShowHiddenFiles: true})
}
func (c *Commands) CreateFile(parent, name string) (*domain.Document, error) {
	return c.app.navigation.CreateFile(parent, name)
}
func (c *Commands) CreateMarkdown(parent, name string) (*domain.Document, error) {
	return c.app.navigation.CreateMarkdown(parent, name)
}
func (c *Commands) CreateDirectory(parent, name string) (string, error) {
	return c.app.navigation.CreateDirectory(parent, name)
}

func (c *Commands) CreatePlantUML(parent, name string) (*domain.Document, error) {
	return c.app.navigation.CreatePlantUML(parent, name)
}
func (c *Commands) RenderPlantUML(text string) (string, error) {
	if c.app.renderer == nil {
		return "", errors.New(c.app.t("движок PlantUML не подключён"))
	}
	return c.app.renderer.Render(text)
}

func (c *Commands) RenderPlantUMLWithOptions(text string, options domain.DiagramOptions) (string, error) {
	renderer, ok := c.app.renderer.(usecase.ConfigurableDiagramRenderer)
	if !ok {
		return "", errors.New(c.app.t("движок не поддерживает параметры рендеринга"))
	}
	return renderer.RenderWithOptions(text, options.Normalized())
}

func (c *Commands) SaveTyped(path, text string, saveAs bool, occupied []string, format string) (*domain.Document, error) {
	return c.app.saveTyped(path, text, saveAs, occupied, format)
}

// ConfigureWorkspaces подключает независимый жизненный цикл пространства.
func (a *App) ConfigureWorkspaces(workspaces *usecase.Workspaces) { a.workspaces = workspaces }
func (c *Commands) WorkspaceDefault() (string, error)             { return c.app.workspaces.DefaultPath() }
func (c *Commands) WorkspaceEntries() ([]domain.WorkspaceEntry, error) {
	return c.app.workspaces.Entries()
}
func (c *Commands) WorkspaceList() ([]string, error) { return c.app.workspaces.List() }
func (c *Commands) WorkspaceForget(path string) ([]string, error) {
	return c.app.workspaces.Forget(path)
}
func (c *Commands) WorkspaceAttach(path string) (domain.Workspace, error) {
	return c.app.workspaces.Attach(path)
}
func (c *Commands) WorkspaceExpand(path string, expanded bool) (domain.Workspace, error) {
	return c.app.workspaces.Expand(path, expanded)
}
func (c *Commands) WorkspaceOpen(path string, create, recover bool) (domain.Workspace, error) {
	return c.app.workspaces.Open(path, create, recover)
}
func (c *Commands) WorkspaceSearch(root, phrase string, tabs map[string]int, request int) (domain.WorkspaceSearchResult, error) {
	// Первое совпадение показываем сразу. Остальные передаём порциями,
	// чтобы не ставить в очередь WebView событие на каждый файл.
	var batch []domain.WorkspaceMatch
	var last time.Time
	return c.app.workspaces.Search(root, phrase, tabs, func(match domain.WorkspaceMatch) {
		if c.app.ctx == nil {
			return
		}
		batch = append(batch, match)
		if len(batch) < 128 && time.Since(last) < 80*time.Millisecond {
			return
		}
		runtime.EventsEmit(c.app.ctx, "workspace-search-results", request, batch)
		last = time.Now()
		batch = nil
	})
}

func (c *Commands) WorkspaceSearchContext(root, rel, phrase string, offset int64) (string, error) {
	return c.app.workspaces.SearchContext(root, rel, phrase, offset)
}
func (c *Commands) WorkspaceCancelSearch() { c.app.workspaces.CancelSearch() }
func (c *Commands) WorkspaceReplace(root string, match domain.WorkspaceMatch, phrase, replacement string) error {
	return c.app.workspaces.Replace(root, match, phrase, replacement)
}
func (c *Commands) WorkspaceRefresh() (domain.Workspace, error) { return c.app.workspaces.Refresh() }
func (c *Commands) WorkspaceChange(action, path, name string) (domain.Workspace, error) {
	return c.app.workspaces.Change(action, path, name)
}
func (c *Commands) WorkspaceBatch(root, action string, paths []string, parent string) (domain.WorkspaceBatchResult, error) {
	return c.app.workspaces.Batch(root, action, paths, parent)
}
func (c *Commands) WorkspaceImport(source, parent, name string, move bool) (domain.Workspace, error) {
	return c.app.workspaces.Import(source, parent, name, move)
}
func (c *Commands) WorkspaceOpenFile(rel string, asText bool) (domain.Document, error) {
	path, err := c.app.workspaces.FilePath(rel)
	if err != nil {
		return domain.Document{}, err
	}
	if asText {
		return c.app.documents.OpenText(path)
	}
	return c.app.documents.Open(path)
}

func (c *Commands) OpenPath(path string) (domain.Document, error) { return c.app.documents.Open(path) }

func (c *Commands) CreateMindmap(parent, name string) (*domain.Document, error) {
	return c.app.navigation.CreateMindmap(parent, name)
}
