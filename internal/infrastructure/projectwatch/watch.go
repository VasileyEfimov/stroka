// Package projectwatch связывает подписки ОС со сроком жизни открытых проектов.
package projectwatch

import (
	"context"
	"io/fs"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/fsnotify/fsnotify"
	"stroka/internal/domain"
)

type Manager struct {
	mu     sync.Mutex
	closed bool
	next   int
	active map[string]*subscription
}

type subscription struct {
	id        int
	path      string
	recursive bool
	cancel    context.CancelFunc
	done      chan struct{}
	ready     chan struct{}
	mu        sync.RWMutex
	roots     []string
}

func (s *subscription) snapshot() domain.ProjectScope {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return domain.ProjectScope{ID: s.id, Path: s.path, Roots: s.roots}
}

func contains(parent, path string) bool {
	rel, err := filepath.Rel(parent, path)
	return err == nil && filepath.IsLocal(rel)
}

// Не подписываемся рекурсивно на домашний каталог ради одиночного файла вне Git.
func scope(dir string, project bool) (string, bool) {
	dir = filepath.Clean(dir)
	for p := dir; ; p = filepath.Dir(p) {
		marker := filepath.Join(p, ".git")
		if info, err := os.Lstat(marker); err == nil {
			if gitDirectory(marker, info.IsDir()) != "" {
				return p, true
			}
			break
		}
		if filepath.Dir(p) == p {
			break
		}
	}
	return dir, project
}

func (m *Manager) Set(workspace string, dirs []string, emit func(domain.ProjectEvent)) []domain.ProjectScope {
	m.mu.Lock()
	if m.closed {
		m.mu.Unlock()
		return nil
	}
	wanted := map[string]bool{}
	if filepath.IsAbs(workspace) {
		p, _ := scope(workspace, true)
		wanted[p] = true
	}
	for _, dir := range dirs {
		if !filepath.IsAbs(dir) {
			continue
		}
		p, recursive := scope(dir, false)
		wanted[p] = wanted[p] || recursive
	}
	for path := range wanted {
		for parent := filepath.Dir(path); parent != path; parent = filepath.Dir(parent) {
			if wanted[parent] {
				delete(wanted, path)
				break
			}
			if filepath.Dir(parent) == parent {
				break
			}
		}
	}
	if m.active == nil {
		m.active = map[string]*subscription{}
	}
	for path, s := range m.active {
		if recursive, ok := wanted[path]; !ok || recursive != s.recursive {
			s.cancel()
			<-s.done
			delete(m.active, path)
		}
	}
	var current []*subscription
	for path, recursive := range wanted {
		s := m.active[path]
		if s == nil {
			ctx, cancel := context.WithCancel(context.Background())
			m.next++
			s = &subscription{id: m.next, path: path, recursive: recursive, cancel: cancel, done: make(chan struct{})}
			m.active[path] = s
			s.ready = make(chan struct{})
			go s.run(ctx, s.ready, emit)
		}
		current = append(current, s)
	}
	// Не держим блокировку во время обхода. Закрытие окна прерывает и
	// незаконченный первый обход большого каталога.
	m.mu.Unlock()
	var scopes []domain.ProjectScope
	for _, s := range current {
		<-s.ready
		scopes = append(scopes, s.snapshot())
	}
	return scopes
}

func (m *Manager) Close() {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.closed = true
	for _, s := range m.active {
		s.cancel()
	}
	for _, s := range m.active {
		<-s.done
	}
	m.active = nil
}

type observer struct {
	ctx context.Context
	*subscription
	w *fsnotify.Watcher
	// Каталоги refs и info могут относиться сразу к нескольким linked worktree.
	meta  map[string][]string
	repos map[string]bool
	// После удаления Lstat уже не отличит папку от обычного файла.
	// Храним только пути каталогов, уже охваченных общей подпиской.
	dirs     map[string]bool
	degraded bool
}

func (o *observer) add(path string) {
	if o.w == nil || o.degraded {
		return
	}
	if err := o.w.Add(path); err != nil && (path == o.path || !os.IsNotExist(err)) {
		o.degraded = true
	}
}

func (o *observer) scan(path string, recursive bool) {
	filepath.WalkDir(path, func(p string, d fs.DirEntry, err error) error {
		if o.ctx.Err() != nil {
			return fs.SkipAll
		}
		if err != nil {
			if p == o.path || !os.IsNotExist(err) {
				o.degraded = true
			}
			return nil
		}
		if d.IsDir() && (p == path || d.Name() == "index") && domain.CodeIndexPath(filepath.ToSlash(p)) {
			return fs.SkipDir
		}
		if d.Name() == ".git" && p != o.path {
			if d.Type()&os.ModeSymlink == 0 {
				o.repository(filepath.Dir(p), p, d.IsDir())
			}
			if d.IsDir() {
				return fs.SkipDir
			}
		}
		if d.IsDir() {
			if p != path && !recursive {
				return fs.SkipDir
			}
			if o.dirs == nil {
				o.dirs = make(map[string]bool)
			}
			o.dirs[p] = true
			o.add(p)
		}
		return nil
	})
}

func pointer(path, prefix string) string {
	info, err := os.Lstat(path)
	if err != nil || !info.Mode().IsRegular() || info.Size() > 8192 {
		return ""
	}
	data, err := os.ReadFile(path)
	name, ok := strings.CutPrefix(strings.TrimSpace(string(data)), prefix)
	if err != nil || !ok || name == "" {
		return ""
	}
	if !filepath.IsAbs(name) {
		name = filepath.Join(filepath.Dir(path), name)
	}
	return filepath.Clean(name)
}

// Пустой .git у предка не превращает весь родительский каталог в
// рабочее дерево. Для файла-ссылки проверяем HEAD именно этого worktree.
func gitDirectory(marker string, directory bool) string {
	if !directory {
		marker = pointer(marker, "gitdir: ")
	}
	if marker == "" {
		return ""
	}
	if info, err := os.Lstat(filepath.Join(marker, "HEAD")); err != nil || !info.Mode().IsRegular() {
		return ""
	}
	return marker
}

func (o *observer) repository(root, marker string, directory bool) {
	gitdir := gitDirectory(marker, directory)
	if gitdir == "" {
		// git init может ещё записывать HEAD, когда каталог .git уже появился.
		if directory {
			o.meta[marker] = []string{root}
			o.add(marker)
			if gitDirectory(marker, true) != "" {
				o.repos[root] = true
			} else {
				return
			}
		} else {
			return
		}
		gitdir = marker
	}
	o.repos[root] = true
	common := pointer(filepath.Join(gitdir, "commondir"), "")
	for _, dir := range []string{gitdir, common} {
		if dir == "" {
			continue
		}
		o.meta[dir] = append(o.meta[dir], root)
		o.add(dir)
		if info, err := os.Stat(filepath.Join(dir, "info")); err == nil && info.IsDir() {
			o.add(filepath.Join(dir, "info"))
		}
		o.refs(filepath.Join(dir, "refs"))
	}
}

func (o *observer) refs(path string) {
	filepath.WalkDir(path, func(p string, d fs.DirEntry, err error) error {
		if o.ctx.Err() != nil {
			return fs.SkipAll
		}
		if err == nil && d.IsDir() {
			o.add(p)
		} else if err != nil && !os.IsNotExist(err) {
			o.degraded = true
		}
		return nil
	})
}

type batch struct {
	files, changed, refs map[string]bool
	removed, directories map[string]bool
	tree, full, rebuild  bool
}

func (b *batch) directory(path string) {
	if b.directories == nil {
		b.directories = make(map[string]bool)
	}
	if len(b.directories) < 1024 {
		b.directories[path] = true
	} else {
		b.full = true
	}
}

func (b *batch) record(o *observer, e fsnotify.Event) bool {
	path := e.Name
	if domain.CodeIndexPath(filepath.ToSlash(path)) {
		return false
	}
	// Служебные записи Git в objects, logs и *.lock не меняют снимок.
	for dir := filepath.Dir(path); ; dir = filepath.Dir(dir) {
		if roots, ok := o.meta[dir]; ok {
			rel, _ := filepath.Rel(dir, path)
			name := filepath.ToSlash(rel)
			if strings.HasSuffix(name, ".lock") {
				return false
			}
			switch name {
			case "index", "HEAD", "MERGE_HEAD", "MERGE_MSG", "REBASE_HEAD", "CHERRY_PICK_HEAD", "FETCH_HEAD", "config", "config.worktree", "packed-refs", "info/exclude", "shallow":
			case "refs", "info", "commondir":
				b.rebuild = true
			default:
				if !strings.HasPrefix(name, "refs/") {
					return false
				}
				if e.Has(fsnotify.Create) {
					o.refs(path)
				}
			}
			for _, root := range roots {
				if name == "HEAD" && !o.repos[root] {
					b.rebuild = true
				}
				b.changed[root] = true
				// Сохранение файла и git add не меняют граф коммитов.
				if name == "HEAD" || name == "packed-refs" || name == "refs" || strings.HasPrefix(name, "refs/") {
					if b.refs == nil {
						b.refs = map[string]bool{}
					}
					b.refs[root] = true
				}
			}
			return true
		}
		if filepath.Dir(dir) == dir {
			break
		}
	}
	if e.Has(fsnotify.Create | fsnotify.Remove | fsnotify.Rename) {
		b.tree = true
		// В одной пачке старый путь может исчезнуть и сразу возникнуть
		// заново. По итоговому списку файлов эти случаи не различить.
		if e.Has(fsnotify.Remove|fsnotify.Rename) && len(b.removed) < 1024 {
			if b.removed == nil {
				b.removed = map[string]bool{}
			}
			b.removed[path] = true
		}
		if e.Has(fsnotify.Create) {
			if d, err := os.Lstat(path); err == nil && d.IsDir() && o.recursive && d.Name() != ".git" {
				b.directory(path)
				old := len(o.repos)
				o.scan(path, true)
				if old != len(o.repos) {
					b.full = true
				}
			}
		} else {
			if o.dirs[path] {
				b.directory(path)
				delete(o.dirs, path)
				// При удалении каждый дочерний каталог уже исчез отдельно.
				// При переносе сразу всего поддерева ОС отдаёт только корень.
				if e.Has(fsnotify.Rename) {
					prefix := path + string(filepath.Separator)
					for dir := range o.dirs {
						if strings.HasPrefix(dir, prefix) {
							delete(o.dirs, dir)
						}
					}
				}
			}
			for root := range o.repos {
				if contains(path, root) {
					b.rebuild = true
					break
				}
			}
		}
	}
	if filepath.Base(path) == ".git" || path == o.path {
		b.rebuild = true
	}
	if len(b.files) < 1024 {
		b.files[path] = true
	} else {
		b.full = true
	}
	for dir := filepath.Dir(path); ; dir = filepath.Dir(dir) {
		if o.repos[dir] {
			b.changed[dir] = true
			break
		}
		if dir == o.path || filepath.Dir(dir) == dir {
			break
		}
	}
	return true
}

func (o *observer) publish() {
	o.mu.Lock()
	o.roots = slices.Sorted(maps.Keys(o.repos))
	o.mu.Unlock()
}

// Короткие серии сводятся в одно событие. При непрерывной записи верхняя
// граница задержки не даёт бесконечно отодвигать сверку последнего изменения.
func (s *subscription) run(ctx context.Context, ready chan struct{}, emit func(domain.ProjectEvent)) {
	defer close(s.done)
	for {
		w, err := fsnotify.NewBufferedWatcher(4096)
		o := &observer{ctx: ctx, subscription: s, w: w, degraded: err != nil, meta: map[string][]string{}, repos: map[string]bool{}}
		o.scan(s.path, s.recursive)
		o.publish()
		if ready != nil {
			close(ready)
			ready = nil
		} else if ctx.Err() == nil {
			emit(domain.ProjectEvent{Scope: s.snapshot(), Full: true, Tree: true})
		}
		if !o.degraded {
			o.listen(emit)
		}
		if w != nil {
			w.Close()
		}
		if ctx.Err() != nil {
			return
		}
		// Только неисправная подписка переходит на резервную сверку.
		if o.degraded {
			select {
			case <-ctx.Done():
				return
			case <-time.After(5 * time.Second):
			}
		}
	}
}

func (o *observer) listen(emit func(domain.ProjectEvent)) {
	timer := time.NewTimer(time.Hour)
	timer.Stop()
	defer timer.Stop()
	var deadline time.Time
	b := batch{files: map[string]bool{}, changed: map[string]bool{}}
	for {
		select {
		case <-o.ctx.Done():
			return
		case <-o.w.Errors:
			return // Потеря событий требует повторного обхода и сверки.
		case e, ok := <-o.w.Events:
			if !ok {
				return
			}
			if !b.record(o, e) {
				continue
			}
			if o.degraded {
				return
			}
			if deadline.IsZero() {
				deadline = time.Now().Add(700 * time.Millisecond)
			}
			if left := time.Until(deadline); left > 0 {
				timer.Reset(min(left, 170*time.Millisecond))
				continue
			}
		case <-timer.C:
		}
		timer.Stop()
		if b.rebuild || o.ctx.Err() != nil {
			return
		}
		if b.full {
			o.publish()
		}
		emit(domain.ProjectEvent{
			Scope: o.snapshot(), Refs: slices.Sorted(maps.Keys(b.refs)), Changed: slices.Sorted(maps.Keys(b.changed)),
			Files: slices.Sorted(maps.Keys(b.files)), Removed: slices.Sorted(maps.Keys(b.removed)),
			Directories: slices.Sorted(maps.Keys(b.directories)),
			Tree:        b.tree, Full: b.full,
		})
		b = batch{files: map[string]bool{}, changed: map[string]bool{}}
		deadline = time.Time{}
	}
}
