package speech

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

const platform = runtime.GOOS + "-" + runtime.GOARCH

var (
	errData    = errors.New("Не удалось проверить файлы распознавания речи. Проверьте каталог voice в настройках Stroka.")
	errStorage = errors.New("Не удалось сохранить файлы распознавания. Проверьте свободное место и права на каталог настроек Stroka.")
	errNetwork = errors.New("Не удалось загрузить Vosk. Для первой расшифровки нужен доступ к files.pythonhosted.org и alphacephei.com.")
)

var downloader = &http.Client{
	Timeout: 5 * time.Minute,
	CheckRedirect: func(req *http.Request, via []*http.Request) error {
		if len(via) > 4 || req.URL.Scheme != "https" || req.URL.Host != via[0].URL.Host {
			return errNetwork
		}
		return nil
	},
}

func install(ctx context.Context, dir string, client *http.Client, packs []bundle, progress func(string)) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	if info, err := os.Lstat(dir); err == nil {
		if !info.IsDir() {
			return errData
		}
		return nil // Содержимое проверит отдельный процесс перед распознаванием.
	} else if !os.IsNotExist(err) {
		return errStorage
	}
	if err := os.MkdirAll(filepath.Dir(dir), 0700); err != nil {
		return errStorage
	}
	// Не публикуем отдельные файлы. Другой экземпляр Stroka может одновременно
	// готовить ту же версию, но не увидит незавершённую распаковку.
	tmp, err := os.MkdirTemp(filepath.Dir(dir), ".voice-*")
	if err != nil {
		return errStorage
	}
	defer os.RemoveAll(tmp)
	for i, pack := range packs {
		name := "движок Vosk"
		if i > 0 {
			name = "русскую модель"
		}
		progress("Загружаю " + name + "…")
		if err := pack.download(ctx, client, tmp, func(mb int) {
			progress(fmt.Sprintf("Загружаю %s · %d МиБ", name, mb))
		}); err != nil {
			return err
		}
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	if err := os.Rename(tmp, dir); err != nil {
		if info, err := os.Lstat(dir); err != nil || !info.IsDir() {
			return errStorage
		}
	}
	return nil
}

func (pack bundle) download(ctx context.Context, client *http.Client, dir string, notify func(int)) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, pack.url, nil)
	if err != nil {
		return errNetwork
	}
	response, err := client.Do(req)
	if err != nil {
		return errNetwork
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return errNetwork
	}
	const limit = 50 << 20
	var buf bytes.Buffer
	last := 0
	reader := io.LimitReader(response.Body, limit+1)
	for {
		n, err := io.CopyN(&buf, reader, 1<<20)
		if n > 0 && buf.Len()>>20 > last {
			last = buf.Len() >> 20
			notify(last)
		}
		if err == io.EOF {
			break
		}
		if err != nil {
			return errNetwork
		}
	}
	if buf.Len() > limit {
		return errData
	}
	hash := sha256.Sum256(buf.Bytes())
	if hex.EncodeToString(hash[:]) != pack.digest {
		return errData
	}
	archive, err := zip.NewReader(bytes.NewReader(buf.Bytes()), int64(buf.Len()))
	if err != nil {
		return errData
	}
	// Имена назначения берутся только из манифеста сборки.
	for name, digest := range pack.files {
		if err := ctx.Err(); err != nil {
			return err
		}
		src, err := archive.Open(pack.prefix + name)
		if err != nil {
			return errData
		}
		err = unpack(src, filepath.Join(dir, filepath.FromSlash(name)), digest)
		src.Close()
		if err != nil {
			return err
		}
	}
	return nil
}

func unpack(src io.Reader, path, digest string) error {
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return errStorage
	}
	file, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return errStorage
	}
	hash := sha256.New()
	_, err = io.Copy(io.MultiWriter(file, hash), io.LimitReader(src, 64<<20))
	if closeErr := file.Close(); err != nil || closeErr != nil {
		return errStorage
	}
	if hex.EncodeToString(hash.Sum(nil)) != digest {
		return errData
	}
	return nil
}

// Vosk сам выбирает дополнительные файлы по их наличию. Запрещаем чужие
// файлы и ссылки, чтобы движок не прочитал неподтверждённую конфигурацию.
func verify(dir string, packs []bundle) bool {
	files := map[string]string{}
	for _, p := range packs {
		for name, hash := range p.files {
			files[name] = hash
		}
	}
	err := filepath.WalkDir(dir, func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if entry.IsDir() {
			return nil
		}
		rel, err := filepath.Rel(dir, path)
		if err != nil || !entry.Type().IsRegular() {
			return errData
		}
		key := filepath.ToSlash(rel)
		digest, ok := files[key]
		if !ok {
			return errData
		}
		file, err := os.Open(path)
		if err != nil {
			return errData
		}
		hash := sha256.New()
		_, err = io.Copy(hash, io.LimitReader(file, 64<<20))
		file.Close()
		if err != nil || !strings.EqualFold(hex.EncodeToString(hash.Sum(nil)), digest) {
			return errData
		}
		delete(files, key)
		return nil
	})
	return err == nil && len(files) == 0
}
