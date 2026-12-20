package agent

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/skpjr001/fluid-agent/internal/config"
)

func TestConfigViewIsWholeAndMasked(t *testing.T) {
	ta := newTestApp(t, func(c *config.StaticConfig) {
		c.Telemetry.Headers = map[string]string{"Authorization": "Bearer otlp-secret"}
		c.FromEnv = []string{"FLUID_ADMIN_ADDR"}
	})
	ta.writeJSON("webhooks/w.json", map[string]any{"id": "w", "target": "https://t.example/cb",
		"auth": map[string]any{"hmac": map[string]any{"header": "X-Sig", "secret": "hmac-secret-1"}}})
	ta.writeJSON("profiles/p.json", map[string]any{"name": "p", "base_url": "https://api.example.com",
		"headers": map[string]string{"Authorization": "Bearer profile-secret"}})
	ta.writeJSON("ingest/i.json", map[string]any{"id": "i", "match": map[string]any{"type": "prefix", "value": "/cb/"},
		"targets": []string{"https://t.example/in"}})
	os.WriteFile(filepath.Join(ta.dir, "webhooks", "broken.json"), []byte("{"), 0o640)
	ta.store.Reload(true)

	for _, tok := range []string{viewerToken, editorToken} {
		code, body := ta.api("GET", "/api/config", tok, nil)
		if code != 200 {
			t.Fatalf("%d %s", code, body)
		}
		for _, secret := range []string{editorToken, viewerToken, clientToken, "hmac-secret-1", "profile-secret", "otlp-secret"} {
			if strings.Contains(string(body), secret) {
				t.Fatalf("secret %q in config view: %s", secret, body)
			}
		}
		var v configView
		mustJSON(t, body, &v)
		for _, f := range []string{"proxy.json", "access.json", "admin.json", "webhooks/w.json", "profiles/p.json", "ingest/i.json"} {
			if v.Dynamic.Files[f] == nil {
				t.Errorf("missing %s in %v", f, v.Dynamic.Files)
			}
		}
		if v.Static.Config == nil || v.Static.Config.DynamicDir != ta.dir || len(v.Static.FromEnv) != 1 || v.Static.FromEnv[0] != "FLUID_ADMIN_ADDR" {
			t.Errorf("static: %+v", v.Static)
		}
		if e := v.Errors[filepath.Join(ta.dir, "webhooks", "broken.json")]; e == "" {
			t.Errorf("load error not reported: %v", v.Errors)
		}
	}
	if code, _ := ta.api("GET", "/api/config", "", nil); code != 401 {
		t.Fatalf("no token: %d", code)
	}
	// the live config is untouched by masking a copy
	if ta.cfg.Telemetry.Headers["Authorization"] != "Bearer otlp-secret" || ta.store.Proxy().Clients[0].Token != clientToken {
		t.Fatal("masking changed the live config")
	}
}

func TestDryRunValidatesWithoutSaving(t *testing.T) {
	ta := newTestApp(t, nil)
	files := func() []string {
		var out []string
		filepath.Walk(ta.dir, func(p string, fi os.FileInfo, err error) error {
			if err == nil && !fi.IsDir() {
				b, _ := os.ReadFile(p)
				out = append(out, p+"="+string(b))
			}
			return nil
		})
		return out
	}
	before := strings.Join(files(), "\n")

	good := map[string]any{"id": "w", "target": "https://t.example/cb", "target_auth": map[string]any{"type": "bearer", "token": "tt-secret"}}
	code, body := ta.api("POST", "/api/webhooks?dry_run", editorToken, good)
	var res struct {
		Valid  bool    `json:"valid"`
		Config Webhook `json:"config"`
	}
	mustJSON(t, body, &res)
	if code != 200 || !res.Valid || strings.Contains(string(body), "tt-secret") {
		t.Fatalf("valid webhook: %d %s", code, body)
	}
	if len(res.Config.Methods) != 1 || res.Config.Methods[0] != "POST" {
		t.Errorf("dry run should answer the normalized config: %s", body)
	}
	for _, c := range []struct {
		method, path string
		body         any
		code         int
		want         string
	}{
		{"POST", "/api/webhooks?dry_run", map[string]any{"id": "w", "target": "ftp://nope"}, 400, "target"},
		{"POST", "/api/webhooks?dry_run", map[string]any{"id": "w", "target": "https://t.example", "nope": 1}, 400, "nope"},
		{"POST", "/api/webhooks?dry_run", map[string]any{"id": "Bad ID", "target": "https://t.example"}, 400, "id must match"},
		{"POST", "/api/profiles?dry_run", map[string]any{"name": "p", "base_url": "not a url"}, 400, ""},
		{"POST", "/api/ingest?dry_run", map[string]any{"id": "i", "match": map[string]any{"type": "regex", "value": "("}, "targets": []string{"https://t.example"}}, 400, ""},
		{"PUT", "/api/proxy?dry_run", map[string]any{"allowed_hosts": []string{"a.example"}, "allowed_ports": []int{0}}, 400, ""},
		{"PUT", "/api/access?dry_run", map[string]any{"proxy": []string{"not-an-ip"}}, 400, ""},
		{"PUT", "/api/access?dry_run", map[string]any{"admin": []string{"*"}}, 403, "file-only"},
		{"PUT", "/api/proxy?dry_run", map[string]any{"allowed_hosts": []string{"a.example"}, "allowed_ports": []int{443}}, 200, `"valid": true`},
		{"PUT", "/api/access?dry_run", map[string]any{"proxy": []string{"10.0.0.0/8"}}, 200, `"valid": true`},
	} {
		code, body := ta.api(c.method, c.path, editorToken, c.body)
		if code != c.code || !strings.Contains(string(body), c.want) {
			t.Errorf("%s %s %v: %d %s", c.method, c.path, c.body, code, body)
		}
	}
	if code, _ := ta.api("POST", "/api/webhooks?dry_run", viewerToken, good); code != 403 {
		t.Errorf("viewer dry run: %d", code)
	}
	if after := strings.Join(files(), "\n"); after != before {
		t.Fatalf("dry run wrote files:\n%s\n---\n%s", before, after)
	}
	if ta.store.Webhook("w") != nil {
		t.Fatal("dry run created the webhook")
	}

	// editing an existing one: a masked secret sent back validates as the stored value
	if code, body := ta.api("POST", "/api/webhooks", editorToken, good); code != 201 {
		t.Fatalf("create: %d %s", code, body)
	}
	edit := map[string]any{"target": "https://t.example/v2", "target_auth": map[string]any{"type": "bearer", "token": Mask}}
	if code, body := ta.api("PUT", "/api/webhooks/w?dry_run", editorToken, edit); code != 200 {
		t.Fatalf("dry-run edit: %d %s", code, body)
	}
	if w := ta.store.Webhook("w"); w.Target != "https://t.example/cb" || w.TargetAuth.Token != "tt-secret" {
		t.Fatalf("dry-run edit changed the webhook: %+v", w)
	}
}
