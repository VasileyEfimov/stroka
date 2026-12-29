package domain

const (
	WindowNormal     = "normal"
	WindowMaximised  = "maximised"
	WindowFullscreen = "fullscreen"
	MinWindowWidth   = 640
	MinWindowHeight  = 420
)

// Width и Height всегда относятся к обычному окну. Разрешение экрана
// при разворачивании не должно подменять размер для возврата из него.
type WindowState struct {
	Mode   string `json:"mode"`
	Width  int    `json:"width"`
	Height int    `json:"height"`
}

func DefaultWindowState() WindowState {
	return WindowState{Mode: WindowMaximised, Width: 1100, Height: 760}
}

func (s WindowState) Valid() bool {
	switch s.Mode {
	case WindowNormal, WindowMaximised, WindowFullscreen:
		return s.Width >= MinWindowWidth && s.Height >= MinWindowHeight && s.Width <= 16384 && s.Height <= 16384
	}
	return false
}
