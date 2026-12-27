package acp

import (
	"bufio"
	"errors"
	"io"
	"strings"
	"testing"
	"testing/iotest"
	"time"
)

func TestOnlyExpectedCodexHistoryMayExceedEventLimit(t *testing.T) {
	for _, tt := range []struct{ agent, method, prefix string }{
		{"opencode", "session/load", `{"id":1,"result":"`},
		{"codex", "turn/start", `{"id":1,"result":"`},
		{"codex", "thread/read", `{"id":2,"result":"`},
		{"codex", "thread/resume", `{"method":"unexpected","id":1,"params":"`},
	} {
		c, _ := fixture(tt.agent, tt.prefix+strings.Repeat("x", maxEventBytes)+`"}`)
		x := exchange{client: c}
		if err := x.call(tt.method, nil, nil); err != errLargeEvent || c.historyRequest.Load() != 0 {
			t.Fatal(tt.agent, tt.method, err)
		}
	}
}

func TestReceiveErrors(t *testing.T) {
	for _, tt := range []struct {
		from io.Reader
		want error
	}{
		{strings.NewReader(""), errClientClosed},
		{strings.NewReader("{\n"), errProtocol},
		{iotest.ErrReader(errors.New("личные данные")), errClientRead},
		{io.MultiReader(strings.NewReader(strings.Repeat("x", 128<<10)), iotest.ErrReader(io.ErrClosedPipe)), errClientRead},
	} {
		c := client{output: bufio.NewReader(tt.from)}
		if _, err := c.receive(); err != tt.want {
			t.Fatal(err, tt.want)
		}
	}
}

// Даже если клиент не поставил перевод строки, чтение не должно
// накапливать данные бесконечно или ждать завершения процесса.
func TestOversizedHistoryOrClosedPipe(t *testing.T) {
	for _, overflow := range []bool{false, true} {
		in, out := io.Pipe()
		c := client{output: bufio.NewReaderSize(in, 64<<10)}
		c.historyRequest.Store(1)
		done := make(chan error, 1)
		go func() {
			_, err := c.receive()
			in.Close()
			done <- err
		}()
		block := make([]byte, 64<<10)
		count, want := 2, errClientRead
		if overflow {
			count, want = maxCodexHistoryBytes/len(block)+1, errLargeHistory
		}
		for i := 0; i < count; i++ {
			if _, err := out.Write(block); err != nil {
				t.Fatal(i, err)
			}
		}
		out.CloseWithError(io.ErrClosedPipe)
		select {
		case err := <-done:
			if err != want || c.output.Size() != len(block) {
				t.Fatal(err, want, c.output.Size())
			}
		case <-time.After(5 * time.Second):
			t.Fatal("Чтение ответа не завершилось")
		}
	}
}
