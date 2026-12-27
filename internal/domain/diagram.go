package domain

// DiagramOptions описывает параметры одного запроса. Нулевые значения сохраняют
// исходный вид; экземпляр передается по значению и не меняет другие окна/запросы.
type DiagramOptions struct {
	HorizontalSpacing     int    `json:"horizontalSpacing"`
	VerticalSpacing       int    `json:"verticalSpacing"`
	ParticipantWidth      int    `json:"participantWidth"`
	Direction             string `json:"direction"`
	Numbering             string `json:"numbering"`
	Palette               string `json:"palette"`
	Scale                 int    `json:"scale"`
	HideTitle             bool   `json:"hideTitle"`
	HideNotes             bool   `json:"hideNotes"`
	HideLifelines         bool   `json:"hideLifelines"`
	HideActivations       bool   `json:"hideActivations"`
	ReverseParticipants   bool   `json:"reverseParticipants"`
	FooterParticipants    bool   `json:"footerParticipants"`
	HideDetails           bool   `json:"hideDetails"`
	TransparentBackground bool   `json:"transparentBackground"`
}

func (o DiagramOptions) Normalized() DiagramOptions {
	o.HorizontalSpacing = bounded(o.HorizontalSpacing, 100, 50, 180)
	o.VerticalSpacing = bounded(o.VerticalSpacing, 100, 50, 180)
	o.ParticipantWidth = bounded(o.ParticipantWidth, 180, 100, 320)
	o.Scale = bounded(o.Scale, 100, 50, 200)
	switch o.Direction {
	case "right", "down":
	default:
		o.Direction = "auto"
	}
	switch o.Numbering {
	case "on", "off":
	default:
		o.Numbering = "source"
	}
	switch o.Palette {
	case "dark", "mono":
	default:
		o.Palette = "source"
	}
	return o
}
func bounded(value, fallback, low, high int) int {
	if value == 0 {
		return fallback
	}
	return max(low, min(high, value))
}
func (o DiagramOptions) H(value int) int { return max(1, value*o.HorizontalSpacing/100) }
func (o DiagramOptions) V(value int) int { return max(1, value*o.VerticalSpacing/100) }
