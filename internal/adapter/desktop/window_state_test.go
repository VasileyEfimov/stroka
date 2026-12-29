package desktop

import (
	"sync"
	"sync/atomic"
	"testing"

	"github.com/wailsapp/wails/v2/pkg/options"

	"stroka/internal/domain"
	"stroka/internal/infrastructure/files"
)

func TestWindowStartState(t *testing.T) {
	for mode, want := range map[string]options.WindowStartState{
		domain.WindowNormal: options.Normal, domain.WindowMaximised: options.Maximised,
		domain.WindowFullscreen: options.Fullscreen, "minimised": options.Maximised,
	} {
		a := &App{}
		state := domain.DefaultWindowState()
		state.Mode = mode
		if got := a.ConfigureWindowState(state, nil); got != want {
			t.Fatalf("%s: получен режим %d, ожидался %d", mode, got, want)
		}
	}
}

func TestWindowStateRestart(t *testing.T) {
	for _, primary := range []bool{false, true} {
		for _, root := range []string{"", t.TempDir()} {
			app := windowApp(t.TempDir(), workspaceWindowArgs(root, primary)...)
			if app.secondaryWindow == primary || app.initialWorkspace != root {
				t.Fatal(primary, root, app.secondaryWindow, app.initialWorkspace)
			}
			if root != "" {
				if _, err := app.Commands().WorkspaceAttach(root); err != nil {
					t.Fatal(err)
				}
			}
			var saved, opened bool
			app.saveWindow = func() { saved = true }
			app.openWindow = func(path string, main bool) error {
				if main != primary || saved != primary || path != root {
					t.Fatalf("перед перезапуском основное окно %t, запись %t, путь %q", main, saved, path)
				}
				opened = true
				return nil
			}
			if err := app.Commands().restart(root, func() {}); err != nil || !opened {
				t.Fatal(opened, err)
			}
		}
	}
}

func TestWindowStateSavedOnce(t *testing.T) {
	var writes atomic.Int32
	app := &App{saveWindow: func() { writes.Add(1) }}
	var quits sync.WaitGroup
	for range 10 {
		quits.Go(func() { app.beginQuit() })
	}
	quits.Wait()
	if writes.Load() != 1 {
		t.Fatal(writes.Load())
	}
}

func TestWindowStateClose(t *testing.T) {
	dir := t.TempDir()
	profile := files.WindowProfile{Directory: dir}
	main := windowApp(dir)
	secondary := windowApp(dir, workspaceFlag, t.TempDir())
	want := domain.WindowState{Mode: domain.WindowFullscreen, Width: 1040, Height: 680}
	main.saveWindow = func() {
		if err := profile.Store(want); err != nil {
			t.Fatal(err)
		}
	}
	secondary.saveWindow = func() {
		t.Fatal("второе окно меняет настройки главного при выходе")
	}
	for _, app := range []*App{main, secondary} {
		if !app.beginQuit() || app.BeforeClose(t.Context()) {
			t.Fatal("уже подтверждённое закрытие отклонено")
		}
	}
	if got := profile.Load(); got != want {
		t.Fatal(got)
	}
}
