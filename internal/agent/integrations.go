package agent

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode"

	"github.com/skpjr001/fluid-agent/internal/config"
)

// ---------- integrations/<id>.json: alert channels ----------

// Integration is one alert channel: a file in <dynamic_dir>/integrations.
// What happened is decided by the alert core (alerts.go); how it is sent is
// decided by the channel type. Each integration chooses its own alerts.
type Integration struct {
	Schema      string                `json:"$schema,omitempty"`
	ID          string                `json:"id"`
	Type        string                `json:"type"` // smtp | webhook
	Description string                `json:"description,omitempty"`
	Disabled    bool                  `json:"disabled,omitempty"`
	Alerts      map[AlertType]bool    `json:"alerts,omitempty"`   // missing types use their default (AlertCatalog)
	Cooldown    config.Duration       `json:"cooldown,omitempty"` // the same alert at most once per cooldown; 0 = alerts.json's
	SMTP        *SMTPSettings         `json:"smtp,omitempty"`
	Webhook     *AlertWebhookSettings `json:"webhook,omitempty"`

	CreatedAt time.Time `json:"created_at,omitzero"`
	UpdatedAt time.Time `json:"updated_at,omitzero"`
}

// Step is one stage of a channel's check or test (connect, tls, auth, ...).
type Step struct {
	Name   string `json:"name"`
	OK     bool   `json:"ok"`
	Ms     int64  `json:"ms"`
	Detail string `json:"detail,omitempty"`
	Error  string `json:"error,omitempty"`
}

// Channel sends alerts one way. Adding a medium means a Channel, its
// settings struct on Integration and an entry in channelTypes.
type Channel interface {
	// Send delivers one alert to every configured recipient.
	Send(ctx context.Context, a Alert) error
	// Check connects and authenticates without sending anything.
	Check(ctx context.Context) []Step
	// Test sends a to the configured recipients, or only to `to` if set,
	// and reports each stage; the error says whether it got through.
	Test(ctx context.Context, a Alert, to string) ([]Step, error)
}

// FieldDef describes one setting for the console's and the app's forms.
type FieldDef struct {
	Key         string   `json:"key"` // dot path in the integration, e.g. smtp.host
	Label       string   `json:"label"`
	Type        string   `json:"type"` // text | number | select | secret | list | duration | endpoints (url + optional authorization, many)
	Group       string   `json:"group"`
	Options     []string `json:"options,omitempty"`
	Help        string   `json:"help,omitempty"`
	Placeholder string   `json:"placeholder,omitempty"`
}

// ChannelType is what GET /api/integrations/types answers for each medium.
type ChannelType struct {
	Type     string         `json:"type"`
	Label    string         `json:"label"`
	Fields   []FieldDef     `json:"fields"`
	Template map[string]any `json:"template"` // a new integration of this type
}

type channelKind struct {
	ChannelType
	present   func(*Integration) bool
	normalize func(*Integration) error
	open      func(*Integration) Channel
	secrets   func(*Integration) []secretRef
}

// channelTypes is every medium the agent can send alerts by.
var channelTypes = []channelKind{smtpKind, webhookKind}

func channelKindOf(t string) (channelKind, bool) {
	for _, k := range channelTypes {
		if k.Type == t {
			return k, true
		}
	}
	return channelKind{}, false
}

func (in *Integration) normalize() error {
	var errs []error
	if !idRe.MatchString(in.ID) {
		errs = append(errs, fmt.Errorf("id must match %s", idRe))
	}
	if in.ID == "types" {
		errs = append(errs, errors.New(`id "types" is reserved`))
	}
	if err := noControl("description", in.Description); err != nil {
		errs = append(errs, err)
	}
	for t := range in.Alerts {
		if _, ok := alertInfo(t); !ok {
			errs = append(errs, fmt.Errorf("alerts: unknown alert %q (known: %s)", t, strings.Join(alertNames(), ", ")))
		}
	}
	if d := in.Cooldown.D(); d < 0 || d > 24*time.Hour {
		errs = append(errs, errors.New("cooldown must be between 0 and 24h"))
	}
	k, ok := channelKindOf(in.Type)
	if !ok {
		names := make([]string, len(channelTypes))
		for i, c := range channelTypes {
			names[i] = c.Type
		}
		errs = append(errs, fmt.Errorf("type must be one of: %s", strings.Join(names, ", ")))
		return errors.Join(errs...)
	}
	for _, other := range channelTypes {
		if other.Type != k.Type && other.present(in) {
			errs = append(errs, fmt.Errorf("%q settings do not belong in a %s integration", other.Type, k.Type))
		}
	}
	if !k.present(in) {
		errs = append(errs, fmt.Errorf("%s: settings are required", k.Type))
	} else if err := k.normalize(in); err != nil {
		errs = append(errs, prefixErrs(k.Type+".", err))
	}
	return errors.Join(errs...)
}

// wants reports whether this integration sends alerts of type t.
func (in *Integration) wants(t AlertType) bool {
	if in.Disabled {
		return false
	}
	if t == AlertTest {
		return true
	}
	if v, ok := in.Alerts[t]; ok {
		return v
	}
	info, ok := alertInfo(t)
	return ok && info.Default
}

func (in *Integration) channel() Channel {
	k, _ := channelKindOf(in.Type)
	return k.open(in)
}

func integrationSecrets(in *Integration, _ bool) []secretRef {
	k, ok := channelKindOf(in.Type)
	if !ok {
		return nil
	}
	return k.secrets(in)
}

// prefixErrs puts prefix before each line of a joined error.
func prefixErrs(prefix string, err error) error {
	lines := strings.Split(err.Error(), "\n")
	for i, l := range lines {
		lines[i] = prefix + l
	}
	return errors.New(strings.Join(lines, "\n"))
}

// noControl refuses line breaks and other control characters, so a value
// can never add a header to a message.
func noControl(field, s string) error {
	if strings.IndexFunc(s, unicode.IsControl) >= 0 {
		return fmt.Errorf("%s must not contain line breaks or control characters", field)
	}
	return nil
}

func integrationResource(app *App) fileResource[Integration] {
	return fileResource[Integration]{
		path: "integrations", kind: "integrations",
		all: func() []*Integration {
			var out []*Integration
			for _, in := range app.store.Integrations() {
				out = append(out, in)
			}
			return out
		},
		get:     app.store.Integration,
		save:    app.store.SaveIntegration,
		check:   (*Integration).normalize,
		id:      func(in *Integration) *string { return &in.ID },
		stamps:  func(in *Integration) (*time.Time, *time.Time) { return &in.CreatedAt, &in.UpdatedAt },
		secrets: integrationSecrets,
		list: memList[Integration]{name: "integrations", id: func(in *Integration) string { return in.ID }, defaultSort: "id:asc", cols: []memCol[Integration]{
			textCol("id", func(in *Integration) string { return in.ID }),
			textCol("type", func(in *Integration) string { return in.Type }),
			textCol("status", func(in *Integration) string { return activeText(in.Disabled) }),
			textCol("alerts", func(in *Integration) string { return orText(enabledAlerts(in), "none") }),
			textCol("description", func(in *Integration) string { return in.Description }),
			timeCol("created_at", func(in *Integration) time.Time { return in.CreatedAt }),
			timeCol("updated_at", func(in *Integration) time.Time { return in.UpdatedAt }),
		}},
	}
}

func enabledAlerts(in *Integration) []string {
	var out []string
	for _, a := range AlertCatalog {
		if v, ok := in.Alerts[a.Type]; (ok && v) || (!ok && a.Default) {
			out = append(out, string(a.Type))
		}
	}
	return out
}

// ---------- admin API ----------

// integrationTypes: every channel type with its form fields, and the alert
// catalog the screens draw their switches from.
func (a *Admin) integrationTypes(w http.ResponseWriter, r *http.Request) {
	types := make([]ChannelType, len(channelTypes))
	for i, k := range channelTypes {
		types[i] = k.ChannelType
	}
	writeJSON(w, 200, map[string]any{"types": types, "alerts": AlertCatalog})
}

// checkIntegration connects and authenticates with the saved settings,
// sends nothing, and updates the health the agent reports.
func (a *Admin) checkIntegration(w http.ResponseWriter, r *http.Request) {
	in := a.app.store.Integration(r.PathValue("id"))
	if in == nil {
		errJSON(w, 404, "not found")
		return
	}
	h := a.app.alerts.runCheck(r.Context(), in)
	writeJSON(w, 200, h)
}

// testMinInterval keeps the test endpoint from turning the agent into a
// mail relay.
const testMinInterval = 10 * time.Second

// testIntegration sends a test alert. The body may carry unsaved settings
// ("config": the integration as an editor would save it; masked secrets
// keep the stored values) and one address to send to instead of the
// configured recipients ("to"). Answers each stage of the attempt.
func (a *Admin) testIntegration(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	stored := a.app.store.Integration(id)
	var body struct {
		To     string          `json:"to"`
		Config json.RawMessage `json:"config"`
	}
	if r.ContentLength != 0 {
		if err := config.DecodeStrict(r.Body, &body); err != nil && !errors.Is(err, io.EOF) {
			errJSON(w, 400, err.Error())
			return
		}
	}
	in := stored
	if len(body.Config) > 0 {
		in = new(Integration)
		if err := config.DecodeStrict(bytes.NewReader(body.Config), in); err != nil {
			errJSON(w, 400, "config: "+err.Error())
			return
		}
		in.ID = id
		restoreSecrets(integrationResource(a.app), in, stored)
		if err := in.normalize(); err != nil {
			errJSON(w, 400, err.Error())
			return
		}
	}
	if in == nil {
		errJSON(w, 404, "not found")
		return
	}
	body.To = strings.TrimSpace(body.To)
	if body.To != "" && in != nil && in.Type == "smtp" {
		if err := bareAddress(body.To); err != nil {
			errJSON(w, 400, "to: "+err.Error())
			return
		}
	}
	now := time.Now().UnixMilli()
	if last := a.app.alerts.lastTest.Load(); now-last < testMinInterval.Milliseconds() {
		w.Header().Set("Retry-After", "10")
		errJSON(w, 429, "one test every 10 seconds: try again shortly")
		return
	}
	a.app.alerts.lastTest.Store(now)
	who := principalOf(r).Name
	steps, err := in.channel().Test(r.Context(), a.app.alerts.testAlert(in, who), body.To)
	ok := err == nil
	slog.Info("integration test", "kind", "alert", "integration", id, "client", who, "ok", ok, "to", body.To)
	writeJSON(w, 200, map[string]any{"ok": ok, "steps": steps})
}

// alertsView is GET /api/alerts: alerts.json, what applies, and the catalog.
type alertsView struct {
	Settings          *AlertSettings `json:"settings"`
	AgentName         string         `json:"agent_name"` // in effect
	Cooldown          string         `json:"cooldown"`   // in effect
	DefaultsCooldown  string         `json:"default_cooldown"`
	Alerts            []AlertInfo    `json:"alerts"`
	IntegrationsCount int            `json:"integrations"`
}

func (a *Admin) getAlerts(w http.ResponseWriter, r *http.Request) {
	s := a.app.store.AlertSettings()
	cd := defaultCooldown
	if s.Cooldown > 0 {
		cd = s.Cooldown.D()
	}
	writeJSON(w, 200, alertsView{Settings: s, AgentName: a.app.alerts.AgentName(), Cooldown: cd.String(),
		DefaultsCooldown: defaultCooldown.String(), Alerts: AlertCatalog, IntegrationsCount: len(a.app.store.Integrations())})
}

func (a *Admin) putAlerts(w http.ResponseWriter, r *http.Request) {
	in := new(AlertSettings)
	if err := config.DecodeStrict(r.Body, in); err != nil {
		errJSON(w, 400, err.Error())
		return
	}
	if dryRun(r) {
		if err := in.normalize(); err != nil {
			saveErr(w, invalid(err))
			return
		}
		writeValid(w, in)
		return
	}
	if err := a.app.store.SaveAlertSettings(in); err != nil {
		saveErr(w, err)
		return
	}
	a.getAlerts(w, r)
}

func (a *Admin) alertHistory(w http.ResponseWriter, r *http.Request) {
	limit := 50
	if n, err := strconv.Atoi(r.URL.Query().Get("limit")); err == nil && n > 0 {
		limit = min(n, 500)
	}
	rows, err := a.app.alerts.History(r.Context(), limit)
	if err != nil {
		errJSON(w, 500, err.Error())
		return
	}
	writeJSON(w, 200, map[string]any{"items": rows})
}
