package agent

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
)

// hookSink records what each alert webhook endpoint received.
type hookSink struct {
	mu   sync.Mutex
	got  []hookCall
	fail bool
}

type hookCall struct {
	Path, Auth, ID, Type string
	Body                 alertPayload
}

func (s *hookSink) server(t *testing.T) *httptest.Server {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		var p alertPayload
		json.Unmarshal(b, &p)
		s.mu.Lock()
		s.got = append(s.got, hookCall{r.URL.Path, r.Header.Get("Authorization"), r.Header.Get("X-Fluid-Alert-Id"), r.Header.Get("X-Fluid-Alert"), p})
		fail := s.fail && r.URL.Path == "/b"
		s.mu.Unlock()
		if fail {
			http.Error(w, "receiver down", 503)
			return
		}
		w.WriteHeader(204)
	}))
	t.Cleanup(srv.Close)
	return srv
}

func (s *hookSink) calls() []hookCall {
	s.mu.Lock()
	defer s.mu.Unlock()
	return append([]hookCall(nil), s.got...)
}

func TestWebhookAlertsToManyURLsWithAuthorization(t *testing.T) {
	ta := newTestApp(t, nil)
	sink := &hookSink{}
	srv := sink.server(t)
	body := map[string]any{"id": "ops-hooks", "type": "webhook", "webhook": map[string]any{"endpoints": []map[string]string{
		{"url": srv.URL + "/a", "authorization": "Bearer token-for-a"},
		{"url": srv.URL + "/b"},
	}}}
	code, b := ta.api("POST", "/api/integrations", editorToken, body)
	if code != 201 || strings.Contains(string(b), "token-for-a") {
		t.Fatalf("create: %d %s", code, b)
	}

	ta.alerts.Emit(Alert{Type: AlertHealth, Severity: SeverityCritical, Key: "health:database:down", Title: "Health check failing: database"}, nil)
	ta.alerts.sendDue(t.Context())
	c := sink.calls()
	if len(c) != 2 || c[0].Path != "/a" || c[1].Path != "/b" {
		t.Fatalf("calls: %+v", c)
	}
	if c[0].Auth != "Bearer token-for-a" || c[1].Auth != "" {
		t.Fatalf("authorization per URL: %q %q", c[0].Auth, c[1].Auth)
	}
	if c[0].Type != "health" || c[0].Body.Title != "Health check failing: database" || c[0].Body.Source != "fluid-agent" || c[0].ID == "" || c[0].ID != c[0].Body.ID {
		t.Fatalf("payload: %+v", c[0])
	}

	// one endpoint down: the alert is retried, to both, with the same id
	sink.mu.Lock()
	sink.fail = true
	sink.mu.Unlock()
	ta.alerts.Emit(Alert{Type: AlertShutdown, Title: "Shutting down"}, nil)
	ta.alerts.sendDue(t.Context())
	h, _ := ta.alerts.History(t.Context(), 1)
	if h[0].Status != "pending" || !strings.Contains(h[0].LastError, "503") {
		t.Fatalf("partial failure must retry: %+v", h[0])
	}
	sink.mu.Lock()
	sink.fail = false
	sink.mu.Unlock()
	ta.db.Exec(`UPDATE alerts SET next_at=0 WHERE status='pending'`)
	ta.alerts.sendDue(t.Context())
	c = sink.calls()[2:]
	if len(c) != 4 || c[0].ID != c[2].ID {
		t.Fatalf("retry must resend with the same X-Fluid-Alert-Id: %+v", c)
	}

	// a masked header stays with its URL, even when the list is reordered
	edit := map[string]any{"type": "webhook", "webhook": map[string]any{"endpoints": []map[string]string{
		{"url": srv.URL + "/b"},
		{"url": srv.URL + "/a", "authorization": Mask},
		{"url": srv.URL + "/c", "authorization": Mask}, // new URL: nothing stored to keep
	}}}
	if code, b := ta.api("PUT", "/api/integrations/ops-hooks", editorToken, edit); code != 200 {
		t.Fatalf("edit: %d %s", code, b)
	}
	eps := ta.store.Integration("ops-hooks").Webhook.Endpoints
	if eps[0].Authorization != "" || eps[1].Authorization != "Bearer token-for-a" || eps[2].Authorization != "" {
		t.Fatalf("headers must follow their URL: %+v", eps)
	}

	ta.alerts.lastTest.Store(0)
	code, b = ta.api("POST", "/api/integrations/ops-hooks/test", editorToken, nil)
	var res struct {
		OK    bool   `json:"ok"`
		Steps []Step `json:"steps"`
	}
	mustJSON(t, b, &res)
	if code != 200 || !res.OK || len(res.Steps) != 3 {
		t.Fatalf("test: %d %s", code, b)
	}
	code, b = ta.api("GET", "/api/integrations/ops-hooks/check", viewerToken, nil)
	if code != 200 || !strings.Contains(string(b), `"ok": true`) {
		t.Fatalf("check: %d %s", code, b)
	}
	if n := len(sink.calls()); n != 9 {
		t.Fatalf("check must not post anything: %d calls", n)
	}

	for name, eps := range map[string][]map[string]string{
		"no endpoints":  {},
		"bad url":       {{"url": "ftp://x"}},
		"credentials":   {{"url": "https://user:pw@x.example"}},
		"duplicate":     {{"url": "https://x.example"}, {"url": "https://x.example"}},
		"header inject": {{"url": "https://x.example", "authorization": "Bearer a\r\nX-Evil: 1"}},
	} {
		in := map[string]any{"id": "bad", "type": "webhook", "webhook": map[string]any{"endpoints": eps}}
		if code, b := ta.api("POST", "/api/integrations?dry_run", editorToken, in); code != 400 {
			t.Errorf("%s: %d %s", name, code, b)
		}
	}
}
