package projectwatch

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"testing"
	"time"

	"github.com/fsnotify/fsnotify"
	"stroka/internal/domain"
)

func TestRealProjects(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("нет Git")
	}
	t.Setenv("HOME", t.TempDir())
	t.Setenv("GIT_CONFIG_NOSYSTEM", "1")
	t.Setenv("GIT_CONFIG_GLOBAL", os.DevNull)
	for _, key := range []string{"GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR"} {
		t.Setenv(key, "")
		os.Unsetenv(key)
	}
	dir := t.TempDir()
	git := func(where string, args ...string) {
		c := exec.Command("git", append([]string{"-c", "user.name=Test", "-c", "user.email=t@localhost"}, args...)...)
		c.Dir = where
		if data, err := c.CombinedOutput(); err != nil {
			t.Fatalf("%v: %s %v", args, data, err)
		}
	}
	write := func(path, text string) {
		if err := os.WriteFile(path, []byte(text), 0600); err != nil {
			t.Fatal(err)
		}
	}
	root := filepath.Join(dir, "project")
	sub := filepath.Join(root, "sub")
	linked := filepath.Join(dir, "linked")
	git(dir, "init", "-b", "main", root)
	write(filepath.Join(root, "a"), "A")
	git(root, "add", "a")
	git(root, "commit", "-m", "A")
	git(root, "worktree", "add", "-b", "other", linked)
	git(root, "init", sub)
	ch := make(chan domain.ProjectEvent, 64)
	var m Manager
	defer m.Close()
	receive := func(event domain.ProjectEvent) { ch <- event }
	scopes := m.Set(root, []string{linked, sub}, receive)
	if len(scopes) != 2 {
		t.Fatal(scopes)
	}
	wait := func(repo string) domain.ProjectEvent {
		t.Helper()
		timeout := time.After(3 * time.Second)
		for {
			select {
			case event := <-ch:
				if slices.Contains(event.Changed, repo) || event.Full && slices.Contains(event.Scope.Roots, repo) {
					return event
				}
			case <-timeout:
				t.Fatal("нет события", repo)
			}
		}
	}
	file := filepath.Join(sub, "a")
	for i := 0; i < 100; i++ {
		write(file, "A")
	}
	event := wait(sub)
	if len(event.Changed) != 1 || !event.Tree || !slices.Contains(event.Files, file) {
		t.Fatal(event)
	}
	git(sub, "add", "a")
	if len(wait(sub).Refs) != 0 {
		t.Fatal("git add не должен обновлять граф")
	}
	git(sub, "rm", "--cached", "a")
	wait(sub)
	write(filepath.Join(sub, ".gitignore"), "a\n")
	wait(sub)
	git(linked, "switch", "--detach")
	wait(linked)
	git(root, "branch", "new")
	// Порядок доставки общей ссылки в два окна не определён.
	seen := map[string]bool{}
	for !seen[root] || !seen[linked] {
		select {
		case e := <-ch:
			for _, p := range e.Refs {
				seen[p] = true
			}
		case <-time.After(3 * time.Second):
			t.Fatal("не все подписки получили общую ссылку", seen)
		}
	}
	write(filepath.Join(linked, ".gitignore"), "a")
	wait(linked)
	write(filepath.Join(root, ".git", "MERGE_HEAD"), "test")
	wait(root)
	write(file+".tmp", "B")
	if err := os.Rename(file+".tmp", file); err != nil {
		t.Fatal(err)
	}
	if !slices.Contains(wait(sub).Files, file) {
		t.Fatal("атомарная замена")
	}
	nested := filepath.Join(sub, "nested")
	git(sub, "init", nested)
	wait(nested)
	// После перехода остаётся только наблюдатель нового пространства.
	m.Set(linked, nil, receive)
	if len(m.active) != 1 {
		t.Fatal("остался старый наблюдатель")
	}
	m.Close()
	if len(m.Set(root, nil, receive)) != 0 {
		t.Fatal("повторная подписка после закрытия")
	}
}

func TestLostEvents(t *testing.T) {
	// Инъекция той же ошибки, которую fsnotify возвращает при переполнении.
	w := &fsnotify.Watcher{Errors: make(chan error, 1)}
	w.Errors <- fsnotify.ErrEventOverflow
	o := observer{ctx: context.Background(), w: w}
	o.listen(func(domain.ProjectEvent) {
		t.Fatal("частичный ответ после переполнения")
	})
}

func TestRecreatedWithinBatch(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
	defer cancel()
	s := &subscription{path: t.TempDir()}
	w := &fsnotify.Watcher{Events: make(chan fsnotify.Event, 5)}
	o := observer{ctx: ctx, w: w, subscription: s}
	a, b := filepath.Join(s.path, ".agents"), filepath.Join(s.path, ".aws")
	other := filepath.Join(s.path, "notes")
	w.Events <- fsnotify.Event{Name: a, Op: fsnotify.Remove}
	w.Events <- fsnotify.Event{Name: b, Op: fsnotify.Rename}
	w.Events <- fsnotify.Event{Name: a, Op: fsnotify.Create}
	w.Events <- fsnotify.Event{Name: b, Op: fsnotify.Create}
	w.Events <- fsnotify.Event{Name: other, Op: fsnotify.Create}
	var got domain.ProjectEvent
	o.listen(func(event domain.ProjectEvent) {
		got = event
		cancel()
	})
	if !got.Tree || !slices.Equal(got.Files, []string{a, b, other}) || !slices.Equal(got.Removed, []string{a, b}) {
		t.Fatal(got)
	}
}

func TestBurstDeadline(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	w := &fsnotify.Watcher{Events: make(chan fsnotify.Event)}
	s := &subscription{path: t.TempDir()}
	o := observer{ctx: ctx, w: w, subscription: s, repos: map[string]bool{s.path: true}}
	go func() {
		ticker := time.NewTicker(20 * time.Millisecond)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				select {
				case <-ctx.Done():
					return
				case w.Events <- fsnotify.Event{Name: filepath.Join(s.path, "a"), Op: fsnotify.Write}:
				}
			}
		}
	}()
	count := 0
	o.listen(func(e domain.ProjectEvent) { count++; cancel() })
	if count != 1 {
		t.Fatal(count)
	}
}

func TestWatchRecovery(t *testing.T) {
	// Недоступный корень моделирует отказ подписки только у одного проекта.
	project := filepath.Join(t.TempDir(), "missing")
	var m Manager
	defer m.Close()
	events := make(chan domain.ProjectEvent, 8)
	m.Set(project, nil, func(e domain.ProjectEvent) { events <- e })
	if err := os.Mkdir(project, 0700); err != nil {
		t.Fatal(err)
	}
	select {
	case e := <-events:
		if !e.Full || !e.Tree {
			t.Fatal(e)
		}
	case <-time.After(8 * time.Second):
		t.Fatal("не было резервной сверки")
	}
	file := filepath.Join(project, "file")
	if err := os.WriteFile(file, []byte("ok"), 0600); err != nil {
		t.Fatal(err)
	}
	select {
	case e := <-events:
		if e.Full || !slices.Contains(e.Files, file) {
			t.Fatal(e)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("подписка не восстановилась")
	}
}
