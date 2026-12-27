package profiles

import (
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"stroka/internal/domain/connection"
	"stroka/internal/usecase/connections"
)

func TestListReturnsReadableProfilesAndSkippedFiles(t *testing.T) {
	root := t.TempDir()
	s := Store{}
	for id, name := range map[string]string{"a": "Яндекс", "c": "Альфа"} {
		p := connection.Profile{ID: strings.Repeat(id, 32), Name: name, Engine: "kafka", Host: "localhost", Port: 9092}
		if err := s.Put(root, "kafka", p); err != nil {
			t.Fatal(err)
		}
	}
	filenames := []string{strings.Repeat("b", 32) + ".yml", strings.Repeat("d", 32) + ".yml"}
	for i, data := range []string{"password: [секрет", "id: ошибочный"} {
		if err := os.WriteFile(filepath.Join(root, ".stroka", ".kafka", filenames[i]), []byte(data), 0600); err != nil {
			t.Fatal(err)
		}
	}
	items, err := s.List(root, "kafka")
	var skipped connections.SkippedProfiles
	if !errors.As(err, &skipped) || !slices.Equal(skipped, filenames) || strings.Contains(err.Error(), "секрет") {
		t.Fatal("в предупреждении нужны только имена повреждённых файлов")
	}
	if len(items) != 2 || items[0].Name != "Альфа" || items[1].Name != "Яндекс" {
		t.Fatal("потеряны исправные профили или не сохранена сортировка")
	}
}

func TestPrivateAndAtomic(t *testing.T) {
	for _, kind := range []string{"db", "k8s", "kafka"} {
		t.Run(kind, func(t *testing.T) {
			root := t.TempDir()
			s := Store{}
			p := connection.Profile{ID: strings.Repeat("a", 32), Name: "сервер", Engine: kind, Host: "localhost", Port: 443, TLS: true, User: "user", Password: "abcde"}
			if kind == "db" {
				p.Engine = "postgres"
				p.Driver = "go"
			}
			items, err := s.List(root, kind)
			if err != nil || len(items) > 0 {
				t.Fatal(items, err)
			}
			if _, err := os.Stat(filepath.Join(root, ".stroka")); !os.IsNotExist(err) {
				t.Fatal("чтение создало папку")
			}
			for _, save := range []bool{false, true, false} {
				p.SavePassword = save
				if err := s.Put(root, kind, p); err != nil {
					t.Fatal(err)
				}
				file := filepath.Join(root, ".stroka", "."+kind, p.ID+".yml")
				data, err := os.ReadFile(file)
				if err != nil || strings.Contains(string(data), p.Password) != save {
					t.Fatal(file, err)
				}
				fi, _ := os.Stat(file)
				if os.PathSeparator == '/' && fi.Mode().Perm() != 0600 {
					t.Fatal(fi.Mode())
				}
				got, err := s.Get(root, kind, p.ID)
				if err != nil || got.Name != p.Name || (got.Password != "") != save {
					t.Fatal(err)
				}
				if _, err := os.Stat(filepath.Join(root, "."+kind)); !os.IsNotExist(err) {
					t.Fatal("каталог в корне")
				}
			}
			if err := s.Delete(root, kind, p.ID); err != nil {
				t.Fatal(err)
			}
			if items, _ := s.List(root, kind); len(items) > 0 {
				t.Fatal(items)
			}
		})
	}
}

func TestRejectLinksAndUnsafeYAML(t *testing.T) {
	s := Store{}
	for _, input := range []string{"\n", "host: a\nhost: b", "password: [abcde", "name: ok\n---\nname: 2", "exec: x", strings.Repeat("a", maxConfig+1)} {
		if _, err := s.Decode(input); err == nil || strings.Contains(err.Error(), "abcde") {
			t.Fatal(err)
		}
	}
	p := connection.Profile{Host: "localhost", Engine: "postgres", Driver: "go", Port: 5432, Name: "test", ID: strings.Repeat("9", 32)}
	for _, part := range []string{".stroka", ".stroka/.db", ".stroka/.db/" + p.ID + ".yml"} {
		root := t.TempDir()
		outside := t.TempDir()
		dst := filepath.Join(root, part)
		if err := os.MkdirAll(filepath.Dir(dst), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.Symlink(outside, dst); err != nil {
			t.Skip(err)
		}
		if err := s.Put(root, "db", p); err == nil {
			t.Fatal(part)
		}
		if _, err := s.List(root, "db"); err == nil {
			t.Fatal(part)
		}
		if entries, _ := os.ReadDir(outside); len(entries) != 0 {
			t.Fatal(entries)
		}
	}
}
func TestExportFile(t *testing.T) {
	name := filepath.Join(t.TempDir(), "profile.yaml")
	if err := WriteExport(name, "name: test"); err != nil {
		t.Fatal(err)
	}
	if data, err := ReadExport(name); err != nil || data != "name: test" {
		t.Fatal(data, err)
	}
}
