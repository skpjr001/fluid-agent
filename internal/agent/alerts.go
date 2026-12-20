package agent

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/skpjr001/fluid-agent/internal/config"
	"github.com/skpjr001/fluid-agent/internal/database"
)

// ---------- the alert core ----------
//
// What happened (startup, restart, shutdown, health, config errors, dead
// letters) is decided here, once for every channel. Each alert is queued in
// SQLite per integration that wants it, so a channel that is down never
// delays another, and alerts survive a restart. Integrations (integrations.go)
// decide only how an alert is sent.

// AlertSettings lives in <dynamic_dir>/alerts.json (optional).
type AlertSettings struct {
	Schema    string          `json:"$schema,omitempty"`
	AgentName string          `json:"agent_name,omitempty"` // in every alert; default: the host name
	Disabled  bool            `json:"disabled,omitempty"`   // master switch: no alert is sent
	Cooldown  config.Duration `json:"cooldown,omitempty"`   // default for integrations; default 15m
}

const (
	defaultCooldown  = 15 * time.Minute
	alertMaxAttempts = 12
	alertMaxAge      = 24 * time.Hour
)

func (s *AlertSettings) normalize() error {
	var errs []error
	if err := noControl("agent_name", s.AgentName); err != nil {
		errs = append(errs, err)
	}
	if len(s.AgentName) > 100 {
		errs = append(errs, errors.New("agent_name must be at most 100 characters"))
	}
	if d := s.Cooldown.D(); d < 0 || d > 24*time.Hour {
		errs = append(errs, errors.New("cooldown must be between 0 and 24h"))
	}
	return errors.Join(errs...)
}

// Alert is one thing that happened, channel-neutral: each channel formats
// it its own way.
type Alert struct {
	Type     AlertType   `json:"type"`
	Severity Severity    `json:"severity"`
	Key      string      `json:"key"` // the cooldown applies per integration and key
	Title    string      `json:"title"`
	Summary  string      `json:"summary"`
	Details  [][2]string `json:"details,omitempty"`
	Agent    string      `json:"agent"`
	At       time.Time   `json:"at"`
}

// IntegrationHealth is an integration's last connection check, and its
// last delivery.
type IntegrationHealth struct {
	ID         string    `json:"id"`
	Type       string    `json:"type"`
	OK         bool      `json:"ok"`
	Checked    bool      `json:"checked"` // false until the first check finished
	CheckedAt  time.Time `json:"checked_at,omitzero"`
	Ms         int64     `json:"ms"`
	Error      string    `json:"error,omitempty"`
	Steps      []Step    `json:"steps,omitempty"`
	LastSentAt time.Time `json:"last_sent_at,omitzero"`
	LastError  string    `json:"last_error,omitempty"` // the last failed send
}

// Alerter is the alert core.
type Alerter struct {
	app  *App
	wake chan struct{}

	mu       sync.Mutex
	checks   map[string]IntegrationHealth // integration id -> last check
	failing  map[string]*failState        // self-check name -> state
	cfgErrs  map[string]string            // file -> error already alerted
	beatFile string
	unclean  bool      // the previous run did not shut down cleanly
	lastBeat time.Time // its last heartbeat

	lastTest atomic.Int64 // unix ms of the last test send (rate limit)
	started  atomic.Bool  // startup alerts sent; config errors alert from now on

	// intervals; tests shorten them
	pollEvery, healthEvery, checkEvery, beatEvery time.Duration
	failAfter                                     int // consecutive failed self-checks before alerting
}

type failState struct {
	count   int
	alerted bool
	since   time.Time
	err     string
}

func newAlerter(app *App) *Alerter {
	return &Alerter{
		app: app, wake: make(chan struct{}, 1),
		checks: map[string]IntegrationHealth{}, failing: map[string]*failState{}, cfgErrs: map[string]string{},
		beatFile:  filepath.Join(filepath.Dir(app.cfg.Database.Path), ".fluid-agent.running"),
		pollEvery: 2 * time.Second, healthEvery: time.Minute, checkEvery: 5 * time.Minute, beatEvery: 30 * time.Second,
		failAfter: 2,
	}
}

func (al *Alerter) settings() *AlertSettings { return al.app.store.AlertSettings() }

// AgentName is the name alerts carry: alerts.json's agent_name, or the host name.
func (al *Alerter) AgentName() string {
	if n := al.settings().AgentName; n != "" {
		return n
	}
	if h, err := os.Hostname(); err == nil && h != "" {
		return h
	}
	return "fluid-agent"
}

func (al *Alerter) cooldown(in *Integration) time.Duration {
	if in.Cooldown > 0 {
		return in.Cooldown.D()
	}
	if c := al.settings().Cooldown; c > 0 {
		return c.D()
	}
	return defaultCooldown
}

// Emit queues a for every enabled integration that wants its type, unless
// skip says otherwise or the same key was sent within the cooldown.
func (al *Alerter) Emit(a Alert, skip func(*Integration) bool) {
	if a.Agent == "" {
		a.Agent = al.AgentName()
	}
	if a.At.IsZero() {
		a.At = time.Now().UTC()
	}
	if a.Severity == "" {
		info, _ := alertInfo(a.Type)
		a.Severity = info.Severity
	}
	if a.Key == "" {
		a.Key = string(a.Type)
	}
	if al.settings().Disabled {
		slog.Info("alert not sent: alerts are switched off in alerts.json", "kind", "alert", "alert", a.Type, "key", a.Key)
		return
	}
	queued := 0
	for _, in := range al.app.store.Integrations() {
		if !in.wants(a.Type) || (skip != nil && skip(in)) {
			continue
		}
		if al.recent(in.ID, a.Key, al.cooldown(in)) {
			al.app.metrics.Inc("fluid_alerts_total", "integration", in.ID, "type", string(a.Type), "result", "suppressed")
			continue
		}
		if _, err := al.insert(in.ID, a, "pending", 0, "", time.Time{}); err != nil {
			slog.Error("alert not queued", "kind", "alert", "integration", in.ID, "alert", a.Type, "err", err)
			continue
		}
		queued++
	}
	if queued > 0 {
		select {
		case al.wake <- struct{}{}:
		default:
		}
	}
}

func (al *Alerter) recent(channel, key string, within time.Duration) bool {
	var n int
	al.app.db.QueryRow(`SELECT COUNT(*) FROM alerts WHERE channel=? AND key=? AND created_at>? AND status!='dropped'`,
		channel, key, time.Now().Add(-within).UnixMilli()).Scan(&n)
	return n > 0
}

func (al *Alerter) insert(channel string, a Alert, status string, attempts int, lastErr string, sent time.Time) (int64, error) {
	payload, _ := json.Marshal(a)
	now := database.NowMs()
	res, err := al.app.db.Exec(`INSERT INTO alerts (channel, type, key, severity, title, payload, status, attempts, next_at, last_error, created_at, sent_at)
		VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, channel, string(a.Type), a.Key, string(a.Severity), a.Title, string(payload),
		status, attempts, now, nullStr(lastErr), now, nullTime(sent))
	if err != nil {
		return 0, err
	}
	return res.LastInsertId()
}

func nullTime(t time.Time) any {
	if t.IsZero() {
		return nil
	}
	return t.UnixMilli()
}

// Run sends queued alerts, watches health and keeps the heartbeat, until
// ctx ends.
func (al *Alerter) Run(ctx context.Context) {
	var wg sync.WaitGroup
	wg.Add(2)
	go func() { defer wg.Done(); al.monitor(ctx) }()
	go func() { defer wg.Done(); al.heartbeat(ctx) }()
	t := time.NewTicker(al.pollEvery)
	defer t.Stop()
	for {
		al.sendDue(ctx)
		select {
		case <-ctx.Done():
			wg.Wait()
			return
		case <-t.C:
		case <-al.wake:
		}
	}
}

type queuedAlert struct {
	id        int64
	channel   string
	payload   string
	attempts  int
	createdAt int64
}

func (al *Alerter) sendDue(ctx context.Context) {
	rows, err := al.app.db.QueryContext(ctx, `SELECT id, channel, payload, attempts, created_at FROM alerts
		WHERE status='pending' AND next_at<=? ORDER BY id LIMIT 20`, database.NowMs())
	if err != nil {
		return
	}
	var due []queuedAlert
	for rows.Next() {
		var q queuedAlert
		if rows.Scan(&q.id, &q.channel, &q.payload, &q.attempts, &q.createdAt) == nil {
			due = append(due, q)
		}
	}
	rows.Close()
	for _, q := range due {
		if ctx.Err() != nil {
			return
		}
		al.sendOne(ctx, q)
	}
}

func (al *Alerter) sendOne(ctx context.Context, q queuedAlert) {
	var a Alert
	json.Unmarshal([]byte(q.payload), &a)
	in := al.app.store.Integration(q.channel)
	if in == nil || in.Disabled {
		al.app.db.Exec(`UPDATE alerts SET status='dropped', last_error=? WHERE id=?`, "integration removed or disabled", q.id)
		return
	}
	sctx, cancel := context.WithTimeout(ctx, time.Minute)
	err := in.channel().Send(sctx, a)
	cancel()
	q.attempts++
	if err == nil {
		al.app.db.Exec(`UPDATE alerts SET status='sent', attempts=?, sent_at=?, last_error=NULL WHERE id=?`, q.attempts, database.NowMs(), q.id)
		al.app.metrics.Inc("fluid_alerts_total", "integration", in.ID, "type", string(a.Type), "result", "sent")
		slog.Info("alert sent", "kind", "alert", "integration", in.ID, "channel", in.Type, "alert", a.Type, "title", a.Title, "attempts", q.attempts)
		return
	}
	if ctx.Err() != nil { // shutting down: try again on the next start, attempt not counted
		return
	}
	old := time.Since(time.UnixMilli(q.createdAt)) > alertMaxAge
	if q.attempts >= alertMaxAttempts || old {
		al.app.db.Exec(`UPDATE alerts SET status='failed', attempts=?, last_error=? WHERE id=?`, q.attempts, err.Error(), q.id)
		al.app.metrics.Inc("fluid_alerts_total", "integration", in.ID, "type", string(a.Type), "result", "failed")
		slog.Error("alert failed, giving up", "kind", "alert", "integration", in.ID, "alert", a.Type, "attempts", q.attempts, "err", err)
		return
	}
	backoff := min(30*time.Second<<min(q.attempts-1, 10), 30*time.Minute)
	al.app.db.Exec(`UPDATE alerts SET attempts=?, last_error=?, next_at=? WHERE id=?`, q.attempts, err.Error(),
		time.Now().Add(backoff).UnixMilli(), q.id)
	slog.Warn("alert not sent, will retry", "kind", "alert", "integration", in.ID, "alert", a.Type, "attempts", q.attempts,
		"retry_in", backoff.String(), "err", err)
}

// ---------- heartbeat: telling a crash from a clean stop ----------

// prepare reads the previous run's heartbeat: if it is still there, that
// run did not shut down cleanly. Call before the listeners open.
func (al *Alerter) prepare() {
	if b, err := os.ReadFile(al.beatFile); err == nil {
		al.unclean = true
		if ms, err := strconv.ParseInt(strings.TrimSpace(string(b)), 10, 64); err == nil {
			al.lastBeat = time.UnixMilli(ms)
		} else if fi, err := os.Stat(al.beatFile); err == nil {
			al.lastBeat = fi.ModTime()
		}
	}
	al.beat()
}

func (al *Alerter) beat() {
	if err := writeAtomicMode(al.beatFile, []byte(strconv.FormatInt(database.NowMs(), 10)), 0o640); err != nil {
		slog.Warn("heartbeat not written: restarts after a crash cannot be told apart", "kind", "alert", "file", al.beatFile, "err", err)
	}
}

func (al *Alerter) heartbeat(ctx context.Context) {
	t := time.NewTicker(al.beatEvery)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			al.beat()
		}
	}
}

// stopped marks a clean shutdown: the next start is not a restart.
func (al *Alerter) stopped() { os.Remove(al.beatFile) }

// ---------- lifecycle alerts ----------

// started sends startup, or restart after an unclean stop. Integrations
// that want restart alerts get only that one; the rest get the startup
// alert, marked as following a crash.
func (al *Alerter) startedUp() {
	app := al.app
	host, _ := os.Hostname()
	details := [][2]string{{"Version", version}, {"Host", host}, {"Runs in", envText(app.env)}}
	names := make([]string, 0, len(app.addrs))
	for n := range app.addrs {
		names = append(names, n)
	}
	sort.Strings(names)
	for _, n := range names {
		details = append(details, [2]string{"Listener " + n, app.addrs[n]})
	}
	var warns []string
	for _, n := range app.notes {
		if n.Level != "info" {
			warns = append(warns, n.Level+": "+n.Message)
		}
	}
	if len(warns) > 0 {
		details = append(details, [2]string{"Deployment notes", strings.Join(warns[:min(len(warns), 5)], "\n")})
	}
	if al.unclean {
		down := "unknown"
		if !al.lastBeat.IsZero() {
			down = time.Since(al.lastBeat).Round(time.Second).String()
		}
		rd := append([][2]string{{"Down for about", down}, {"Last heartbeat", fmtWhen(al.lastBeat)}}, details...)
		if errs := al.lastErrors(); errs != "" {
			rd = append(rd, [2]string{"Last errors before it stopped", errs})
		}
		al.Emit(Alert{Type: AlertRestart, Title: "Restarted after an unclean stop",
			Summary: "fluid-agent started again after it stopped without shutting down (a crash, kill or power loss). It was down for about " + down + ".",
			Details: rd}, nil)
		al.Emit(Alert{Type: AlertStartup, Title: "Started (after an unclean stop)",
			Summary: "fluid-agent " + version + " is up; it had stopped without shutting down, about " + down + " before.",
			Details: rd}, func(in *Integration) bool { return in.wants(AlertRestart) })
	} else {
		al.Emit(Alert{Type: AlertStartup, Title: "Started", Summary: "fluid-agent " + version + " is up and every listener accepts connections.", Details: details}, nil)
	}
	al.started.Store(true)
	al.configChanged()
}

func envText(e hostEnv) string {
	switch {
	case e.Container != "":
		return e.Container + " container"
	case e.Systemd:
		return "host, systemd"
	}
	return "host"
}

func fmtWhen(t time.Time) string {
	if t.IsZero() {
		return "unknown"
	}
	return t.UTC().Format(time.RFC3339)
}

// lastErrors are the last warnings and errors logged before the previous run stopped.
func (al *Alerter) lastErrors() string {
	if al.lastBeat.IsZero() {
		return ""
	}
	rows, err := al.app.db.Query(`SELECT ts, level, msg FROM logs WHERE level IN ('WARN','ERROR') AND ts<=? ORDER BY ts DESC LIMIT 5`,
		al.lastBeat.Add(time.Minute).UnixMilli())
	if err != nil {
		return ""
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var ts int64
		var lvl, msg string
		if rows.Scan(&ts, &lvl, &msg) == nil {
			out = append(out, time.UnixMilli(ts).UTC().Format("15:04:05")+" "+lvl+" "+msg)
		}
	}
	return strings.Join(out, "\n")
}

// shutdown sends the shutdown alert at once, without the queue: the
// process is about to end. It waits at most timeout; what fails is queued
// and sent on the next start.
func (al *Alerter) shutdown(reason string, timeout time.Duration) {
	a := Alert{Type: AlertShutdown, Agent: al.AgentName(), At: time.Now().UTC(), Key: string(AlertShutdown),
		Title: "Shutting down", Summary: "fluid-agent received " + reason + " and is shutting down gracefully.",
		Details: [][2]string{{"Version", version}, {"Up for", time.Since(al.app.started).Round(time.Second).String()}}}
	info, _ := alertInfo(AlertShutdown)
	a.Severity = info.Severity
	if al.settings().Disabled {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	var wg sync.WaitGroup
	for _, in := range al.app.store.Integrations() {
		if !in.wants(AlertShutdown) {
			continue
		}
		wg.Add(1)
		go func(in *Integration) {
			defer wg.Done()
			if err := in.channel().Send(ctx, a); err != nil {
				al.insert(in.ID, a, "pending", 1, err.Error(), time.Time{})
				slog.Warn("shutdown alert not sent; it is sent on the next start", "kind", "alert", "integration", in.ID, "err", err)
				return
			}
			al.insert(in.ID, a, "sent", 1, "", time.Now())
			al.app.metrics.Inc("fluid_alerts_total", "integration", in.ID, "type", string(a.Type), "result", "sent")
			slog.Info("alert sent", "kind", "alert", "integration", in.ID, "channel", in.Type, "alert", a.Type, "title", a.Title)
		}(in)
	}
	wg.Wait()
}

// configChanged alerts on files that newly fail to load.
func (al *Alerter) configChanged() {
	errs := al.app.store.Errors()
	al.mu.Lock()
	var fresh [][2]string
	for f, e := range errs {
		if al.cfgErrs[f] != e {
			fresh = append(fresh, [2]string{f, e})
		}
	}
	for f := range al.cfgErrs {
		if _, ok := errs[f]; !ok {
			delete(al.cfgErrs, f)
		}
	}
	for _, fe := range fresh {
		al.cfgErrs[fe[0]] = fe[1]
	}
	al.mu.Unlock()
	for _, fe := range fresh {
		rel, err := filepath.Rel(al.app.cfg.DynamicDir, fe[0])
		if err != nil {
			rel = fe[0]
		}
		al.Emit(Alert{Type: AlertConfigError, Key: "config_error:" + rel, Title: "Config file invalid: " + rel,
			Summary: rel + " failed to load. The previous version stays in use until it is fixed.",
			Details: [][2]string{{"File", fe[0]}, {"Error", fe[1]}}}, nil)
	}
}

// deadLetter alerts on a delivery that gave up.
func (al *Alerter) deadLetter(d Delivery, errMsg string) {
	var waiting int
	al.app.db.QueryRow(`SELECT COUNT(*) FROM deliveries WHERE route=? AND status='dead'`, d.Route).Scan(&waiting)
	al.Emit(Alert{Type: AlertDeadLetters, Key: "dead_letters:" + d.Route, Title: "Delivery failed: " + d.Route,
		Summary: "A delivery on route " + d.Route + " gave up after " + strconv.Itoa(d.Attempts) + " attempt(s): its target stayed unreachable or refused it.",
		Details: [][2]string{{"Route", d.Route}, {"Target", d.Target}, {"Attempts", strconv.Itoa(d.Attempts)}, {"Last error", errMsg},
			{"Dead letters on this route", strconv.Itoa(waiting)},
			{"Retry", "the console's Deliveries page, or POST /api/deliveries/retry-dead?route=" + d.Route}}}, nil)
}

// ---------- health ----------

// monitor runs the self-checks every healthEvery and the integrations'
// connection checks every checkEvery, alerting on failures that persist
// and on recovery.
func (al *Alerter) monitor(ctx context.Context) {
	al.checkIntegrations(ctx)
	ht, ct := time.NewTicker(al.healthEvery), time.NewTicker(al.checkEvery)
	defer ht.Stop()
	defer ct.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ht.C:
			if !al.app.draining.Load() {
				al.selfCheck(ctx)
			}
		case <-ct.C:
			al.checkIntegrations(ctx)
		}
	}
}

func (al *Alerter) selfCheck(ctx context.Context) {
	rep := al.app.checkHealth(ctx)
	al.observe("database", "", rep.Database.OK, rep.Database.Error)
	for _, l := range rep.Listeners {
		e := l.Error
		if e == "" && !l.Ready {
			e = "live but not ready"
		}
		al.observe("listener "+l.Name, "", l.Live && l.Ready, e)
	}
}

// observe tracks one check; after failAfter failures in a row it alerts,
// and once it passes again it alerts the recovery. skipID is an
// integration that must not carry the alert (its own failure).
func (al *Alerter) observe(name, skipID string, ok bool, errMsg string) {
	al.mu.Lock()
	st := al.failing[name]
	if st == nil {
		st = &failState{}
		al.failing[name] = st
	}
	var alert *Alert
	switch {
	case !ok:
		if st.count == 0 {
			st.since = time.Now()
		}
		st.count++
		st.err = errMsg
		if st.count >= al.failAfter && !st.alerted {
			st.alerted = true
			alert = &Alert{Type: AlertHealth, Severity: SeverityCritical, Key: "health:" + name + ":down", Title: "Health check failing: " + name,
				Summary: name + " is failing: " + errMsg, Details: [][2]string{{"Check", name}, {"Error", errMsg}, {"Failing since", fmtWhen(st.since)}}}
		}
	case st.alerted:
		alert = &Alert{Type: AlertHealth, Severity: SeverityOK, Key: "health:" + name + ":up", Title: "Health check recovered: " + name,
			Summary: name + " is passing again.", Details: [][2]string{{"Check", name}, {"Was failing for", time.Since(st.since).Round(time.Second).String()}, {"Last error", st.err}}}
		*st = failState{}
	default:
		*st = failState{}
	}
	al.mu.Unlock()
	if alert != nil {
		var skip func(*Integration) bool
		if skipID != "" {
			skip = func(in *Integration) bool { return in.ID == skipID }
		}
		al.Emit(*alert, skip)
	}
}

// checkIntegrations checks every enabled integration's connection; a
// failing one is alerted through the others.
func (al *Alerter) checkIntegrations(ctx context.Context) {
	for _, in := range al.app.store.Integrations() {
		if in.Disabled {
			continue
		}
		h := al.runCheck(ctx, in)
		al.observe("integration "+in.ID, in.ID, h.OK, h.Error)
	}
}

// runCheck checks one integration's connection and caches the result.
func (al *Alerter) runCheck(ctx context.Context, in *Integration) IntegrationHealth {
	start := time.Now()
	steps := in.channel().Check(ctx)
	h := IntegrationHealth{ID: in.ID, Type: in.Type, OK: true, Checked: true, CheckedAt: time.Now().UTC(),
		Ms: time.Since(start).Milliseconds(), Steps: steps}
	for _, st := range steps {
		if !st.OK {
			h.OK, h.Error = false, st.Name+": "+st.Error
			break
		}
	}
	al.mu.Lock()
	al.checks[in.ID] = h
	al.mu.Unlock()
	al.app.metrics.Inc("fluid_integration_checks_total", "integration", in.ID, "result", map[bool]string{true: "ok", false: "error"}[h.OK])
	return h
}

// Health is every enabled integration's last check and delivery.
func (al *Alerter) Health() []IntegrationHealth {
	out := []IntegrationHealth{}
	al.mu.Lock()
	defer al.mu.Unlock()
	ids := []string{}
	for id, in := range al.app.store.Integrations() {
		if !in.Disabled {
			ids = append(ids, id)
		}
	}
	sort.Strings(ids)
	for _, id := range ids {
		in := al.app.store.Integration(id)
		h, ok := al.checks[id]
		if !ok {
			h = IntegrationHealth{ID: id, Type: in.Type, Error: "not checked yet"}
		}
		var sent sql.NullInt64
		al.app.db.QueryRow(`SELECT MAX(sent_at) FROM alerts WHERE channel=? AND status='sent'`, id).Scan(&sent)
		if sent.Valid {
			h.LastSentAt = time.UnixMilli(sent.Int64).UTC()
		}
		var lastErr sql.NullString
		al.app.db.QueryRow(`SELECT last_error FROM alerts WHERE channel=? AND last_error IS NOT NULL AND status IN ('pending','failed')
			ORDER BY id DESC LIMIT 1`, id).Scan(&lastErr)
		h.LastError = lastErr.String
		out = append(out, h)
	}
	return out
}

// ---------- history ----------

// AlertRecord is one queued or sent alert (GET /api/alerts/history).
type AlertRecord struct {
	ID          int64     `json:"id"`
	Integration string    `json:"integration"`
	Type        AlertType `json:"type"`
	Severity    Severity  `json:"severity"`
	Title       string    `json:"title"`
	Status      string    `json:"status"` // pending | sent | failed | dropped
	Attempts    int       `json:"attempts"`
	LastError   string    `json:"last_error,omitempty"`
	CreatedAt   time.Time `json:"created_at"`
	SentAt      time.Time `json:"sent_at,omitzero"`
}

func (al *Alerter) History(ctx context.Context, limit int) ([]AlertRecord, error) {
	rows, err := al.app.db.QueryContext(ctx, `SELECT id, channel, type, severity, title, status, attempts, last_error, created_at, sent_at
		FROM alerts ORDER BY id DESC LIMIT ?`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []AlertRecord{}
	for rows.Next() {
		var r AlertRecord
		var lastErr sql.NullString
		var created int64
		var sent sql.NullInt64
		if err := rows.Scan(&r.ID, &r.Integration, &r.Type, &r.Severity, &r.Title, &r.Status, &r.Attempts, &lastErr, &created, &sent); err != nil {
			return nil, err
		}
		r.LastError, r.CreatedAt = lastErr.String, time.UnixMilli(created).UTC()
		if sent.Valid {
			r.SentAt = time.UnixMilli(sent.Int64).UTC()
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// testAlert is what POST /api/integrations/{id}/test sends.
func (al *Alerter) testAlert(in *Integration, who string) Alert {
	return Alert{Type: AlertTest, Severity: SeverityInfo, Key: "test", Agent: al.AgentName(), At: time.Now().UTC(),
		Title: "Test alert", Summary: fmt.Sprintf("This is a test from integration %s, sent by %s. If you can read this, alerts from this agent reach you.", in.ID, who),
		Details: [][2]string{{"Integration", in.ID}, {"Type", in.Type}, {"Version", version}}}
}
