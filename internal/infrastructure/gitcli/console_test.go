package gitcli

import (
	"strings"
	"testing"
)

func TestConsolePrivacy(t *testing.T) {
	for _, s := range []string{
		consoleCommand([]string{"commit", "--message=private"}),
		consoleCommand([]string{"commit", "-m", "private"}),
		consoleCommand([]string{"clone", "--progress", "--", "user@private:source", "dir"}),
		consoleText("fatal: https://name:private@host/repo\nAuthorization: Bearer private"),
		consoleText("token=private"),
	} {
		if strings.Contains(s, "private") {
			t.Fatal(s)
		}
	}
	if len(consoleText(strings.Repeat("x", 1000000))) > 8200 {
		t.Fatal("нет ограничения размера")
	}
}

func TestConsoleProgressTail(t *testing.T) {
	diag := &output{limit: 64, tail: true}
	diag.Write([]byte(strings.Repeat("objects\r", 30)))
	diag.Write([]byte("fatal: failed to push\n"))
	if !diag.overflow || diag.buf.Len() > 64 || !strings.HasSuffix(diag.buf.String(), "fatal: failed to push\n") {
		t.Fatal(diag.buf.String())
	}
}
