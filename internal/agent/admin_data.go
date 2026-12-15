package agent

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"io/fs"
	"net/http"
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

func (a *Admin) listEvents(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	since, err := parseTimeArg(q.Get("since"))
	if err != nil {
		errJSON(w, 400, err.Error())
		return
	}
	lp, err := eventListSpec.parse(q)
	if err != nil {
		errJSON(w, 400, err.Error())
		return
	}
	eq := EventQuery{Route: q.Get("route"), Source: q.Get("source"), Status: q.Get("status"), Text: q.Get("q"),
		Since: since, BeforeID: q.Get("before_id"), Limit: clampLimit(queryInt(r, "limit", 100), 100), List: lp}
	if q.Get("format") == "csv" {
		a.exportEvents(w, r, eq)
		return
	}
	evs, next, err := a.app.outbox.ListEvents(r.Context(), eq)
	if err != nil {
		errJSON(w, 500, err.Error())
		return
	}
	total, err := a.app.outbox.CountEvents(r.Context(), eq)
	if err != nil {
		errJSON(w, 500, err.Error())
		return
	}
	writeJSON(w, 200, pageJSON(evs, next, total, lp, eq.Limit))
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
	dq := DeliveryQuery{Route: q.Get("route"), Status: q.Get("status"), EventID: q.Get("event_id"),
		BeforeID: queryInt64(r, "before_id"), Limit: clampLimit(queryInt(r, "limit", 100), 100), List: lp}
	if q.Get("format") == "csv" {
		a.exportDeliveries(w, r, dq)
		return
	}
	ds, next, err := a.app.outbox.ListDeliveries(r.Context(), dq)
	if err != nil {
		errJSON(w, 500, err.Error())
		return
	}
	total, err := a.app.outbox.CountDeliveries(r.Context(), dq)
	if err != nil {
		errJSON(w, 500, err.Error())
		return
	}
	writeJSON(w, 200, pageJSON(ds, next, total, lp, dq.Limit))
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

func logQueryFrom(r *http.Request) (LogQuery, error) {
	q := r.URL.Query()
	lq := LogQuery{Direction: q.Get("direction"), Level: q.Get("level"), Client: q.Get("client"), Route: q.Get("route"),
		Host: q.Get("host"), SourceIP: q.Get("source_ip"), Status: q.Get("status"), Text: q.Get("q"),
		BeforeID: queryInt64(r, "before_id"), Limit: clampLimit(queryInt(r, "limit", 100), 100)}
	var err error
	if lq.List, err = logListSpec.parse(q); err != nil {
		return lq, err
	}
	for _, k := range q["kind"] {
		for _, v := range strings.Split(k, ",") {
			if v = strings.TrimSpace(v); v != "" {
				lq.Kinds = append(lq.Kinds, v)
			}
		}
	}
	if lq.Since, err = parseTimeArg(q.Get("since")); err != nil {
		return lq, err
	}
	if u := q.Get("until"); u != "" {
		if lq.Until, err = time.Parse(time.RFC3339, u); err != nil {
			return lq, fmt.Errorf("until must be RFC3339")
		}
	}
	return lq, nil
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
	rows, next, err := QueryLogs(r.Context(), a.app.db, lq)
	if err != nil {
		errJSON(w, 400, err.Error())
		return
	}
	total, err := CountLogs(r.Context(), a.app.db, lq)
	if err != nil {
		errJSON(w, 400, err.Error())
		return
	}
	writeJSON(w, 200, pageJSON(rows, next, total, lp(lq), lq.Limit))
}

func lp(q LogQuery) ListParams { return q.List }

// pageJSON is the list response: items plus what the UI needs to page.
func pageJSON[T any, C comparable](items []T, next C, total int64, p ListParams, limit int) map[string]any {
	sorts := p.Sorts
	if sorts == nil {
		sorts = []string{}
	}
	return map[string]any{"items": items, "next_before_id": next, "total": total,
		"offset": p.Offset, "limit": limit, "sort": sorts}
}

func (a *Admin) summaryLogs(w http.ResponseWriter, r *http.Request) {
	lq, err := logQueryFrom(r)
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
	writeJSON(w, 200, map[string]any{"by": by, "items": rows})
}

// ---------- live stream (Server-Sent Events) ----------

// stream sends live logs/events/deliveries. The UI reads it with fetch() so
// the token stays in the Authorization header (never in the URL).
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
		if t != "logs" && t != "events" && t != "deliveries" {
			errJSON(w, 400, "topics must be logs, events and/or deliveries")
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
