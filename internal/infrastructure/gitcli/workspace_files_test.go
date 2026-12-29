package gitcli_test

import (
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"runtime"
	"strings"
	"testing"

	"stroka/internal/domain"
	"stroka/internal/infrastructure/gitcli"
)

func TestWorkspaceFilesMixedIndex(t *testing.T) {
	root, _ := repo(t)
	client := gitcli.Local{}
	file := func(name string) string { return filepath.Join(root, name) }
	for _, name := range []string{"clean", "deleted", "partial"} {
		put(t, file(name), "исходный")
	}
	run(t, root, "add", ".")
	run(t, root, "commit", "-m", "Основа")
	run(t, root, "rm", "--cached", "deleted")
	put(t, file("a.txt"), "изменённый")
	put(t, file("partial"), "индекс")
	put(t, file("new"), "индекс")
	run(t, root, "add", "partial", "new")
	put(t, file("partial"), "рабочая версия")
	put(t, file("new"), "рабочая версия")
	put(t, file(".gitignore"), "*.log\n")
	for _, name := range []string{"test.log", "x[1]", "x1", "later", "intent"} {
		put(t, file(name), "данные")
	}
	run(t, root, "add", "-N", "intent")
	paths := []string{file("a.txt"), file("clean"), file("new"), file("partial"), file("test.log"),
		file("deleted"), file("x[1]"), file("later"), file("intent"), file("x[1]")}
	got, err := client.WorkspaceFiles(t.Context(), paths)
	want := []domain.GitWorkspaceGroup{{
		Root: root, Modified: []int{0, 3}, Added: []int{2}, Untracked: []int{6, 7},
		Ignore: []int{0, 1, 2, 3, 5, 6, 7, 8},
	}}
	if err != nil || !reflect.DeepEqual(got, want) {
		t.Fatalf("меню %+v, %v, ожидалось %+v", got, err, want)
	}
	// После открытия меню другой процесс успел изменить правила.
	put(t, file(".gitignore"), "*.log\nlater\n")
	before := run(t, root, "ls-files", "-s", "--", "a.txt", "clean", "partial", "new", "deleted", "intent")
	for _, count := range []int{1, 0} {
		if n, err := client.RunWorkspaceFiles(t.Context(), paths, root, "add"); err != nil || n != count {
			t.Fatalf("добавлено %d вместо %d, %v", n, count, err)
		}
	}
	if after := run(t, root, "ls-files", "-s", "--", "a.txt", "clean", "partial", "new", "deleted", "intent"); after != before {
		t.Fatalf("чужие изменения индекса: %s", after)
	}
	if got := run(t, root, "ls-files", "--", "test.log", "later", "x1", "x*"); got != "x[1]" {
		t.Fatal(got)
	}
	if _, err := client.RunWorkspaceFiles(t.Context(), paths, root, "unstageNew"); err == nil {
		t.Fatal("перезаписана версия нового файла, существующая только в индексе")
	}
	if got := run(t, root, "show", ":new"); got != "индекс" {
		t.Fatal(got)
	}
	put(t, file("new"), "индекс")
	for _, count := range []int{2, 0} {
		if n, err := client.RunWorkspaceFiles(t.Context(), paths, root, "unstageNew"); err != nil || n != count {
			t.Fatalf("убрано %d вместо %d, %v", n, count, err)
		}
	}
	if run(t, root, "show", ":partial") != "индекс" || run(t, root, "ls-files", "new", "x*") != "" {
		t.Fatal("неверный состав индекса")
	}
	if data, err := os.ReadFile(file("x[1]")); err != nil || string(data) != "данные" {
		t.Fatal("изменён файл на диске", err)
	}
}

func TestWorkspaceFilesIgnore(t *testing.T) {
	root, _ := repo(t)
	client := gitcli.Local{}
	run(t, root, "add", "a.txt")
	run(t, root, "commit", "-m", "Основа")
	if err := os.Mkdir(filepath.Join(root, "sub"), 0700); err != nil {
		t.Fatal(err)
	}
	var paths []string
	for _, name := range []string{"a.txt", "sub/file.log", "sub/ignore", "sub/test [1]", "keep.log", "plain", "local"} {
		path := filepath.Join(root, name)
		paths = append(paths, path)
		put(t, path, "данные")
	}
	run(t, root, "add", "plain")
	put(t, filepath.Join(root, "sub", ".gitignore"), "ignore\n")
	put(t, filepath.Join(root, ".git", "info", "exclude"), "local\n")
	name := filepath.Join(root, ".gitignore")
	const original = "*.log\r\n!keep.log\r\na.txt\r\n# конец"
	put(t, name, original)
	if err := client.RunWorkspace(t.Context(), paths[0], false, root, "ignore"); err != nil {
		t.Fatal(err)
	}
	got, err := client.WorkspaceFiles(t.Context(), paths)
	if err != nil || len(got) != 1 || !reflect.DeepEqual(got[0].Ignore, []int{3, 4, 5}) {
		t.Fatalf("меню %+v, %v", got, err)
	}
	before := run(t, root, "ls-files", "-s")
	for _, count := range []int{3, 0} {
		if n, err := client.RunWorkspaceFiles(t.Context(), paths, root, "ignore"); err != nil || n != count {
			t.Fatalf("добавлено правил %d вместо %d, %v", n, count, err)
		}
	}
	if after := run(t, root, "ls-files", "-s"); after != before {
		t.Fatalf("при игнорировании изменился индекс: %s", after)
	}
	if data, err := os.ReadFile(name); err != nil || string(data) != original+"\r\n/sub/test\\ \\[1\\]\r\n/keep.log\r\n/plain\r\n" {
		t.Fatalf("содержимое .gitignore %q, %v", data, err)
	}
}

func TestWorkspaceFilesIgnoreException(t *testing.T) {
	root, _ := repo(t)
	client := gitcli.Local{}
	paths := []string{filepath.Join(root, "a.txt"), filepath.Join(root, "other.txt")}
	put(t, paths[1], "данные")
	name := filepath.Join(root, ".gitignore")
	const original = "/a.txt\n!a.txt\n*.log\n"
	put(t, name, original)
	if n, err := client.RunWorkspaceFiles(t.Context(), paths, root, "ignore"); err != nil || n != 1 {
		t.Fatalf("добавлено %d правил, %v", n, err)
	}
	if data, err := os.ReadFile(name); err != nil || string(data) != original+"/other.txt\n" {
		t.Fatalf("содержимое .gitignore %q, %v", data, err)
	}
}

func TestWorkspaceFilesConflict(t *testing.T) {
	_, q := conflictedPull(t)
	client := gitcli.Local{}
	paths := []string{q.File}
	got, err := client.WorkspaceFiles(t.Context(), paths)
	if err != nil || len(got) != 1 || len(got[0].Modified)+len(got[0].Added)+len(got[0].Untracked) != 0 {
		t.Fatalf("конфликт попал в операции с индексом %+v, %v", got, err)
	}
	before := run(t, q.Root, "ls-files", "-u")
	for _, action := range []string{"add", "unstageNew"} {
		if n, err := client.RunWorkspaceFiles(t.Context(), paths, q.Root, action); err != nil || n != 0 {
			t.Fatalf("%s: обработано %d вместо 0, %v", action, n, err)
		}
	}
	if before == "" || before != run(t, q.Root, "ls-files", "-u") {
		t.Fatal("изменились стадии слияния")
	}
}

func TestWorkspaceFilesSkipFilters(t *testing.T) {
	root, _ := repo(t)
	client := gitcli.Local{}
	paths := []string{filepath.Join(root, "a.txt"), filepath.Join(root, "other.txt")}
	run(t, root, "add", "a.txt")
	run(t, root, "commit", "-m", "Основа")
	put(t, paths[0], "изменённый")
	put(t, paths[1], "новый")
	put(t, filepath.Join(root, ".gitattributes"), "*.txt filter=demo\n")
	run(t, root, "config", "filter.demo.clean", "exit 1")
	run(t, root, "config", "filter.demo.required", "true")
	got, err := client.WorkspaceFiles(t.Context(), paths)
	if err != nil || len(got) != 1 || len(got[0].Modified) != 0 || !reflect.DeepEqual(got[0].Untracked, []int{1}) {
		t.Fatalf("меню с локальным фильтром %+v, %v", got, err)
	}
}

func TestWorkspaceFilesRoots(t *testing.T) {
	root, _ := repo(t)
	client := gitcli.Local{}
	run(t, root, "init", "nested")
	nested := filepath.Join(root, "nested")
	paths := []string{filepath.Join(root, "a.txt"), filepath.Join(t.TempDir(), "outside"), filepath.Join(nested, "nested.txt")}
	put(t, paths[1], "вне Git")
	put(t, paths[2], "вложенный")
	got, err := client.WorkspaceFiles(t.Context(), paths)
	if err != nil || len(got) != 2 || got[0].Root != root || got[1].Root != nested ||
		!reflect.DeepEqual(got[0].Untracked, []int{0}) || !reflect.DeepEqual(got[1].Untracked, []int{2}) {
		t.Fatalf("меню %+v, %v", got, err)
	}
	for _, invalid := range []string{paths[1], paths[2], nested, filepath.Join(root, ".git", "HEAD"), "a.txt"} {
		for _, action := range []string{"add", "ignore"} {
			if _, err := client.RunWorkspaceFiles(t.Context(), []string{paths[0], invalid}, root, action); err == nil {
				t.Fatalf("принят %q для %s", invalid, action)
			}
		}
	}
	if _, err := client.RunWorkspaceFiles(t.Context(), paths[:1], root, "push"); err == nil {
		t.Fatal("принята посторонняя операция")
	}
	if _, err := os.Lstat(filepath.Join(root, ".gitignore")); !os.IsNotExist(err) || run(t, root, "ls-files") != "" {
		t.Fatal("частично выполнена запись")
	}
}

func TestWorkspaceFilesLiteralNames(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("имена с двоеточием и переводом строки")
	}
	root, _ := repo(t)
	client := gitcli.Local{}
	paths := []string{filepath.Join(root, ":(glob)*"), filepath.Join(root, "file\nname"), filepath.Join(root, "-leading")}
	for _, path := range paths {
		put(t, path, "файл")
	}
	if _, err := client.RunWorkspaceFiles(t.Context(), paths, root, "ignore"); err == nil {
		t.Fatal("разрешён перевод строки в правиле")
	}
	if _, err := os.Lstat(filepath.Join(root, ".gitignore")); !os.IsNotExist(err) {
		t.Fatal("правила записаны частично")
	}
	// Выделение заведомо длиннее командной строки Windows.
	for i := range 300 {
		path := filepath.Join(root, fmt.Sprintf("%04d-%s", i, strings.Repeat("x", 100)))
		put(t, path, "файл")
		paths = append(paths, path)
	}
	for _, action := range []string{"add", "unstageNew"} {
		if n, err := client.RunWorkspaceFiles(t.Context(), paths, root, action); err != nil || n != len(paths) {
			t.Fatalf("%s: обработано %d вместо %d, %v", action, n, len(paths), err)
		}
		if got := run(t, root, "ls-files", "a.txt"); got != "" {
			t.Fatal("затронут сосед", got)
		}
	}
}
