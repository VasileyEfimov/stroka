package files

import (
	"os"
	"path/filepath"
	"testing"

	"stroka/internal/domain"
)

func TestWorkspaceSearchSkipsClientSettings(t *testing.T) {
	root := t.TempDir()
	for _, rel := range []string{".stroka/.db", ".stroka/.kafka", ".stroka/.k8s", ".stroka/other", "db"} {
		path := filepath.Join(root, rel)
		if err := os.MkdirAll(path, 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(path, "x.yaml"), []byte("sample"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	for _, plain := range []bool{true, false} {
		hits := 0
		_, err := (&Workspace{}).Search(t.Context(), domain.WorkspaceEntry{Root: root, Plain: plain}, "sample", nil, func(m domain.WorkspaceMatch) { hits++ })
		if err != nil || hits != 2 {
			t.Fatal(hits, err)
		}
	}
}
