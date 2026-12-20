package agent

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"io/fs"
	"math"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/skpjr001/fluid-agent/internal/config"
)

func queryInt(r *http.Request, k string, def int) int {
	if n, err := strconv.Atoi(r.URL.Query().Get(k)); err == nil {
		return n
	}
	return def
}

func queryInt64(r *http.Request, k string) int64 {
	n, _ := strconv.ParseInt(r.URL.Query().Get(k), 10, 64)
	return n
}

// ---------- events & deliveries ----------

// Every list takes the same parameters (listquery.go): q, f.<column>, sort,
// offset, limit and format=csv&tz; logs also take level (the minimum).

func listLimit(r *http.Request) int { return clampLimit(queryInt(r, "limit", 100), 100) }

func (a *Admin) listEvents(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	lp, err := eventListSpec.parse(q)
	if err != nil {
		errJSON(w, 400, err.Error())
		return
	}
	eq := EventQuery{Text: q.Get("q"), Limit: listLimit(r), List: lp}
	if q.Get("format") == "csv" {
		a.exportEvents(w, r, eq)
		return
	}
	evs, _, err := a.app.outbox.ListEvents(r.Context(), eq)
	if err != nil {
		errJSON(w, 500, err.Error())
		return
	}
	total, err := a.app.outbox.CountEvents(r.Context(), eq)
	if err != nil {
		errJSON(w, 500, err.Error())
		return
	}
	writeJSON(w, 200, listPage(evs, total, lp.Offset, eq.Limit, lp.Sorts))
}

func (a *Admin) getEvent(w http.ResponseWriter, r *http.Request) {
	ev, err := a.app.outbox.GetEvent(r.Context(), r.PathValue("id"))
	if errors.Is(err, sql.ErrNoRows) {
		errJSON(w, 404, "not found")
		return
	}
	if err != nil {
		errJSON(w, 500, err.Error())
		return
	}
	writeJSON(w, 200, ev)
}

func (a *Admin) listDeliveries(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	lp, err := deliveryListSpec.parse(q)
	if err != nil {
		errJSON(w, 400, err.Error())
		return
	}
	dq := DeliveryQuery{Limit: listLimit(r), List: lp}
	if q.Get("format") == "csv" {
		a.exportDeliveries(w, r, dq)
		return
	}
	ds, _, err := a.app.outbox.ListDeliveries(r.Context(), dq)
	if err != nil {
		errJSON(w, 500, err.Error())
		return
	}
	total, err := a.app.outbox.CountDeliveries(r.Context(), dq)
	if err != nil {
		errJSON(w, 500, err.Error())
		return
	}
	writeJSON(w, 200, listPage(ds, total, lp.Offset, dq.Limit, lp.Sorts))
}

func (a *Admin) retryDelivery(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		errJSON(w, 400, "bad id")
		return
	}
	if err := a.app.outbox.Retry(r.Context(), id); err != nil {
		errJSON(w, 409, err.Error())
		return
	}
	writeJSON(w, 202, map[string]any{"queued": id})
}

func (a *Admin) retryDead(w http.ResponseWriter, r *http.Request) {
	n, err := a.app.outbox.RetryDead(r.Context(), r.URL.Query().Get("route"))
	if err != nil {
		errJSON(w, 500, err.Error())
		return
	}
	writeJSON(w, 202, map[string]any{"queued": n})
}

// ---------- logs ----------

func logQueryFrom(r *http.Request) (LogQuery, error) { return logQueryOf(r.URL.Query(), listLimit(r)) }

func logQueryOf(q url.Values, limit int) (LogQuery, error) {
	lq := LogQuery{Level: q.Get("level"), Text: q.Get("q"), Limit: limit}
	if lq.Level != "" && !slices.Contains(levelOrder, lq.Level) {
		return lq, fmt.Errorf("level must be debug, info, warn or error")
	}
	var err error
	lq.List, err = logListSpec.parse(q)
	return lq, err
}

func (a *Admin) listLogs(w http.ResponseWriter, r *http.Request) {
	lq, err := logQueryFrom(r)
	if err != nil {
		errJSON(w, 400, err.Error())
		return
	}
	if r.URL.Query().Get("format") == "csv" {
		lq.List.Offset = 0
		a.exportLogs(w, r, lq)
		return
	}
	rows, _, err := QueryLogs(r.Context(), a.app.db, lq)
	if err != nil {
		errJSON(w, 400, err.Error())
		return
	}
	total, err := CountLogs(r.Context(), a.app.db, lq)
	if err != nil {
		errJSON(w, 400, err.Error())
		return
	}
	writeJSON(w, 200, listPage(rows, total, lq.List.Offset, lq.Limit, lq.List.Sorts))
}

// summaryList: the summary's own rows. f.<column> filters the log rows that
// are grouped (as in the logs list); h.<column> filters the groups.
var summaryList = memList[SummaryRow]{name: "logs-summary", id: func(s *SummaryRow) string { return s.Key }, defaultSort: "count:desc", cols: []memCol[SummaryRow]{
	textCol("key", func(s *SummaryRow) string { return s.Key }),
	numCol("count", func(s *SummaryRow) int64 { return s.Count }),
	numCol("errors", func(s *SummaryRow) int64 { return s.Errors }),
	numCol("avg_ms", func(s *SummaryRow) int64 { return int64(math.Round(s.AvgMs)) }),
	numCol("bytes_out", func(s *SummaryRow) int64 { return s.BytesOut }),
	timeCol("last_seen", func(s *SummaryRow) time.Time { return s.LastSeen }),
}}

func (a *Admin) summaryLogs(w http.ResponseWriter, r *http.Request) {
	// q, level and f. pick the log rows; sort, offset, limit and h. the groups
	rowsQ := url.Values{}
	for k, v := range r.URL.Query() {
		if k == "q" || k == "level" || strings.HasPrefix(k, "f.") {
			rowsQ[k] = v
		}
	}
	lq, err := logQueryOf(rowsQ, 0)
	if err != nil {
		errJSON(w, 400, err.Error())
		return
	}
	m, err := summaryList.parse(r.URL.Query(), "h.")
	if err != nil {
		errJSON(w, 400, err.Error())
		return
	}
	by := r.URL.Query().Get("by")
	if by == "" {
		by = "kind"
	}
	rows, err := SummarizeLogs(r.Context(), a.app.db, lq, by)
	if err != nil {
		errJSON(w, 400, err.Error())
		return
	}
	ptrs := make([]*SummaryRow, len(rows))
	for i := range rows {
		ptrs[i] = &rows[i]
	}
	summaryList.write(w, r, summaryList.apply(ptrs, m), m)
}

// ---------- live stream (Server-Sent Events) ----------

// stream sends live logs/events/deliveries, and with topic health the
// whole health report at once and every streamHealthEvery. The UI reads it
// with fetch() so the token stays in the Authorization header (never in the
// URL).
func (a *Admin) stream(w http.ResponseWriter, r *http.Request) {
	fl, ok := w.(http.Flusher)
	if !ok {
		errJSON(w, 500, "streaming unsupported")
		return
	}
	topics := strings.Split(r.URL.Query().Get("topics"), ",")
	if r.URL.Query().Get("topics") == "" {
		topics = []string{"logs", "events", "deliveries"}
	}
	type msg struct {
		topic string
		v     any
	}
	merged := make(chan msg, 256)
	for _, t := range topics {
		if t == "health" {
			go a.streamHealth(r.Context(), func(rep HealthReport) bool {
				select {
				case merged <- msg{"health", rep}:
					return true
				case <-r.Context().Done():
					return false
				}
			})
			continue
		}
		if t != "logs" && t != "events" && t != "deliveries" {
			errJSON(w, 400, "topics must be logs, events, deliveries and/or health")
			return
		}
		ch, cancel := a.app.hub.Subscribe(t)
		defer cancel()
		go func(t string, ch <-chan any) {
			for {
				select {
				case v := <-ch:
					select {
					case merged <- msg{t, v}:
					default:
					}
				case <-r.Context().Done():
					return
				}
			}
		}(t, ch)
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("X-Accel-Buffering", "no")
	w.WriteHeader(200)
	fmt.Fprint(w, ": connected\n\n")
	fl.Flush()
	ping := time.NewTicker(15 * time.Second)
	defer ping.Stop()
	for {
		select {
		case <-r.Context().Done():
			return
		case <-a.app.hub.Done(): // agent shutting down: end the stream so Shutdown is not held up
			return
		case <-ping.C:
			fmt.Fprint(w, ": ping\n\n")
			fl.Flush()
		case m := <-merged:
			b, _ := json.Marshal(m.v)
			fmt.Fprintf(w, "event: %s\ndata: %s\n\n", m.topic, b)
			fl.Flush()
		}
	}
}

// streamHealth sends the health report at once, then every
// streamHealthEvery, until the stream ends.
func (a *Admin) streamHealth(ctx context.Context, send func(HealthReport) bool) {
	t := time.NewTicker(streamHealthEvery)
	defer t.Stop()
	for {
		if !send(a.app.sharedHealth(ctx)) {
			return
		}
		select {
		case <-t.C:
		case <-ctx.Done():
			return
		}
	}
}

// ---------- UI ----------

// uiBase returns the external path prefix of the console when it is known:
// admin_base_path, or X-Forwarded-Prefix from the reverse proxy that
// stripped it (Traefik StripPrefix, nginx/Envoy configs that set it).
//
// The header is honoured from any peer: it only changes the links in the
// index page sent back to that same request, it must be a plain path
// ([A-Za-z0-9._~-] segments) and the page is served no-store, so it cannot
// reach anyone else or point outside this origin.
func (a *Admin) uiBase(r *http.Request) string {
	if a.app.cfg.AdminBasePath != "" {
		return a.app.cfg.AdminBasePath
	}
	if b, err := config.NormalizeBasePath(r.Header.Get("X-Forwarded-Prefix")); err == nil {
		return b
	}
	return ""
}

// relativeRoot is the way back from the request path to the console root as
// a relative URL: "." for /, /logs; ".." for /logs/1; "../.." for /a/b/c.
// Links built on it work under any prefix a reverse proxy stripped without
// saying so.
func relativeRoot(path string) string {
	n := strings.Count(path, "/") - 1
	if n <= 0 {
		return "."
	}
	return strings.TrimSuffix(strings.Repeat("../", n), "/")
}

// uiHandler serves the embedded single-page UI with strict security headers.
// index.html gets the external base path so links and API calls work when
// the console is mounted under a path.
func (a *Admin) uiHandler(ui fs.FS) http.Handler {
	files := http.FileServer(http.FS(ui))
	index, _ := fs.ReadFile(ui, "index.html")
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Content-Security-Policy", "default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("Cache-Control", "no-cache") // embedded files have no mtime; always revalidate after upgrades
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		name := strings.TrimPrefix(r.URL.Path, "/")
		if fi, err := fs.Stat(ui, name); name != "" && name != "index.html" && err == nil && !fi.IsDir() {
			files.ServeHTTP(w, r)
			return
		}
		// "/" and client-side routes get index.html with the base path filled
		// in. Unknown base: relative asset links, plus the path this server
		// saw, from which app.js works out the prefix in front of it.
		base := a.uiBase(r)
		assets := base
		if base == "" {
			assets = relativeRoot(r.URL.Path)
		}
		page := bytes.ReplaceAll(index, []byte("{{BASE}}"), []byte(html.EscapeString(base)))
		page = bytes.ReplaceAll(page, []byte("{{ASSETS}}"), []byte(html.EscapeString(assets)))
		page = bytes.ReplaceAll(page, []byte("{{PATH}}"), []byte(html.EscapeString(r.URL.EscapedPath())))
		h.Set("Content-Type", "text/html; charset=utf-8")
		h.Set("Cache-Control", "no-store") // the links depend on this request's path and headers
		w.Write(page)
	})
}
