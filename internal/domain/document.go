package domain

// Document содержит текст либо локальное изображение; модель не зависит от GUI и диска.
type Document struct {
	Path     string `json:"path"`
	Text     string `json:"text"`
	Format   string `json:"format,omitempty"`
	ImageURL string `json:"imageURL,omitempty"`
}
