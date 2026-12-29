package main

import (
	"context"
	"embed"
	"encoding/json"
	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
	"github.com/wailsapp/wails/v2/pkg/options/linux"
	"github.com/wailsapp/wails/v2/pkg/options/mac"
	"github.com/wailsapp/wails/v2/pkg/options/windows"
	wailsruntime "github.com/wailsapp/wails/v2/pkg/runtime"
	"log"
	"os"
	"path/filepath"
	"runtime"
	"runtime/debug"
	"stroka/internal/adapter/desktop"
	"stroka/internal/domain"
	"stroka/internal/infrastructure/acp"
	"stroka/internal/infrastructure/dbnative"
	"stroka/internal/infrastructure/fileclip"
	"stroka/internal/infrastructure/fileopen"
	"stroka/internal/infrastructure/files"
	"stroka/internal/infrastructure/gitcli"
	"stroka/internal/infrastructure/indexbin"
	"stroka/internal/infrastructure/indexcli"
	"stroka/internal/infrastructure/kafkaclient"
	"stroka/internal/infrastructure/kubeapi"
	"stroka/internal/infrastructure/locale"
	"stroka/internal/infrastructure/microphone"
	"stroka/internal/infrastructure/plantuml"
	"stroka/internal/infrastructure/processes"
	"stroka/internal/infrastructure/profiles"
	"stroka/internal/infrastructure/projectwatch"
	"stroka/internal/infrastructure/speech"
	"stroka/internal/infrastructure/terminal"
	"stroka/internal/infrastructure/windoweffects"
	"stroka/internal/usecase"
	"stroka/internal/usecase/agents"
	"stroka/internal/usecase/connections"
	"stroka/internal/usecase/database"
	"stroka/internal/usecase/kafka"
	"stroka/internal/usecase/kubernetes"
)

//go:embed all:frontend/dist
var assets embed.FS

//go:embed build/appicon.png
var appIcon []byte

//go:embed frontend/src/assets/sheets/*.svg
var sheetIcons embed.FS

//go:embed wails.json
var buildConfig []byte

func main() {
	var config struct {
		Info struct{ ProductVersion string }
	}
	if err := json.Unmarshal(buildConfig, &config); err != nil || config.Info.ProductVersion == "" {
		log.Fatal("В wails.json не задана версия сборки")
	}
	configDir, err := os.UserConfigDir()
	if err != nil {
		log.Fatal(err)
	}
	dictation := speech.Local{Directory: filepath.Join(configDir, "stroka", "voice")}
	if len(os.Args) == 2 && os.Args[1] == speech.Worker {
		os.Exit(dictation.RunWorker(os.Stdin, os.Stdout))
	}
	budget := usecase.NewMemoryBudget(files.MemoryProfile{Directory: filepath.Join(configDir, "stroka")}, debug.SetMemoryLimit)
	documents := usecase.NewDocuments(files.Local{})
	app := desktop.New(documents, usecase.NewSession(documents, &files.Session{Directory: filepath.Join(configDir, "stroka")}), usecase.NewNavigation(files.Local{}), plantuml.Local{})
	language := files.Language{Directory: filepath.Join(configDir, "stroka")}
	app.ConfigureLanguage(language.Load(), locale.System(), language.Store)
	app.ConfigureWorkspaceWindow(os.Args[1:])
	windowProfile := files.WindowProfile{Directory: filepath.Join(configDir, "stroka")}
	window := windowProfile.Load()
	windowMode := app.ConfigureWindowState(window, windowProfile.Store)
	app.ConfigureGit(usecase.NewGit(gitcli.Local{}))
	app.ConfigureSheets(usecase.NewCommandSheets(files.SheetProfile{Directory: filepath.Join(configDir, "stroka")}), func(visible bool, open func(string), hint func(string, float64, uint)) bool {
		return windoweffects.InstallSheetButtons(sheetIcons, visible, open, hint)
	})
	app.ConfigureFileClipboard(fileclip.Copy)
	app.ConfigureAgentFiles(fileclip.Paths, fileclip.Image, files.Local{})
	app.ConfigureSystemFiles(fileopen.Open)
	app.ConfigureProjects(&projectwatch.Manager{})
	app.ConfigureTerminals(usecase.NewTerminals(terminal.Local{}))
	app.ConfigureAgents(agents.New(acp.Local{Version: config.Info.ProductVersion, Language: app.Commands().Language()}))
	app.ConfigureAgentBell(windoweffects.AgentBell)
	app.ConfigureVoice(microphone.Start, dictation.Transcribe)
	app.ConfigureDiagnostics(processes.Read, processes.NewGPU)
	app.ConfigureMemoryBudget(budget)
	app.ConfigurePNGExports(usecase.NewPNGExports(files.Local{}))
	spaces := usecase.NewWorkspaces(&files.Workspace{Directory: filepath.Join(configDir, "stroka")})
	app.ConfigureWorkspaces(spaces)
	app.ConfigureCodeIndex(indexcli.Local{Path: indexbin.Path, MemoryMiB: budget.IndexMiB})
	app.ConfigureClients(desktop.Clients{
		Kafka:      kafka.Client{Reader: kafkaclient.Client{}}.Run,
		Kubernetes: kubernetes.Client{Reader: kubeapi.Client{}}.Run,
		Service:    connections.New(profiles.Store{}, spaces.Current),
		DB:         database.Client{Native: dbnative.Run},
		ReadExport: profiles.ReadExport, WriteExport: profiles.WriteExport,
	})
	app.ConfigureWindowTransparency(windoweffects.SetTransparency)
	app.ConfigureWindowBlur(windoweffects.SetBlur)
	app.ConfigureLightPopups(windoweffects.SetLightPopups)
	app.ConfigureMenuFont(func(openMono bool) { windoweffects.SetMenuFont(openMono, assets) })
	nativeMenu := app.Menu()
	// В Windows системная строка не размещает кнопки справа. Меню и
	// шпаргалки рисуем в одной строке WebView.
	if runtime.GOOS == "windows" {
		nativeMenu = nil
	}
	app.ConfigureGitMenu(func(enabled bool) bool { return runtime.GOOS == "windows" || windoweffects.SetGitMenuEnabled(enabled) })
	app.ConfigureMenuChecks(func(labels []string) bool { return runtime.GOOS == "windows" || windoweffects.SetMenuChecks(labels) })
	defer indexbin.Close()
	// GTK показывает фон контейнера до первого кадра WebKit.
	// После загрузки страницы возвращаем прозрачность для эффектов окна.
	background := &options.RGBA{}
	if runtime.GOOS == "linux" {
		background = &options.RGBA{R: 0x10, G: 0x12, B: 0x15, A: 255}
	}
	windoweffects.PrepareStartupWindow()
	// Сохраняем прежнюю политику GPU при добавлении Linux-иконки.
	err = wails.Run(&options.App{
		DragAndDrop:      &options.DragAndDrop{EnableFileDrop: true},
		Title:            "Stroka",
		BackgroundColour: background,
		Windows:          &windows.Options{WebviewIsTransparent: true, WindowIsTranslucent: true},
		Mac: &mac.Options{
			WebviewIsTransparent: true, WindowIsTranslucent: true,
			Preferences: &mac.Preferences{EnableAutoplayWithoutUserAction: mac.Enabled},
		},
		StartHidden:      true,
		WindowStartState: windowMode,
		Width:            window.Width,
		Height:           window.Height,
		MinWidth:         domain.MinWindowWidth,
		MinHeight:        domain.MinWindowHeight,
		AssetServer:      &assetserver.Options{Assets: assets},
		OnStartup:        func(ctx context.Context) { app.Startup(ctx, windoweffects.StartupFrame) },
		OnDomReady: func(ctx context.Context) {
			windoweffects.InstallContextMenuFilter()
			app.ShowWindow(ctx)
			if runtime.GOOS == "linux" {
				wailsruntime.WindowSetBackgroundColour(ctx, 0, 0, 0, 0)
			}
		},
		OnShutdown:               app.Shutdown,
		OnBeforeClose:            app.BeforeClose,
		Bind:                     []interface{}{app.Commands()},
		Menu:                     nativeMenu,
		EnableDefaultContextMenu: true,
		Linux:                    &linux.Options{Icon: appIcon, WindowIsTranslucent: true, WebviewGpuPolicy: linux.WebviewGpuPolicyNever},
	})
	if err != nil {
		log.Fatal(err)
	}
}
