package design

import (
	"bytes"
	"flag"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

var update = flag.Bool("update", false, "rewrite the generated design files from tokens.json")

// Every platform's design values come from tokens.json: this fails when a
// generated file was edited by hand or tokens.json changed without -update.
func TestPlatformsMatchTokens(t *testing.T) {
	tok, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	root := ".."
	files := []struct {
		path string
		gen  func([]byte) ([]byte, error)
	}{
		{"native/nsh.json", tok.WithAppTheme},
		{"native/src/design.gen.ts", func([]byte) ([]byte, error) { return []byte(tok.AppTS()), nil }},
		{"ui/app.css", tok.WithCSSBlock},
	}
	for _, f := range files {
		p := filepath.Join(root, f.path)
		cur, err := os.ReadFile(p)
		if err != nil && !(*update && os.IsNotExist(err)) {
			t.Fatal(err)
		}
		want, err := f.gen(cur)
		if err != nil {
			t.Fatalf("%s: %v", f.path, err)
		}
		if bytes.Equal(cur, want) {
			continue
		}
		if *update {
			if err := os.WriteFile(p, want, 0o644); err != nil {
				t.Fatal(err)
			}
			t.Logf("wrote %s", f.path)
			continue
		}
		t.Errorf("%s differs from design/tokens.json: run `go test ./design -update` (and edit tokens.json, not the generated file)", f.path)
	}
}

// No colour is written outside the design system: the console's CSS uses
// variables, and the app's code uses theme tokens.
func TestNoStrayColours(t *testing.T) {
	hex := regexp.MustCompile(`#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?\b|#[0-9a-fA-F]{3}\b`)
	css, err := os.ReadFile("../ui/app.css")
	if err != nil {
		t.Fatal(err)
	}
	s := string(css)
	i, j := strings.Index(s, CSSBegin), strings.Index(s, CSSEnd)
	outside := s[:i] + s[j:]
	if m := hex.FindAllString(outside, -1); len(m) > 0 {
		t.Errorf("ui/app.css has colours outside the design block: %v (add a token to design/tokens.json)", m)
	}
	err = filepathWalk("../native/src", func(path string, src string) {
		if strings.HasSuffix(path, ".gen.ts") {
			return
		}
		if m := hex.FindAllString(src, -1); len(m) > 0 {
			t.Errorf("%s has colours of its own: %v (use a theme token from design/tokens.json)", path, m)
		}
	})
	if err != nil {
		t.Fatal(err)
	}
}

func filepathWalk(dir string, fn func(path, src string)) error {
	return filepath.WalkDir(dir, func(p string, d os.DirEntry, err error) error {
		if err != nil || d.IsDir() || !(strings.HasSuffix(p, ".ts") || strings.HasSuffix(p, ".tsx")) {
			return err
		}
		b, err := os.ReadFile(p)
		if err == nil {
			fn(p, string(b))
		}
		return err
	})
}
