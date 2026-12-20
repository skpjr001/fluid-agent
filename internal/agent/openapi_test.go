package agent

import (
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/skpjr001/fluid-agent/internal/config"
)

// Every route the admin API registers has docs, and every doc names a route:
// a new endpoint without docs, or docs for a removed one, fail here.
func TestOpenAPICoversEveryRoute(t *testing.T) {
	ta := newTestApp(t, nil)
	routes := map[string]bool{}
	for _, rt := range ta.App.admin.routes {
		routes[rt.Pattern] = true
		if _, ok := docFor(rt.Pattern); !ok {
			t.Errorf("route %q has no API docs: add it to apiDocs in openapi.go", rt.Pattern)
		}
	}
	for p := range apiDocs {
		if !routes[p] {
			t.Errorf("apiDocs has %q, but no such route is registered", p)
		}
	}
	if len(routes) < 50 {
		t.Fatalf("only %d routes recorded", len(routes))
	}
}

// The document is OpenAPI 3.1, lists every route, and every $ref in it
// points at a component that exists.
func TestOpenAPIDocumentIsWhole(t *testing.T) {
	ta := newTestApp(t, func(c *config.StaticConfig) { c.Environment = config.EnvDevelopment })
	code, b := ta.api("GET", "/api/openapi.json", "", nil)
	if code != 200 {
		t.Fatalf("openapi.json: %d %s", code, b)
	}
	var doc map[string]any
	if err := json.Unmarshal(b, &doc); err != nil {
		t.Fatal(err)
	}
	if doc["openapi"] != "3.1.0" {
		t.Fatal(doc["openapi"])
	}
	paths := doc["paths"].(map[string]any)
	ops := 0
	for _, rt := range ta.App.admin.routes {
		method, path, _ := strings.Cut(rt.Pattern, " ")
		op, ok := paths[path].(map[string]any)[strings.ToLower(method)].(map[string]any)
		if !ok {
			t.Errorf("%s missing from the document", rt.Pattern)
			continue
		}
		ops++
		resp := op["responses"].(map[string]any)
		if rt.Editor && resp["403"] == nil {
			t.Errorf("%s is editor-only but does not say 403", rt.Pattern)
		}
	}
	comps := doc["components"].(map[string]any)["schemas"].(map[string]any)
	for _, name := range []string{"Webhook", "Integration", "IntegrationSmtp", "IntegrationWebhook", "HealthReport", "AccessView", "Error"} {
		if comps[name] == nil {
			t.Errorf("component %s missing", name)
		}
	}
	var walk func(v any)
	walk = func(v any) {
		switch x := v.(type) {
		case map[string]any:
			for k, e := range x {
				if s, ok := e.(string); ok && k == "$ref" {
					name, ok := strings.CutPrefix(s, "#/components/schemas/")
					if !ok || comps[name] == nil {
						t.Errorf("$ref %q does not resolve", s)
					}
				}
				walk(e)
			}
		case []any:
			for _, e := range x {
				walk(e)
			}
		}
	}
	walk(doc)
	// the request body of an integration is the published JSON Schema
	post := paths["/api/integrations"].(map[string]any)["post"].(map[string]any)
	ref := post["requestBody"].(map[string]any)["content"].(map[string]any)["application/json"].(map[string]any)["schema"].(map[string]any)["$ref"]
	if ref != "#/components/schemas/Integration" {
		t.Fatalf("integration body: %v", ref)
	}
	t.Logf("%d operations, %d schemas", ops, len(comps))
}

// Swagger UI is served, under a strict CSP, in development only; in
// production neither the UI nor the document exists.
func TestAPIDocsOnlyInDevelopment(t *testing.T) {
	prod := newTestApp(t, nil)
	for _, p := range []string{"/api/openapi.json", "/api/docs/", "/api/docs/swagger-ui-bundle.js"} {
		if code, _ := prod.api("GET", p, "", nil); code != 404 {
			t.Errorf("production %s: %d, want 404", p, code)
		}
	}
	if code, b := prod.api("GET", "/api/status", viewerToken, nil); code != 200 || !strings.Contains(string(b), `"env": "production"`) {
		t.Errorf("status env: %d %s", code, b)
	}

	dev := newTestApp(t, func(c *config.StaticConfig) { c.Environment = config.EnvDevelopment })
	resp, err := http.Get(dev.admin.URL + "/api/docs/")
	if err != nil {
		t.Fatal(err)
	}
	page, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	csp := resp.Header.Get("Content-Security-Policy")
	if resp.StatusCode != 200 || !strings.Contains(string(page), "swagger-ui-bundle.js") || !strings.Contains(csp, "script-src 'self';") {
		t.Fatalf("docs page: %d %q %s", resp.StatusCode, csp, page)
	}
	for _, f := range []string{"swagger-ui-bundle.js", "swagger-ui.css", "docs.js", "LICENSE"} {
		if code, _ := dev.api("GET", "/api/docs/"+f, "", nil); code != 200 {
			t.Errorf("%s: %d", f, code)
		}
	}
	// /api/docs sends the browser to the folder, relatively (any base path)
	cl := &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	r2, err := cl.Get(dev.admin.URL + "/api/docs")
	if err != nil || r2.StatusCode != 302 || r2.Header.Get("Location") != "docs/" {
		t.Fatalf("redirect: %v %v", r2, err)
	}
	if code, b := dev.api("GET", "/api/status", viewerToken, nil); code != 200 || !strings.Contains(string(b), `"env": "development"`) {
		t.Errorf("status env: %d %s", code, b)
	}
}

func TestEnvironmentSetting(t *testing.T) {
	for in, want := range map[string]string{"": "production", "production": "production", "Development": "development", "dev": "development", "prod": "production"} {
		c := config.Default()
		c.Environment = in
		if err := c.Validate(); err != nil || c.Environment != want {
			t.Errorf("%q: %q %v", in, c.Environment, err)
		}
	}
	c := config.Default()
	c.Environment = "staging"
	if err := c.Validate(); err == nil || !strings.Contains(err.Error(), "environment") {
		t.Fatalf("staging: %v", err)
	}
	c = config.Default()
	if err := c.ApplyEnv(func(k string) string { return map[string]string{"FLUID_ENV": "development"}[k] }); err != nil {
		t.Fatal(err)
	}
	if c.Validate() != nil || !c.Development() || c.FromEnv[0] != "FLUID_ENV" {
		t.Fatalf("FLUID_ENV: %+v", c)
	}
}
