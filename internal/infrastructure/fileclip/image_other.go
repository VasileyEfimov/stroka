//go:build !linux || !desktop || !cgo

package fileclip

// На остальных платформах изображение приходит с событием paste WebView.
func Image() []byte { return nil }
