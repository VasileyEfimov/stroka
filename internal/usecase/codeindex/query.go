package codeindex

import (
	"context"
	"errors"
	"io/fs"
	"path/filepath"
	"strings"
	"time"
	"unicode/utf16"
	"unicode/utf8"

	"stroka/internal/domain"
)

type Overlay struct {
	Path string `json:"path"`
	Text string `json:"text"`
}

type Request struct {
	Kind     string    `json:"kind"`
	Path     string    `json:"path"`
	Text     string    `json:"text"`
	Offset   int       `json:"offset"`
	Query    string    `json:"query"`
	Overlays []Overlay `json:"overlays,omitempty"`
}

type Symbol struct {
	Path      string `json:"path"`
	Name      string `json:"name"`
	Kind      string `json:"kind"`
	Direction string `json:"direction,omitempty"`
	Owner     string `json:"owner"`
	Signature string `json:"signature"`
	Start     int    `json:"start"`
	End       int    `json:"end"`
	Line      int    `json:"line"`
}

type Result struct {
	Items     []Symbol `json:"items"`
	Truncated bool     `json:"truncated"`
}

// Стрелки нужны у всех объявлений текущего файла. У интерактивного
// поиска остаётся меньший предел на одно окно результатов.
func (q Request) ResultLimit() int {
	if q.Kind == "interfaces" {
		return 16_384
	}
	return 200
}

func source(path string) bool {
	switch strings.ToLower(filepath.Ext(path)) {
	case ".java", ".go", ".js", ".cjs", ".mjs", ".jsx", ".ts", ".mts", ".cts", ".tsx",
		".py", ".pyi", ".pyw", ".rs", ".c", ".h", ".cpp", ".cxx", ".cc", ".hpp", ".hxx", ".hh",
		".cs", ".kt", ".kts", ".php", ".rb", ".html", ".htm", ".css", ".sql", ".sh", ".bash", ".lua", ".swift", ".dart":
		return true
	}
	return false
}

// Не даём данным из вкладки или с диска выбрать путь вне пространства.
// Проверка ссылок при открытии цели остаётся на стороне WorkspaceOpenFile.
func validPath(path string) bool {
	if len(path) > 4096 || !fs.ValidPath(path) || !filepath.IsLocal(path) ||
		strings.ContainsAny(path, "\\\x00:") || !source(path) {
		return false
	}
	for part := range strings.SplitSeq(path, "/") {
		if strings.EqualFold(part, ".git") || strings.EqualFold(part, ".stroka") {
			return false
		}
	}
	return true
}

func (q Request) validate() error {
	switch q.Kind {
	case "search", "outline", "definition", "implementation", "parent", "usages":
	case "interfaces":
		if len(q.Overlays) != 0 {
			return errors.New("недопустимый путь изменённой вкладки")
		}
	default:
		return errors.New("неизвестная команда навигации")
	}
	if q.Path == "" && q.Kind == "search" {
		if q.Text != "" {
			return errors.New("не выбран файл для навигации")
		}
	} else if !validPath(q.Path) {
		return errors.New("недопустимый путь исходного файла")
	}
	const limit = 8 << 20
	size := 0
	if len(q.Overlays) > 512 || len(q.Query) > 4096 {
		return errors.New("слишком большой запрос навигации")
	}
	for _, overlay := range q.Overlays {
		if !validPath(overlay.Path) || overlay.Path == q.Path {
			return errors.New("недопустимый путь изменённой вкладки")
		}
		size += len(overlay.Text)
	}
	if len(q.Text) > limit || size > limit {
		return errors.New("Для навигации доступно до 8 МиБ текста текущего файла и до 8 МиБ изменений в остальных вкладках.")
	}
	// В UTF-16 кодовая позиция не превышает число байт UTF-8. Точную
	// границу символа под курсором определяет разборщик текущей вкладки.
	if q.Offset < 0 || q.Offset > len(q.Text) || !utf8.ValidString(q.Text) {
		return errors.New("проверьте текст и позицию курсора")
	}
	return nil
}

// При быстром наборе в форме поиска нужен только последний ответ. До
// завершения первого обхода структура доступна из переданного текста.
func (m *Manager) Navigate(root string, q Request) (Result, error) {
	if err := q.validate(); err != nil {
		return Result{}, err
	}
	m.mu.Lock()
	s := m.current
	if m.closed || s == nil || root != m.root {
		m.mu.Unlock()
		return Result{}, errors.New("анализ кода выключен или пространство изменилось")
	}
	// Обновление стрелок в поле редактора и явный переход пользователя
	// заменяют только предыдущую команду такого же назначения.
	previous := &s.cancelQuery
	if q.Kind == "interfaces" {
		previous = &s.cancelInterfaces
	}
	if *previous != nil {
		(*previous)()
	}
	ctx, cancel := context.WithTimeout(s.ctx, 30*time.Second)
	*previous = cancel
	m.live.Add(1)
	m.mu.Unlock()
	defer m.live.Done()
	defer cancel()

	result, err := m.engine.Query(ctx, root, q)
	if ctx.Err() != nil {
		return Result{}, ctx.Err()
	}
	if err != nil {
		return Result{}, err
	}
	if err := q.validateResult(result); err != nil {
		return Result{}, err
	}
	if ctx.Err() != nil {
		return Result{}, ctx.Err()
	}
	return result, nil
}

func (q Request) validateResult(result Result) error {
	if result.Items == nil || len(result.Items) > q.ResultLimit() {
		return errors.New("неверный список символов индекса")
	}
	if q.Kind == "interfaces" {
		if !q.validInterfaces(result.Items) {
			return errors.New("неверные данные символа в индексе")
		}
		return nil
	}
	for _, item := range result.Items {
		if !validPath(item.Path) || item.Name == "" || item.Start < 0 || item.End <= item.Start ||
			item.Line < 1 || q.Kind == "outline" && item.Path != q.Path {
			return errors.New("неверные данные символа в индексе")
		}
		if q.Kind == "usages" {
			width := 0
			for _, r := range item.Name {
				width += utf16.RuneLen(r)
			}
			if item.Kind != "usage" || item.End > 8<<20 || item.End-item.Start != width {
				return errors.New("неверные координаты использования в индексе")
			}
		}
	}
	return nil
}

// Обе стрелки относятся к одному диапазону. Отсутствие направления
// у интерфейса или метода означает привычный переход к реализациям.
func (s Symbol) validMarker() bool {
	switch s.Direction {
	case "", "up", "down", "both":
	default:
		return false
	}
	switch s.Kind {
	case "interface", "method", "class", "struct", "enum", "record", "type":
		return s.Name != "" && s.Name != "->"
	case "lambda":
		return s.Name == "->" && s.Direction == "up" && strings.EqualFold(filepath.Ext(s.Path), ".java")
	default:
		return false
	}
}

// Rust отдаёт объявления в порядке исходника. Сверяем границы и имена
// за один проход по UTF-8, без копии файла в UTF-16 и таблицы смещений.
func (q Request) validInterfaces(items []Symbol) bool {
	pos, units, line := 0, 0, 1
	advance := func(offset int) bool {
		for units < offset && pos < len(q.Text) {
			r, size := utf8.DecodeRuneInString(q.Text[pos:])
			pos += size
			units += utf16.RuneLen(r)
			if r == '\r' && pos < len(q.Text) && q.Text[pos] == '\n' {
				pos++
			}
			if r == '\n' || r == '\r' {
				line++
			}
		}
		return units == offset
	}
	for _, item := range items {
		if item.Path != q.Path || !item.validMarker() || !advance(item.Start) || line != item.Line {
			return false
		}
		begin := pos
		if !advance(item.End) || q.Text[begin:pos] != item.Name {
			return false
		}
	}
	return true
}

// Наблюдатель может покрывать весь родительский Git-репозиторий. События
// соседних проектов и сама запись кеша не запускают повторный обход.
func affects(root string, event domain.ProjectEvent) bool {
	if event.Full {
		rel, err := filepath.Rel(event.Scope.Path, root)
		if err == nil && filepath.IsLocal(rel) || watchedDirectory(root, event.Scope.Path) {
			return true
		}
	}
	for _, path := range event.Files {
		if source(path) && watchedDirectory(root, filepath.Dir(path)) {
			return true
		}
	}
	// При перемещении целого поддерева ОС может прислать только имя
	// каталога. В этом случае достаточно сверить метаданные.
	for _, dir := range event.Directories {
		if watchedDirectory(root, dir) {
			return true
		}
	}
	return false
}

// Исключения обхода индексатора относятся только к каталогам. Например,
// файл cmake-build-tools.cpp в корне всё ещё исходник проекта.
func watchedDirectory(root, dir string) bool {
	rel, err := filepath.Rel(root, dir)
	if err != nil || !filepath.IsLocal(rel) {
		return false
	}
	for part := range strings.SplitSeq(filepath.ToSlash(rel), "/") {
		if part == "Корзина" {
			return false
		}
		name := strings.ToLower(part)
		switch name {
		case ".git", ".stroka", ".codex", "node_modules", "target", "vendor", "build", "dist", "out", ".gradle", ".idea", ".vscode",
			".venv", "venv", "__pycache__", ".tox", ".nox", ".pytest_cache", ".mypy_cache", ".ruff_cache", ".cache",
			".next", ".nuxt", ".dart_tool", ".build", ".swiftpm", "cmakefiles":
			return false
		}
		if strings.HasPrefix(name, "cmake-build-") {
			return false
		}
	}
	return true
}
