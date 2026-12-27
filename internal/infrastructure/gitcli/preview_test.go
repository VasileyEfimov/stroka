package gitcli_test

import (
	"path/filepath"
	"strings"
	"testing"
)

func TestLocalPatchPreviews(t *testing.T) {
	root, c := repo(t)
	file := filepath.Join(root, "a.txt")
	run(t, root, "add", "a.txt")
	run(t, root, "commit", "-m", "база")
	base := run(t, root, "rev-parse", "HEAD")
	run(t, root, "remote", "add", "origin", filepath.Join(root, "недоступный"))
	run(t, root, "update-ref", "refs/remotes/origin/main", base)
	run(t, root, "switch", "-c", "incoming")
	put(t, filepath.Join(root, "файл java.java"), "public class App {}\n")
	run(t, root, "add", ".")
	run(t, root, "commit", "-m", "входящие")
	run(t, root, "switch", "main")
	put(t, file, "свои изменения\n")
	run(t, root, "commit", "-am", "исходящие")
	put(t, filepath.Join(root, "new.yaml"), "value: 42\n")
	state := run(t, root, "status", "--porcelain")
	q := request(t, c, file, "diff", "")
	q.Paths = []string{"new.yaml"}
	if patch := must(t, c, q); !strings.Contains(patch, "+value: 42") || !strings.Contains(patch, "@@ ") {
		t.Fatal(patch)
	}
	q = request(t, c, file, "mergePreview", "refs/heads/incoming")
	if patch := must(t, c, q); !strings.Contains(patch, "+++ b/файл java.java") || strings.Contains(patch, "свои изменения") {
		t.Fatal(patch)
	}
	q.Hash = base
	reject(t, c, q)
	q = request(t, c, file, "outgoing", "")
	q.Remote = "origin"
	q.Name = "main"
	if list := must(t, c, q); list != q.Head+"  исходящие" {
		t.Fatal(list)
	}
	q.Hash = q.Head
	if patch := must(t, c, q); !strings.Contains(patch, "+свои изменения") || strings.Contains(patch, "public class") {
		t.Fatal(patch)
	}
	for _, hash := range []string{"HEAD", "--stat", base, run(t, root, "rev-parse", "incoming")} {
		q.Hash = hash
		reject(t, c, q)
	}
	if state != run(t, root, "status", "--porcelain") || q.Head != run(t, root, "rev-parse", "HEAD") {
		t.Fatal("просмотр изменил рабочую копию или ветку")
	}
	run(t, root, "update-ref", "refs/remotes/origin/main", q.Head)
	q.Hash = q.Head
	reject(t, c, q)
	run(t, root, "merge", "--no-edit", "incoming")
	q = request(t, c, file, "outgoing", "")
	q.Remote, q.Name, q.Hash = "origin", "main", q.Head
	if patch := must(t, c, q); !strings.Contains(patch, "+public class") || strings.Contains(patch, "свои изменения") {
		t.Fatal(patch)
	}
}
