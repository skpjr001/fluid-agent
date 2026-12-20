package agent

import (
	"bytes"
	"context"
	"crypto/sha256"
	"crypto/tls"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/skpjr001/fluid-agent/internal/config"
)

// ---------- the webhook channel: alerts as JSON to other systems ----------

// AlertWebhookSettings is an integration's "webhook" object: every alert is
// POSTed as JSON to each endpoint.
type AlertWebhookSettings struct {
	Endpoints []AlertEndpoint `json:"endpoints"`
	Timeout   config.Duration `json:"timeout,omitempty"` // per request, default 10s
}

// AlertEndpoint is one URL, with an optional Authorization header value
// (write-only over the API).
type AlertEndpoint struct {
	URL           string `json:"url"`
	Authorization string `json:"authorization,omitempty"` // e.g. "Bearer abc" or "Basic dXNlcjpwYXNz"
}

const maxEndpoints = 20

var webhookKind = channelKind{
	ChannelType: ChannelType{
		Type:  "webhook",
		Label: "Webhook (HTTP POST)",
		Fields: []FieldDef{
			{Key: "webhook.endpoints", Label: "Endpoints", Type: "endpoints", Group: "Endpoints",
				Help: "Every alert is POSTed as JSON to each URL, with its Authorization header if set (e.g. Bearer abc). Stored headers are hidden; changing a URL means typing its header again. X-Fluid-Alert-Id stays the same across retries, so a receiver can drop duplicates."},
			{Key: "webhook.timeout", Label: "Timeout", Type: "duration", Group: "Endpoints", Placeholder: "10s"},
		},
		Template: map[string]any{"id": "", "type": "webhook", "webhook": map[string]any{"endpoints": []any{map[string]any{"url": "https://"}}}},
	},
	present:   func(in *Integration) bool { return in.Webhook != nil },
	normalize: func(in *Integration) error { return in.Webhook.normalize() },
	open:      func(in *Integration) Channel { return webhookChannel{in.Webhook} },
	secrets: func(in *Integration) []secretRef {
		if in.Webhook == nil {
			return nil
		}
		// keyed by URL, not position: a masked header sent back after the list
		// was reordered must never move to another URL; one whose URL changed
		// is dropped and must be typed again
		var out []secretRef
		for i := range in.Webhook.Endpoints {
			out = append(out, fieldRef("webhook.endpoints["+in.Webhook.Endpoints[i].URL+"].authorization", &in.Webhook.Endpoints[i].Authorization))
		}
		return out
	},
}

func (s *AlertWebhookSettings) normalize() error {
	var errs []error
	if len(s.Endpoints) == 0 {
		errs = append(errs, errors.New("at least one endpoint is required"))
	}
	if len(s.Endpoints) > maxEndpoints {
		errs = append(errs, fmt.Errorf("at most %d endpoints", maxEndpoints))
	}
	seen := map[string]bool{}
	for i := range s.Endpoints {
		e := &s.Endpoints[i]
		e.URL = strings.TrimSpace(e.URL)
		e.Authorization = strings.TrimSpace(e.Authorization)
		if err := validTargetURL(e.URL); err != nil {
			errs = append(errs, fmt.Errorf("endpoints[%d].url: %v", i, err))
		}
		if seen[e.URL] {
			errs = append(errs, fmt.Errorf("endpoints[%d].url: %s is listed twice", i, e.URL))
		}
		seen[e.URL] = true
		if err := noControl(fmt.Sprintf("endpoints[%d].authorization", i), e.Authorization); err != nil {
			errs = append(errs, err)
		}
	}
	if s.Timeout == 0 {
		s.Timeout = config.Duration(10 * time.Second)
	}
	if d := s.Timeout.D(); d < time.Second || d > time.Minute {
		errs = append(errs, errors.New("timeout must be between 1s and 1m"))
	}
	return errors.Join(errs...)
}

type webhookChannel struct{ s *AlertWebhookSettings }

// alertPayload is the JSON body every endpoint receives.
type alertPayload struct {
	ID      string `json:"id"` // the same across retries of one alert
	Source  string `json:"source"`
	Version string `json:"version"`
	Alert
}

func alertID(a Alert) string {
	sum := sha256.Sum256([]byte(string(a.Type) + "\x00" + a.Key + "\x00" + a.At.UTC().Format(time.RFC3339Nano)))
	return hex.EncodeToString(sum[:12])
}

func (c webhookChannel) client() *http.Client {
	return &http.Client{
		Timeout: c.s.Timeout.D(),
		// never follow a redirect: it could carry the Authorization header elsewhere
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
}

// post sends a to one endpoint; a 2xx answer is success.
func (c webhookChannel) post(ctx context.Context, cl *http.Client, e AlertEndpoint, a Alert) (string, error) {
	body, _ := json.Marshal(alertPayload{ID: alertID(a), Source: "fluid-agent", Version: version, Alert: a})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, e.URL, bytes.NewReader(body))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", "fluid-agent/"+version)
	req.Header.Set("X-Fluid-Alert", string(a.Type))
	req.Header.Set("X-Fluid-Alert-Id", alertID(a))
	req.Header.Set("X-Fluid-Severity", string(a.Severity))
	if e.Authorization != "" {
		req.Header.Set("Authorization", e.Authorization)
	}
	resp, err := cl.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	snippet, _ := io.ReadAll(io.LimitReader(resp.Body, 300))
	if resp.StatusCode < 200 || resp.StatusCode > 299 {
		return "", fmt.Errorf("answered %s: %s", resp.Status, strings.TrimSpace(string(snippet)))
	}
	return resp.Status, nil
}

func (c webhookChannel) steps(ctx context.Context, a Alert) []Step {
	cl := c.client()
	var steps []Step
	for _, e := range c.s.Endpoints {
		start := time.Now()
		detail, err := c.post(ctx, cl, e, a)
		st := Step{Name: "POST " + e.URL, OK: err == nil, Ms: time.Since(start).Milliseconds(), Detail: detail}
		if err != nil {
			st.Error = err.Error()
		}
		steps = append(steps, st)
	}
	return steps
}

// Send posts to every endpoint and fails if any of them failed; a retry
// posts to all again, with the same X-Fluid-Alert-Id.
func (c webhookChannel) Send(ctx context.Context, a Alert) error {
	var failed []string
	for _, st := range c.steps(ctx, a) {
		if !st.OK {
			failed = append(failed, st.Name+": "+st.Error)
		}
	}
	if len(failed) > 0 {
		return errors.New(strings.Join(failed, "; "))
	}
	return nil
}

// Check connects to each endpoint (TCP, and TLS for https) without
// sending anything: an endpoint may treat any request as an alert.
func (c webhookChannel) Check(ctx context.Context) []Step {
	var steps []Step
	for _, e := range c.s.Endpoints {
		start := time.Now()
		detail, err := c.reach(ctx, e.URL)
		st := Step{Name: "connect " + e.URL, OK: err == nil, Ms: time.Since(start).Milliseconds(), Detail: detail}
		if err != nil {
			st.Error = err.Error()
		}
		steps = append(steps, st)
	}
	return steps
}

func (c webhookChannel) reach(ctx context.Context, raw string) (string, error) {
	u, err := url.Parse(raw)
	if err != nil {
		return "", err
	}
	port := u.Port()
	if port == "" {
		port = map[string]string{"http": "80", "https": "443"}[u.Scheme]
	}
	ctx, cancel := context.WithTimeout(ctx, c.s.Timeout.D())
	defer cancel()
	addr := net.JoinHostPort(u.Hostname(), port)
	var d net.Dialer
	conn, err := d.DialContext(ctx, "tcp", addr)
	if err != nil {
		return "", err
	}
	defer conn.Close()
	if u.Scheme != "https" {
		return addr, nil
	}
	tc := tls.Client(conn, &tls.Config{ServerName: u.Hostname(), MinVersion: tls.VersionTLS12})
	if err := tc.HandshakeContext(ctx); err != nil {
		return "", err
	}
	return addr + ", " + tls.VersionName(tc.ConnectionState().Version), nil
}

// Test posts the test alert to every endpoint and reports each one.
func (c webhookChannel) Test(ctx context.Context, a Alert, to string) ([]Step, error) {
	if to != "" {
		err := errors.New(`"to" is for email; a webhook test posts to every endpoint`)
		return []Step{{Name: "test", Error: err.Error()}}, err
	}
	steps := c.steps(ctx, a)
	return steps, firstFailure(steps)
}

// firstFailure is the first failed step as an error, or nil.
func firstFailure(steps []Step) error {
	for _, st := range steps {
		if !st.OK {
			return fmt.Errorf("%s: %s", st.Name, st.Error)
		}
	}
	return nil
}
