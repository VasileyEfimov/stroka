// Package acp связывает панель с локальными клиентами по JSON-RPC через stdio.
// Codex поддерживает собственный протокол app-server, остальные клиенты — ACP.
package acp

import (
	"bufio"
	"encoding/json"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"sync"
	"sync/atomic"
	"time"

	"stroka/internal/usecase/agents"
)

type Local struct{ Version, Language string }

func executable(name string) string {
	dirs := filepath.SplitList(os.Getenv("PATH"))
	if home, err := os.UserHomeDir(); err == nil {
		dirs = append(dirs, filepath.Join(home, ".local", "bin"), filepath.Join(home, ".opencode", "bin"))
		if name == "opencode" {
			dirs = append(dirs, filepath.Join(home, ".local", "share", "bin"), filepath.Join(home, ".local", "share", "mise", "bin"))
		}
	}
	if appdata := os.Getenv("APPDATA"); appdata != "" {
		dirs = append(dirs, filepath.Join(appdata, "npm"))
	}
	dirs = append(dirs, "/opt/homebrew/bin", "/usr/local/bin")
	for _, dir := range dirs {
		if !filepath.IsAbs(dir) {
			continue
		}
		if path, err := exec.LookPath(filepath.Join(dir, name)); err == nil {
			return path
		}
	}
	return ""
}

func (Local) Available() map[string]bool {
	oc := executable("opencode") != ""
	return map[string]bool{"opencode": oc, "deepseek": oc, "codex": executable("codex") != "", "qwen": executable("qwen") != ""}
}

func (l Local) Open(agent, root, apiKey string) (agents.Client, error) {
	name := agent
	var args, env []string
	switch agent {
	case "codex":
		args = []string{"app-server"}
	case "qwen":
		args = []string{"--acp"}
		env = []string{"NO_BROWSER=true"}
		if apiKey != "" {
			args = append(args, "--auth-type", "openai", "--openai-base-url", "https://dashscope-intl.aliyuncs.com/compatible-mode/v1", "--model", "qwen3-coder-plus")
			env = append(env, "OPENAI_API_KEY="+apiKey)
		}
	case "deepseek", "opencode":
		name = "opencode"
		args = []string{"acp"}
	default:
		return nil, errors.New("Неизвестный агент")
	}
	path := executable(name)
	if path == "" {
		return nil, errors.New("Клиент " + name + " не найден в PATH")
	}
	cmd, err := command(path, args)
	if err != nil {
		return nil, err
	}
	cmd.Dir = root
	cmd.Env = append(cmd.Environ(), env...)
	c, err := start(cmd, agent, root)
	if err != nil {
		return nil, err
	}
	c.withKey = apiKey != ""
	c.version = l.Version
	c.language = l.Language
	c.executable = path
	return c, nil
}

type resumedConfig struct {
	Model, ReasoningEffort, ServiceTier string
	CollaborationMode                   struct{ Mode string }
}
type client struct {
	executable                         string
	canRename, canDelete, legacyDelete bool
	legacyHandoff                      bool

	stream               *clientStream
	taskChats            map[string]agents.Child
	listedParents        map[string]bool
	resumed              map[string]resumedConfig
	writeMu              sync.Mutex
	turnMu               sync.Mutex
	active               *activeTurn
	steerSeq             int
	prepared             string
	options              map[string][]configOption
	codexSettings        map[string]*codexConfig
	usage                map[string]*agents.Usage
	agent, root, session string
	version, language    string
	withKey, initialized bool
	listed, loaded       map[string]bool
	removed              map[string]bool
	seq                  int
	cmd                  *exec.Cmd
	input                *json.Encoder
	output               *bufio.Reader
	historyRequest       atomic.Int64
	closeOnce            sync.Once
	stdin, stdout        *os.File
	done                 chan struct{}
}

func start(cmd *exec.Cmd, agent, root string) (*client, error) {
	r, in, err := os.Pipe()
	if err != nil {
		return nil, err
	}
	defer r.Close()
	out, w, err := os.Pipe()
	if err != nil {
		in.Close()
		return nil, err
	}
	defer w.Close()
	cmd.Stdin, cmd.Stdout = r, w
	// stderr клиента может содержать секреты. Не ретранслируем его в окно или журнал.
	if err = cmd.Start(); err != nil {
		out.Close()
		in.Close()
		return nil, errors.New("Не удалось запустить клиент. Проверьте каталог проекта и установку CLI")
	}
	cmd.Env = nil
	c := &client{cmd: cmd, agent: agent, root: root, done: make(chan struct{}), stdin: in, stdout: out, input: json.NewEncoder(in), output: bufio.NewReaderSize(out, 64<<10)}
	go func() { _ = cmd.Wait(); close(c.done); out.SetReadDeadline(time.Now().Add(time.Second)) }()
	return c, nil
}

func (c *client) PID() int {
	select {
	case <-c.done:
		return 0
	default:
		return c.cmd.Process.Pid
	}
}

func (c *client) Close() {
	c.closeOnce.Do(func() {
		c.stdin.Close()
		c.stdout.Close()
		select {
		case <-c.done:
		default:
			kill(c.cmd)
		}
		<-c.done
	})
}
