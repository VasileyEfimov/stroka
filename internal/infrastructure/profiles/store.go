// Пакет profiles хранит каждое подключение в отдельном файле пространства.
package profiles

import (
	"crypto/rand"
	"errors"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"gopkg.in/yaml.v3"
	"stroka/internal/domain/connection"
	"stroka/internal/usecase/connections"
)

type Store struct{}

const maxConfig = 128 << 10

var invalid = errors.New("ожидается один YAML-файл подключения размером до 128 КиБ")

func (Store) Decode(text string) (connection.Profile, error) {
	var p connection.Profile
	if len(text) > maxConfig {
		return p, invalid
	}
	decoder := yaml.NewDecoder(strings.NewReader(text))
	decoder.KnownFields(true)
	// Текст ошибки YAML может содержать значения полей с секретами.
	if decoder.Decode(&p) != nil || decoder.Decode(new(any)) != io.EOF {
		return connection.Profile{}, invalid
	}
	return p, nil
}
func (Store) Encode(p connection.Profile) (string, error) {
	b, err := yaml.Marshal(p)
	if err != nil || len(b) > maxConfig {
		return "", invalid
	}
	return string(b), nil
}

func directory(root, kind string, create bool) (*os.Root, error) {
	if !filepath.IsAbs(root) || !connection.ValidKind(kind) {
		return nil, errors.New("выберите пространство и клиент")
	}
	parent, err := os.OpenRoot(root)
	if err != nil {
		return nil, err
	}
	defer parent.Close()
	base, err := subdir(parent, ".stroka", create)
	if err != nil {
		return nil, err
	}
	defer base.Close()
	return subdir(base, "."+kind, create)
}

func subdir(parent *os.Root, dir string, create bool) (*os.Root, error) {
	if create {
		if err := parent.Mkdir(dir, 0700); err != nil && !errors.Is(err, fs.ErrExist) {
			return nil, err
		}
	}
	info, err := parent.Lstat(dir)
	if err != nil {
		return nil, err
	}
	if !info.IsDir() {
		return nil, errors.New("ожидается каталог настроек без символических ссылок")
	}
	return parent.OpenRoot(dir)
}

func read(dir *os.Root, name string) (string, error) {
	info, err := dir.Lstat(name)
	if err != nil {
		return "", err
	}
	if !info.Mode().IsRegular() || info.Size() > maxConfig {
		return "", invalid
	}
	f, err := dir.Open(name)
	if err != nil {
		return "", err
	}
	defer f.Close()
	b, err := io.ReadAll(io.LimitReader(f, maxConfig+1))
	if err != nil || len(b) > maxConfig {
		return "", invalid
	}
	return string(b), nil
}
func (s Store) load(dir *os.Root, kind, id string) (connection.Profile, error) {
	var p connection.Profile
	if !connection.ValidID(id) {
		return p, invalid
	}
	text, err := read(dir, id+".yml")
	if err != nil {
		return p, err
	}
	p, err = s.Decode(text)
	if err != nil || p.ID != id {
		return connection.Profile{}, invalid
	}
	if err = p.Validate(kind); err != nil {
		return connection.Profile{}, err
	}
	if !p.SavePassword {
		p.Password = ""
	}
	return p, nil
}
func (s Store) Get(root, kind, id string) (connection.Profile, error) {
	dir, err := directory(root, kind, false)
	if err != nil {
		return connection.Profile{}, err
	}
	defer dir.Close()
	return s.load(dir, kind, id)
}
func (s Store) List(root, kind string) ([]connection.Profile, error) {
	out := []connection.Profile{}
	dir, err := directory(root, kind, false)
	if errors.Is(err, fs.ErrNotExist) {
		return out, nil
	}
	if err != nil {
		return nil, err
	}
	defer dir.Close()
	entries, err := fs.ReadDir(dir.FS(), ".")
	if err != nil {
		return nil, err
	}
	var skipped connections.SkippedProfiles
	for _, entry := range entries {
		id, ok := strings.CutSuffix(entry.Name(), ".yml")
		if !ok || !connection.ValidID(id) {
			continue
		}
		p, err := s.load(dir, kind, id)
		if err != nil {
			skipped = append(skipped, entry.Name())
			continue
		}
		out = append(out, p)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	if len(skipped) > 0 {
		return out, skipped
	}
	return out, nil
}
func (s Store) Put(root, kind string, p connection.Profile) error {
	if err := p.Validate(kind); err != nil {
		return err
	}
	if !p.SavePassword {
		p.Password = ""
	}
	text, err := s.Encode(p)
	if err != nil {
		return err
	}
	dir, err := directory(root, kind, true)
	if err != nil {
		return err
	}
	defer dir.Close()
	return write(dir, p.ID+".yml", text)
}
func (Store) Delete(root, kind, id string) error {
	if !connection.ValidID(id) {
		return invalid
	}
	dir, err := directory(root, kind, false)
	if err != nil {
		return err
	}
	defer dir.Close()
	return dir.Remove(id + ".yml")
}

func write(dir *os.Root, name, text string) error {
	if info, err := dir.Lstat(name); err == nil && !info.Mode().IsRegular() {
		return invalid
	} else if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	tmp := ".stroka-" + rand.Text()
	f, err := dir.OpenFile(tmp, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	defer dir.Remove(tmp)
	if _, err = io.WriteString(f, text); err == nil {
		err = f.Sync()
	}
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	return dir.Rename(tmp, name)
}

func ReadExport(path string) (string, error) {
	dir, err := os.OpenRoot(filepath.Dir(path))
	if err != nil {
		return "", err
	}
	defer dir.Close()
	return read(dir, filepath.Base(path))
}
func WriteExport(path, text string) error {
	dir, err := os.OpenRoot(filepath.Dir(path))
	if err != nil {
		return err
	}
	defer dir.Close()
	return write(dir, filepath.Base(path), text)
}
