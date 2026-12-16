package agent

import (
	"cmp"
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"
)

// In-memory lists: webhooks, ingest rules, profiles, proxy clients, route
// access and the logs summary are held in memory (config files, or rows
// already grouped), and served with the same contract as the SQL lists
// (see listquery.go): q, f.<column>, sort, offset, limit, format=csv&tz.
// Both the console and the app use only this contract, so neither filters,
// sorts, pages or exports on its own.

// memCol is one column: its name, kind and value. text columns may also be
// lists (joined with ", " for filters and CSV).
type memCol[T any] struct {
	key  string
	kind colKind
	text func(*T) string
	num  func(*T) int64
	at   func(*T) time.Time
}

func textCol[T any](key string, f func(*T) string) memCol[T] {
	return memCol[T]{key: key, kind: colText, text: f}
}
func numCol[T any](key string, f func(*T) int64) memCol[T] {
	return memCol[T]{key: key, kind: colNum, num: f}
}
func timeCol[T any](key string, f func(*T) time.Time) memCol[T] {
	return memCol[T]{key: key, kind: colTime, at: f}
}

type memList[T any] struct {
	name        string // CSV file name: fluid-<name>-<time>.csv
	cols        []memCol[T]
	id          func(*T) string // the tiebreak, ascending
	defaultSort string          // e.g. "id:asc"
}

func (l memList[T]) col(key string) (memCol[T], bool) {
	for _, c := range l.cols {
		if c.key == key {
			return c, true
		}
	}
	return memCol[T]{}, false
}

// memQuery is a parsed request for an in-memory list.
type memQuery[T any] struct {
	keep   []func(*T) bool
	less   []func(a, b *T) int
	sorts  []string
	offset int
	limit  int
}

// parse reads the list parameters; filterPrefix is "f." except where a list
// filters its source rows with f. and its own rows with another prefix.
func (l memList[T]) parse(q url.Values, filterPrefix string) (memQuery[T], error) {
	var m memQuery[T]
	for key, vals := range q {
		name, ok := strings.CutPrefix(key, filterPrefix)
		if !ok {
			continue
		}
		c, ok := l.col(name)
		if !ok {
			return m, fmt.Errorf("cannot filter by %q", name)
		}
		for _, v := range vals {
			if v = strings.TrimSpace(v); v == "" {
				continue
			}
			p, err := c.filter(v)
			if err != nil {
				return m, fmt.Errorf("%s%s: %w", filterPrefix, name, err)
			}
			m.keep = append(m.keep, p)
		}
	}
	if s := strings.ToLower(strings.TrimSpace(q.Get("q"))); s != "" && filterPrefix == "f." {
		m.keep = append(m.keep, func(it *T) bool {
			for _, c := range l.cols {
				if c.kind == colText && strings.Contains(strings.ToLower(c.text(it)), s) {
					return true
				}
			}
			return false
		})
	}
	srt := q.Get("sort")
	if strings.TrimSpace(srt) == "" {
		srt = l.defaultSort
	}
	for _, part := range strings.Split(srt, ",") {
		if part = strings.TrimSpace(part); part == "" {
			continue
		}
		name, dir, _ := strings.Cut(part, ":")
		c, ok := l.col(name)
		if !ok {
			return m, fmt.Errorf("cannot sort by %q", name)
		}
		switch dir = strings.ToLower(dir); dir {
		case "", "asc":
			dir = "asc"
		case "desc":
		default:
			return m, fmt.Errorf("sort direction must be asc or desc")
		}
		sign := 1
		if dir == "desc" {
			sign = -1
		}
		m.less = append(m.less, func(a, b *T) int { return sign * c.compare(a, b) })
		if q.Get("sort") != "" {
			m.sorts = append(m.sorts, name+":"+dir)
		}
	}
	if o := q.Get("offset"); o != "" {
		n, err := strconv.Atoi(o)
		if err != nil || n < 0 {
			return m, fmt.Errorf("offset must be a non-negative number")
		}
		m.offset = n
	}
	m.limit = clampLimit(atoiOr(q.Get("limit"), 0), 100)
	return m, nil
}

func atoiOr(s string, def int) int {
	if n, err := strconv.Atoi(s); err == nil {
		return n
	}
	return def
}

func (c memCol[T]) filter(v string) (func(*T) bool, error) {
	switch c.kind {
	case colNum:
		f, err := parseNumFilter(v)
		if err != nil {
			return nil, err
		}
		return func(it *T) bool { return f.match(c.num(it)) }, nil
	case colTime:
		f, err := parseTimeFilter(v)
		if err != nil {
			return nil, err
		}
		return func(it *T) bool { return f.match(c.at(it)) }, nil
	}
	if exact, ok := strings.CutPrefix(v, "="); ok {
		return func(it *T) bool { return c.text(it) == exact }, nil
	}
	v = strings.ToLower(v)
	return func(it *T) bool { return strings.Contains(strings.ToLower(c.text(it)), v) }, nil
}

func (c memCol[T]) compare(a, b *T) int {
	switch c.kind {
	case colNum:
		return cmp.Compare(c.num(a), c.num(b))
	case colTime:
		return c.at(a).Compare(c.at(b))
	}
	return cmp.Compare(strings.ToLower(c.text(a)), strings.ToLower(c.text(b)))
}

// apply filters and sorts every item; the caller pages.
func (l memList[T]) apply(items []*T, m memQuery[T]) []*T {
	out := make([]*T, 0, len(items))
next:
	for _, it := range items {
		for _, k := range m.keep {
			if !k(it) {
				continue next
			}
		}
		out = append(out, it)
	}
	slices.SortStableFunc(out, func(a, b *T) int {
		for _, f := range m.less {
			if r := f(a, b); r != 0 {
				return r
			}
		}
		return cmp.Compare(l.id(a), l.id(b))
	})
	return out
}

// serve answers a list request: a page as JSON, or every match as CSV.
func (l memList[T]) serve(w http.ResponseWriter, r *http.Request, items []*T) {
	m, err := l.parse(r.URL.Query(), "f.")
	if err != nil {
		errJSON(w, 400, err.Error())
		return
	}
	l.write(w, r, l.apply(items, m), m)
}

func (l memList[T]) write(w http.ResponseWriter, r *http.Request, rows []*T, m memQuery[T]) {
	if r.URL.Query().Get("format") == "csv" {
		keys := make([]string, len(l.cols))
		for i, c := range l.cols {
			keys[i] = c.key
		}
		c, err := startCSV(w, r, l.name, keys)
		if err != nil {
			errJSON(w, 400, err.Error())
			return
		}
		n := 0
		for _, it := range rows {
			if n >= exportMax {
				break
			}
			rec := make([]string, len(l.cols))
			for i, col := range l.cols {
				switch col.kind {
				case colNum:
					rec[i] = num(col.num(it))
				case colTime:
					rec[i] = c.time(col.at(it))
				default:
					rec[i] = c.text(col.text(it))
				}
			}
			c.w.Write(rec)
			n++
		}
		c.done(w, n)
		return
	}
	total := len(rows)
	page := rows[min(m.offset, total):min(m.offset+m.limit, total)]
	writeJSON(w, 200, listPage(page, int64(total), m.offset, m.limit, m.sorts))
}

// listPage is every list's JSON answer.
func listPage[T any](items []T, total int64, offset, limit int, sorts []string) map[string]any {
	if items == nil {
		items = []T{}
	}
	if sorts == nil {
		sorts = []string{}
	}
	return map[string]any{"items": items, "total": total, "offset": offset, "limit": limit, "sort": sorts}
}

// ---------- columns shared by webhooks and ingest rules ----------

// sendersText: who may call a route, as the lists show it.
func sendersText(o *RouteOptions) string {
	if l := o.allowedIPs(); len(l) > 0 {
		return strings.Join(l, ", ")
	}
	return "private only (default)"
}

// authText: the inbound checks a route has ("token, hmac" or "none").
func authText(o *RouteOptions) string {
	var p []string
	if a := o.Auth; a != nil {
		if a.Token != nil {
			p = append(p, "token")
		}
		if a.Basic != nil {
			p = append(p, "basic")
		}
		if a.HMAC != nil {
			p = append(p, "hmac")
		}
	}
	if len(p) == 0 {
		return "none"
	}
	return strings.Join(p, ", ")
}

func activeText(disabled bool) string {
	if disabled {
		return "disabled"
	}
	return "active"
}

func orText(l []string, empty string) string {
	if len(l) == 0 {
		return empty
	}
	return strings.Join(l, ", ")
}
