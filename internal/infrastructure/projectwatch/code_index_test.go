package projectwatch

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/fsnotify/fsnotify"
)

func TestCodeIndexNoSubscription(t *testing.T) {
	root := t.TempDir()
	cache := filepath.Join(root, ".stroka", "index")
	db := filepath.Join(root, ".stroka", ".db")
	src := filepath.Join(root, "com.example")
	for _, dir := range []string{filepath.Join(cache, "chunks"), db, filepath.Join(src, "child")} {
		if err := os.MkdirAll(dir, 0700); err != nil {
			t.Fatal(err)
		}
	}
	o := &observer{ctx: t.Context(), subscription: &subscription{path: root, recursive: true}}
	o.scan(root, true)
	if o.dirs[cache] || o.dirs[filepath.Join(cache, "chunks")] || !o.dirs[db] || !o.dirs[filepath.Join(src, "child")] {
		t.Fatal(o.dirs)
	}
	b := batch{files: map[string]bool{}, changed: map[string]bool{}}
	for _, op := range []fsnotify.Op{fsnotify.Create, fsnotify.Rename, fsnotify.Remove, fsnotify.Write} {
		for _, path := range []string{cache, filepath.Join(cache, "chunks", "cache.go")} {
			if b.record(o, fsnotify.Event{Name: path, Op: op}) || b.tree || b.full {
				t.Fatalf("уведомление от индекса %v %s", op, path)
			}
		}
	}
	if !b.record(o, fsnotify.Event{Name: src, Op: fsnotify.Rename}) || !b.directories[src] || o.dirs[src] || o.dirs[filepath.Join(src, "child")] {
		t.Fatal("не обработан перенос каталога", b, o.dirs)
	}
	file := filepath.Join(db, "profile.yml")
	if !b.record(o, fsnotify.Event{Name: file, Op: fsnotify.Remove}) || b.directories[file] || !b.removed[file] {
		t.Fatal("изменено наблюдение за профилями", b)
	}
}
