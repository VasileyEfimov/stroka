package files_test

import (
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"stroka/internal/domain"
	"stroka/internal/infrastructure/files"
	"stroka/internal/usecase"
)

func profile(t *testing.T) (files.SheetProfile, string) {
	t.Helper()
	dir := t.TempDir()
	return files.SheetProfile{Directory: dir}, filepath.Join(dir, "commands.yaml")
}

func sheetText(t *testing.T, path string) string {
	t.Helper()
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return string(data)
}

func putSheet(t *testing.T, path, body string) {
	t.Helper()
	if err := os.WriteFile(path, []byte(body), 0600); err != nil {
		t.Fatal(err)
	}
}

func TestSheetProfileKeepsEmptyAndDetectsStaleEdits(t *testing.T) {
	store, path := profile(t)
	a, b := usecase.NewCommandSheets(store), usecase.NewCommandSheets(store)
	putSheet(t, path, "version: 1\nsections: {Redis: [], SSH: [{command: test, description: Локальная}]}\n")
	data, err := a.List()
	if err != nil || len(data["K8s"]) == 0 || len(data["SSH"]) != 1 || data["Redis"] == nil || len(data["Redis"]) != 0 {
		t.Fatal(err, data)
	}
	for _, section := range []string{"Bash", "PostgreSQL", "ScyllaDB", "ClickHouse"} {
		if len(data[section]) == 0 {
			t.Fatal("нет команд", section)
		}
	}
	body := "# Профиль\n" + sheetText(t, path)
	putSheet(t, path, body)
	if _, err = b.List(); err != nil || sheetText(t, path) != body {
		t.Fatal("перезапись при чтении", err)
	}
	before := data["SSH"][0]
	after := domain.SheetEntry{Command: before.Command, Description: "Правка"}
	if _, err = a.Edit("SSH", "edit", before, after); err != nil {
		t.Fatal(err)
	}
	if _, err = b.Edit("SSH", "delete", before, domain.SheetEntry{}); err == nil {
		t.Fatal("потеря чужой правки")
	}
	if _, err = b.Edit("SSH", "add", domain.SheetEntry{}, before); err == nil {
		t.Fatal("повторная команда")
	}
	if _, err = b.Edit("SSH", "delete", after, domain.SheetEntry{}); err != nil {
		t.Fatal(err)
	}
	data, err = usecase.NewCommandSheets(store).List()
	if err != nil || data["SSH"] == nil || len(data["SSH"]) != 0 {
		t.Fatal("возвращены удалённые команды", err)
	}
}

func TestConcurrentSheetEdits(t *testing.T) {
	store, _ := profile(t)
	done := make(chan error, 8)
	for i := 0; i < cap(done); i++ {
		go func(i int) {
			_, err := usecase.NewCommandSheets(store).Edit("Redis", "add", domain.SheetEntry{}, domain.SheetEntry{Command: fmt.Sprintf("test %d", i), Description: "Проверка"})
			done <- err
		}(i)
	}
	for i := 0; i < cap(done); i++ {
		if err := <-done; err != nil {
			t.Fatal(err)
		}
	}
	data, err := usecase.NewCommandSheets(store).List()
	if err != nil {
		t.Fatal(err)
	}
	n := 0
	for _, item := range data["Redis"] {
		if strings.HasPrefix(item.Command, "test ") {
			n++
		}
	}
	if n != cap(done) {
		t.Fatal(n)
	}
}

func TestSheetPreviewAndImport(t *testing.T) {
	store, path := profile(t)
	service := usecase.NewCommandSheets(store)
	data, err := service.List()
	if err != nil {
		t.Fatal(err)
	}
	original := sheetText(t, path)
	input := filepath.Join(t.TempDir(), "import.yaml")
	putSheet(t, input, `version: 1
sections:
  K8s:
    - {command: "kubectl logs --tail=100 POD_NAME", description: Замена}
    - {command: "echo   'пример #1'", description: Первое}
    - {command: "echo   'пример #1'", description: Дубль}
  SSH:
    - {command: "echo   'пример #1'", description: Другое}
  Redis: []
`)
	one, err := service.Preview(input, "SSH")
	if err != nil || len(one) != 1 || len(one["SSH"]) != 1 {
		t.Fatal(err, one)
	}
	delta, err := service.Preview(input, "")
	if err != nil || len(delta) != 3 || len(delta["K8s"]) != 1 || delta["K8s"][0].Description != "Первое" || delta["Redis"] == nil || len(delta["Redis"]) != 0 || sheetText(t, path) != original {
		t.Fatal(err, delta)
	}
	// Между просмотром и подтверждением меняются и файл обмена, и профиль.
	putSheet(t, input, "")
	local := domain.SheetEntry{Command: delta["SSH"][0].Command, Description: "Сохранить"}
	if _, err = service.Edit("SSH", "add", domain.SheetEntry{}, local); err != nil {
		t.Fatal(err)
	}
	actual, err := service.Import(delta)
	data["SSH"] = append(data["SSH"], local)
	data["K8s"] = append(data["K8s"], delta["K8s"][0])
	if err != nil || !reflect.DeepEqual(actual, data) {
		t.Fatal(err, actual)
	}
	for _, section := range []string{"", "K8s"} {
		if err := service.Export(input, section); err != nil {
			t.Fatal(err)
		}
		result, err := store.ReadYAML(input)
		if section != "" {
			data = domain.Sheets{section: data[section]}
		}
		if err != nil || !reflect.DeepEqual(result, data) {
			t.Fatal(err, result)
		}
	}
}

func TestSheetInvalidImportIsAtomic(t *testing.T) {
	store, path := profile(t)
	service := usecase.NewCommandSheets(store)
	if _, err := service.List(); err != nil {
		t.Fatal(err)
	}
	original := sheetText(t, path)
	input := filepath.Join(t.TempDir(), "bad.yaml")
	for _, body := range []string{"", "version: 2\nsections: {SSH: []}", "version: 1\nsections: {SSH: [], SSH: []}", "version: 1\nsections: {bad: []}", "version: 1\nsections: {SSH: []}\n---\n{}", "version: 1\nsections: {SSH: []}\nextra: 1", strings.Repeat("x", 2<<20+1)} {
		putSheet(t, input, body)
		if _, err := service.Preview(input, ""); err == nil {
			t.Fatalf("ошибка не выявлена, размер %d", len(body))
		}
	}
	for _, item := range []string{`command: "a\nb"`, `command: "a\rb"`, `command: "a\x1b"`, `command: "a\tb"`, `command: "a\u2028b"`, `command: "a\x85"`, `command: " "`, "command: null", "command: 1", "command: true", "command: [a]", "command: a, command: b", "command: a, extra: 2", "command: a, description: b"} {
		putSheet(t, input, "version: 1\nsections:\n  K8s: []\n  SSH:\n    - {command: x, description: y}\n    - {"+item+", description: z}\n")
		if _, err := service.Preview(input, "K8s"); err == nil || !strings.Contains(err.Error(), "SSH, запись 2") {
			t.Fatal(item, err)
		}
	}
	for _, command := range []string{"x\r", "x\n", "x\x00", "x\x7f", "x\u2029", strings.Repeat("я", 4097)} {
		bad := domain.SheetEntry{Command: command, Description: "тест"}
		if _, err := service.Edit("K8s", "add", domain.SheetEntry{}, bad); err == nil {
			t.Fatal("ошибка ввода пропущена")
		}
		if _, err := service.Import(domain.Sheets{"SSH": {{Command: "echo ok", Description: "Проверка"}, bad}}); err == nil {
			t.Fatal("ошибка подтверждения пропущена")
		}
	}
	if sheetText(t, path) != original {
		t.Fatal("профиль изменён")
	}
	putSheet(t, path, "ошибка")
	if _, err := service.List(); err == nil || sheetText(t, path) != "ошибка" {
		t.Fatal("повреждённый профиль затёрт")
	}
}
