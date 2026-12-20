// Package deploy holds the ways to run the agent (installer, compose files,
// systemd, reverse proxies). These tests keep them in step with the agent's
// layout: one folder, /app in a container, holding config.json, data/ and
// dynamic/; and one image recipe, the repository's Dockerfile.
package deploy

import (
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	"github.com/skpjr001/fluid-agent/internal/config"
)

func read(t *testing.T, path string) string {
	t.Helper()
	b, err := os.ReadFile(filepath.Join("..", path))
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

// The installer builds the repository's Dockerfile; it must not carry an
// image recipe of its own (that one drifted once already).
func TestOneImageRecipe(t *testing.T) {
	inst := read(t, "deploy/install.sh")
	if m := regexp.MustCompile(`(?m)^\s*(FROM|ENTRYPOINT|HEALTHCHECK)\s`).FindAllString(inst, -1); len(m) > 0 {
		t.Errorf("deploy/install.sh writes its own Dockerfile (%v): build the repository's Dockerfile instead", m)
	}
	for _, want := range []string{"raw.githubusercontent.com/$REPO/$recipe/$f", "Dockerfile deploy/docker/entrypoint.sh", "BINARY: prebuilt"} {
		if !strings.Contains(inst, want) {
			t.Errorf("deploy/install.sh: missing %q (the release image must use the repository's Dockerfile and entrypoint)", want)
		}
	}
	df := read(t, "Dockerfile")
	for _, want := range []string{"ARG BINARY=build", "FROM scratch AS prebuilt", "FROM ${BINARY} AS binary", `VOLUME ["/app"]`,
		`ENTRYPOINT ["fluid-agent-entrypoint", "fluid-agent", "-config", "/app/config.json"]`} {
		if !strings.Contains(df, want) {
			t.Errorf("Dockerfile: missing %q", want)
		}
	}
}

// Containers mount one folder at /app. Separate writable mounts of
// /app/data or /app/dynamic are the old layout (the end-to-end tests mount
// fixtures read-only on purpose, and say so).
func TestOneFolderMounts(t *testing.T) {
	files := []string{"compose.yml", "deploy/traefik/compose.yml", "deploy/install.sh", "deploy/e2e/compose.yml", "README.md", "deploy/README.md"}
	// a mount: a compose list entry (`- src:dst`) or a -v flag; not `docker cp container:/app/...`
	old := regexp.MustCompile(`(?:^\s*-\s*"?|-v\s+"?)[^\s:]+:/app/(data|dynamic)\b(:ro)?|fluid-agent-data\b|fluid-agent-dynamic\b|:/data\b|:/dynamic\b|-config /config\.json`)
	for _, f := range files {
		for _, line := range strings.Split(read(t, f), "\n") {
			for _, m := range old.FindAllStringSubmatch(line, -1) {
				if m[2] == ":ro" && f == "deploy/e2e/compose.yml" {
					continue // read-only fixtures
				}
				if strings.Contains(line, "Upgrading from separate mounts") || strings.Contains(line, "LEGACY_VOLUMES") || strings.Contains(line, "kept as a backup") {
					continue // the upgrade note and the installer's migration name the old layout on purpose
				}
				t.Errorf("%s: old layout %q in: %s", f, m[0], strings.TrimSpace(line))
			}
		}
	}
	for _, f := range []string{"compose.yml", "deploy/traefik/compose.yml"} {
		if !strings.Contains(read(t, f), ":/app") {
			t.Errorf("%s: does not mount /app", f)
		}
	}
	inst := read(t, "deploy/install.sh")
	for _, want := range []string{`$DATA_PATH:/app `, `$VOLUME:/app `} {
		if !strings.Contains(inst, want) {
			t.Errorf("deploy/install.sh: the compose file it writes should mount %q", want)
		}
	}
}

// What the installer writes into config.json and what systemd runs agree
// with the agent's own layout next to config.json.
func TestPathsMatchTheAgent(t *testing.T) {
	inst := read(t, "deploy/install.sh")
	for _, want := range []string{`"dynamic_dir": "/app/dynamic"`, `"path": "/app/data/fluid-agent.db"`, "-config /app/config.json"} {
		if !strings.Contains(inst, want) {
			t.Errorf("deploy/install.sh: missing %q", want)
		}
	}
	unit := read(t, "deploy/systemd/fluid-agent.service")
	for _, want := range []string{"StateDirectory=fluid-agent", "-config /var/lib/fluid-agent/config.json",
		"/var/lib/fluid-agent/dynamic/", "/var/lib/fluid-agent/data/"} {
		if !strings.Contains(unit, want) {
			t.Errorf("deploy/systemd/fluid-agent.service: missing %q", want)
		}
	}
	// the agent's defaults: dynamic/ and data/ beside config.json
	def := config.Default()
	if filepath.Clean(def.DynamicDir) != "dynamic" || filepath.Dir(filepath.Clean(def.Database.Path)) != "data" {
		t.Errorf("the agent's defaults moved (dynamic_dir %q, database %q): update the deploy files and this test", def.DynamicDir, def.Database.Path)
	}
}
