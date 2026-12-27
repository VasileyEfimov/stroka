package domain

import "testing"

func TestDiagramOptionBounds(t *testing.T) {
	defaults := (DiagramOptions{}).Normalized()
	if defaults.ParticipantWidth != 180 || defaults.Scale != 100 || defaults.Direction != "auto" {
		t.Fatal(defaults)
	}
	value := (DiagramOptions{HorizontalSpacing: -10, VerticalSpacing: 99999, Scale: 99999, ParticipantWidth: 1, Direction: "invalid", Numbering: "invalid"}).Normalized()
	if value.HorizontalSpacing != 50 || value.VerticalSpacing != 180 || value.Scale != 200 || value.ParticipantWidth != 100 || value.Direction != "auto" || value.Numbering != "source" {
		t.Fatal(value)
	}
}
