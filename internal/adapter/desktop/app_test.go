package desktop

import (
	"os"
	"path/filepath"
	"slices"
	"stroka/internal/infrastructure/files"
	"stroka/internal/usecase"
	"testing"
)

func TestSaveDoesNotOverwriteAnotherTab(t *testing.T) {
	path := filepath.Join(t.TempDir(), "note.md")
	if err := os.WriteFile(path, []byte("Исходный"), 0600); err != nil {
		t.Fatal(err)
	}
	documents := usecase.NewDocuments(files.Local{})
	app := New(documents, nil, usecase.NewNavigation(files.Local{}))
	if _, err := app.Commands().Save(path, "Правка", false, []string{path}); err == nil {
		t.Fatal("разрешена перезапись другой вкладки")
	}
	data, err := os.ReadFile(path)
	if err != nil || string(data) != "Исходный" {
		t.Fatalf("чужой файл изменён: %s %v", data, err)
	}
	doc, err := app.Commands().Save(path, "Правка", false, []string{"", path + ".other"})
	if err != nil || doc.Path != path || doc.Text != "Правка" {
		t.Fatalf("сохранение своей вкладки: %v %v", doc, err)
	}
}

func TestCreatePlantUML(t *testing.T) {
	directory := t.TempDir()
	app := New(usecase.NewDocuments(files.Local{}), nil, usecase.NewNavigation(files.Local{}))
	doc, err := app.Commands().CreatePlantUML(directory, "diagram")
	if err != nil || filepath.Ext(doc.Path) != ".puml" {
		t.Fatalf("создание: %v %v", doc, err)
	}
	if _, err = app.Commands().CreatePlantUML(directory, "diagram"); err == nil {
		t.Fatal("разрешена перезапись")
	}
	if _, err = app.Commands().CreatePlantUML(directory, "../outside"); err == nil {
		t.Fatal("разрешён обход пути")
	}
}

func TestPlantUMLInvalidNames(t *testing.T) {
	app := New(nil, nil, usecase.NewNavigation(files.Local{}))
	for _, name := range []string{"", " ", "name ", "../bad", "CON"} {
		if _, err := app.Commands().CreatePlantUML(t.TempDir(), name); err == nil {
			t.Fatalf("разрешено имя %q", name)
		}
	}
}

func TestSessionCommandsRestoreAllFiles(t *testing.T) {
	directory := t.TempDir()
	first := filepath.Join(directory, "one.md")
	second := filepath.Join(directory, "two.puml")
	for path, text := range map[string]string{first: "Один", second: "@startuml\n@enduml"} {
		if err := os.WriteFile(path, []byte(text), 0600); err != nil {
			t.Fatal(err)
		}
	}
	documents := usecase.NewDocuments(files.Local{})
	commands := New(documents, usecase.NewSession(documents, &files.Session{Directory: filepath.Join(directory, "config")}), nil).Commands()
	if err := commands.RememberSession([]string{second, first}, first); err != nil {
		t.Fatal(err)
	}
	state, err := commands.RestoreSession()
	if err != nil || len(state.Documents) != 2 || state.Documents[0].Path != second || state.ActivePath != first {
		t.Fatalf("мост сессии: %#v %v", state, err)
	}
	legacy, err := commands.Restore()
	if err != nil || legacy.Path != first {
		t.Fatalf("прежний мост: %#v %v", legacy, err)
	}
}

func TestImageSaveTypedDoesNotOpenDialog(t *testing.T) {
	app := New(nil, nil, nil)
	if _, err := app.Commands().SaveTyped("", "данные", true, nil, "image"); err == nil {
		t.Fatal("сохранение изображения не заблокировано")
	}
}

func TestWorkspaceCommandsAndTextSources(t *testing.T) {
	dir := t.TempDir()
	first, second := filepath.Join(dir, "проект"), filepath.Join(dir, "другой")
	for _, root := range []string{first, second} {
		if err := os.Mkdir(root, 0700); err != nil {
			t.Fatal(err)
		}
	}
	app := New(usecase.NewDocuments(files.Local{}), nil, nil)
	app.ConfigureWorkspaces(usecase.NewWorkspaces(&files.Workspace{Directory: filepath.Join(dir, "settings")}))
	c := app.Commands()
	if state, err := c.WorkspaceAttach(first); err != nil || !state.Plain || len(state.Nodes) > 0 {
		t.Fatal(state, err)
	}
	if _, err := c.WorkspaceChange("directory", "", "src"); err != nil {
		t.Fatal(err)
	}
	if state, err := c.WorkspaceExpand("src", true); err != nil || !state.Nodes[0].Expanded {
		t.Fatal(state, err)
	}
	const svg = "<svg xmlns=\"http://www.w3.org/2000/svg\"/>"
	for name, source := range map[string]string{
		"main.go": "package main\r\n", ".env": "MODE=dev", "без расширения": "текст", "map.stroka": "сломанная карта", "a.puml": "@startuml", "a.md": "*текст*", "icon.svg": svg,
	} {
		path := filepath.Join(first, "src", name)
		if err := os.WriteFile(path, []byte(source), 0600); err != nil {
			t.Fatal(err)
		}
		doc, err := c.WorkspaceOpenFile("src/"+name, true)
		if err != nil || doc.Text != source || doc.Format != "text" || doc.Path != path || doc.ImageURL != "" {
			t.Fatalf("%s: %+v %v", name, doc, err)
		}
		fromDialog, err := c.OpenText(path)
		if err != nil || *fromDialog != doc {
			t.Fatalf("%s: %+v %v", name, fromDialog, err)
		}
	}
	found, err := c.WorkspaceSearch(first, "package", nil, 1)
	if err != nil || len(found.Files) != 1 || found.Files[0].Path != "src/main.go" {
		t.Fatal(found, err)
	}
	if err = c.WorkspaceReplace(first, found.Files[0], "package", "PACKAGE"); err != nil {
		t.Fatal(err)
	}
	if doc, err := c.WorkspaceOpenFile("src/main.go", true); err != nil || doc.Text != "PACKAGE main\r\n" {
		t.Fatal(doc, err)
	}
	c.WorkspaceCancelSearch()
	if _, err := c.WorkspaceOpenFile("../другой", true); err == nil {
		t.Fatal("доступ за пределы корня")
	}
	if doc, err := c.WorkspaceOpenFile("src/icon.svg", false); err != nil || doc.Format != "image" {
		t.Fatal(doc, err)
	}
	if _, err := c.SaveTyped(filepath.Join(first, "src", "icon.svg"), svg+"\n", false, nil, "text"); err != nil {
		t.Fatal(err)
	}
	group := []string{"src/main.go", "src/.env"}
	if batch, err := c.WorkspaceBatch(first, "copy", group, ""); err != nil || batch.Done != 2 || batch.Error != "" || batch.State.Root != first {
		t.Fatal(batch, err)
	}
	if _, err := c.WorkspaceAttach(second); err != nil {
		t.Fatal(err)
	}
	if _, err := c.WorkspaceBatch(first, "import", []string{filepath.Join(first, "main.go")}, ""); err == nil {
		t.Fatal("перенос из предыдущего пространства после переключения")
	}
	if _, err := os.Stat(filepath.Join(second, "main.go")); !os.IsNotExist(err) {
		t.Fatal("изменён другой корень", err)
	}
	if _, err := c.WorkspaceOpenFile("src/main.go", true); err == nil {
		t.Fatal("открыт файл предыдущего пространства")
	}
	if entries, err := c.WorkspaceEntries(); err != nil || len(entries) != 2 || entries[0].Root != first || !entries[0].Plain || entries[1].Root != second || !entries[1].Plain {
		t.Fatal(entries, err)
	}
	if list, err := c.WorkspaceList(); err != nil || len(list) != 2 || list[0] != first || list[1] != second {
		t.Fatal(list, err)
	}
	if list, err := c.WorkspaceForget(first); err != nil || len(list) != 1 || list[0] != second {
		t.Fatal(list, err)
	}
	if data, err := os.ReadFile(filepath.Join(first, "src", "icon.svg")); err != nil || string(data) != svg+"\n" {
		t.Fatal(string(data), err)
	}
}

func TestTextSourceRejectsBinaryAndDirectory(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "маска.svg")
	const data = "\x00не текст"
	if err := os.WriteFile(path, []byte(data), 0600); err != nil {
		t.Fatal(err)
	}
	c := New(usecase.NewDocuments(files.Local{}), nil, nil).Commands()
	for _, file := range []string{dir, path} {
		if _, err := c.OpenText(file); err == nil {
			t.Errorf("допущен %s", file)
		}
	}
	if _, err := c.SaveTyped(path, "новое", false, nil, "text"); err == nil {
		t.Fatal("двоичный файл перезаписан текстом")
	}
	if got, err := os.ReadFile(path); err != nil || string(got) != data {
		t.Fatal(string(got), err)
	}
}

func TestViewMenuPanels(t *testing.T) {
	root := New(nil, nil, nil).Menu()
	want := map[string]bool{
		"Показать/скрыть шпаргалки":              true,
		"Показать/скрыть диагностику":            true,
		"Показать/скрыть миникарту редактора":    true,
		"Показать/скрыть миникарту пространства": true,
	}
	for _, group := range root.Items {
		if group.Label == "Вид" {
			for _, item := range group.SubMenu.Items {
				if item.Click != nil && !item.Disabled {
					delete(want, item.Label)
				}
			}
		}
	}
	for label := range want {
		t.Errorf("В меню «Вид» недоступен пункт %q", label)
	}
}

// Проверяем доступность команд до подключения Wails и после смены вкладки.
func TestGitMenu(t *testing.T) {
	app := New(nil, nil, nil)
	groups := []string{"Файл", "Правка", "Вид", "Git", "Настройки", "Справка"}
	commands := []string{"Ветки и теги…", "Fetch…", "Log и Console", "Clone…", "Merge…", "Rollback…", "Pull…", "Commit…", "Push…"}
	for _, enabled := range []bool{false, true} {
		root := app.Menu()
		if enabled {
			root = app.menu(true)
		}
		if len(root.Items) != len(groups) {
			t.Fatalf("число разделов меню %d", len(root.Items))
		}
		for i, label := range groups {
			if root.Items[i].Label != label {
				t.Fatalf("раздел %d: %s", i, root.Items[i].Label)
			}
		}
		for _, item := range root.Items[0].SubMenu.Items {
			if item.Label == "Git Clone…" || item.Label == "Clone…" {
				t.Fatal("Clone остался в разделе Файл")
			}
		}
		items := root.Items[3].SubMenu.Items
		if len(items) != len(commands) {
			t.Fatalf("число команд Git %d", len(items))
		}
		for i, label := range commands {
			if items[i].Label != label || items[i].Click == nil || items[i].Disabled != (!enabled && label != "Clone…") {
				t.Fatalf("пункт Git %s при наличии репозитория %t", label, enabled)
			}
		}
	}
	var calls []bool
	app.ConfigureGitMenu(func(enabled bool) bool {
		calls = append(calls, enabled)
		return true
	})
	app.Commands().SetGitMenuEnabled(true)
	app.Commands().SetGitMenuEnabled(false)
	if len(calls) != 2 || !calls[0] || calls[1] {
		t.Fatal(calls)
	}
}

func TestLightThemeMenu(t *testing.T) {
	app := New(nil, nil, nil)
	app.ConfigureMenuChecks(func([]string) bool { return true })
	app.Commands().SetMenuChecks([]string{"theme:light"})
	for _, item := range app.Menu().Items[2].SubMenu.Items {
		if item.Label != "Цветовая схема" {
			continue
		}
		themes := item.SubMenu.Items
		if len(themes) != 19 || themes[0].Label != "Графит" || themes[1].Label != "Светлая" || themes[2].Label != "Океан" {
			t.Fatal("неверный порядок цветовых схем")
		}
		if !themes[1].Checked || themes[1].Click == nil || !themes[1].IsCheckbox() {
			t.Fatal("пункт Светлая недоступен или не отмечен")
		}
		return
	}
	t.Fatal("нет меню цветовых схем")
}

func TestMenuChecks(t *testing.T) {
	app := New(nil, nil, nil)
	var got []string
	app.ConfigureMenuChecks(func(labels []string) bool {
		got = labels
		return true
	})
	app.ConfigureGitMenu(func(bool) bool { return true })
	c := app.Commands()
	c.SetMenuChecks([]string{"toggleSheets", "terminalReader", "autosave60", "preview", "ideZoom:75", "theme:ocean", "gitLog", "systemLog", "save", "unknown"})
	want := []string{"75%", "Просмотр", "Показать/скрыть шпаргалки", "Океан", "Log и Console", "Автоматически", "OpenMono Regular", "Системные логи", "Автосохранение каждую минуту", "Поддержка экранного диктора в терминале"}
	if !slices.Equal(got, want) {
		t.Fatal(got)
	}
	c.SetGitMenuEnabled(true)
	root := app.Menu()
	help := root.Items[5].SubMenu.Items
	helpTitles := []string{"Инструкция пользователя", "Инструкция Git", "Базы данных", "Kafka", "Kubernetes", "Инструкция по агенту", "Архитектура агентов", "О программе"}
	if len(help) != len(helpTitles) {
		t.Fatal("неверное число пунктов справки", len(help))
	}
	for i, title := range helpTitles {
		if help[i].Label != title || help[i].Click == nil || help[i].IsCheckbox() {
			t.Fatal("недоступен пункт справки", title)
		}
	}
	if !slices.Equal(checkedLabels(root), want) || root.Items[3].SubMenu.Items[0].Disabled {
		t.Fatal("обновление Git потеряло состояние переключателей")
	}
	for _, group := range root.Items {
		for _, item := range group.SubMenu.Items {
			if item.Checked && (!item.IsCheckbox() || item.Click == nil) {
				t.Fatal(item.Label)
			}
		}
	}
	c.SetMenuChecks([]string{"autosaveOff"})
	if !slices.Equal(got, []string{"Автоматически", "OpenMono Regular", "Без автосохранения"}) || app.Menu().Items[3].SubMenu.Items[0].Disabled {
		t.Fatal(got)
	}
}

func TestAutosaveExistingSnapshot(t *testing.T) {
	root := t.TempDir()
	c := windowApp(root).Commands()
	path := filepath.Join(root, "test.md")
	if err := c.Autosave(path, "new", "", "md"); err == nil {
		t.Fatal("создан новый файл")
	}
	if err := os.WriteFile(path, []byte("original\r\n"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := c.Autosave(path, "new", "original\n", "md"); err == nil {
		t.Fatal("пропущено изменение CRLF")
	}
	if err := c.Autosave(path, "new", "original\r\n", "md"); err != nil {
		t.Fatal(err)
	}
	before, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	for _, base := range []string{"new", "original\r\n"} {
		if err := c.Autosave(path, "new", base, "md"); err != nil {
			t.Fatal(err)
		}
		after, err := os.Stat(path)
		if err != nil || !os.SameFile(before, after) || !before.ModTime().Equal(after.ModTime()) {
			t.Fatal("сохранённый файл заменён или изменено время записи", err)
		}
	}
	if err := c.Autosave(path, "stale", "original\r\n", "md"); err == nil {
		t.Fatal("перезапись внешней версии")
	}
	if data, err := os.ReadFile(path); err != nil || string(data) != "new" {
		t.Fatal(string(data), err)
	}
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	if err := c.Autosave(path, "changed", "new", "md"); err == nil {
		t.Fatal("восстановлен удалённый файл")
	}
	if items, err := os.ReadDir(root); err != nil || len(items) != 0 {
		t.Fatal(items, err)
	}
}
