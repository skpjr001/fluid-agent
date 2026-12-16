package agent

import (
	"fmt"
	"net/url"
	"strconv"
	"strings"
	"time"
)

// Server-side paging, per-column filters and multi-column sorting for the
// events, deliveries and logs lists.
//
//	f.<column>=<value>   filter (several columns combine with AND)
//	                     text:   case-insensitive "contains"; "=exact" for exact
//	                     number: 500 | 5xx | >=400 | <100 | 200-299
//	                     time:   RFC3339 or local "2026-11-17T10:00" range "a..b", or ">=a" / "<b"
//	sort=col:desc,col2:asc
//	offset=0&limit=50
//
// Columns are whitelisted per list, so user input never becomes SQL.

type colKind int

const (
	colText colKind = iota
	colNum
	colTime // stored as unix milliseconds
)

type colSpec struct {
	sql  string
	kind colKind
}

type listSpec struct {
	cols        map[string]colSpec
	defaultSort string // SQL ORDER BY when no sort is given
	tiebreak    string // appended so paging is stable, e.g. "id DESC"
}

// ListParams is what a request asks for beyond the list's own filters.
type ListParams struct {
	Conds  []string
	Args   []any
	Order  string // SQL ORDER BY clause (validated)
	Offset int
	Sorts  []string // normalized "col:dir" for echoing back
}

const maxPageSize = 500

func (s listSpec) parse(q url.Values) (ListParams, error) {
	var p ListParams
	for key, vals := range q {
		col, ok := strings.CutPrefix(key, "f.")
		if !ok {
			continue
		}
		spec, ok := s.cols[col]
		if !ok {
			return p, fmt.Errorf("cannot filter by %q", col)
		}
		for _, v := range vals {
			if v = strings.TrimSpace(v); v == "" {
				continue
			}
			c, a, err := filterCond(spec, v)
			if err != nil {
				return p, fmt.Errorf("f.%s: %w", col, err)
			}
			p.Conds, p.Args = append(p.Conds, c), append(p.Args, a...)
		}
	}
	var order []string
	for _, part := range strings.Split(q.Get("sort"), ",") {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		col, dir, _ := strings.Cut(part, ":")
		spec, ok := s.cols[col]
		if !ok {
			return p, fmt.Errorf("cannot sort by %q", col)
		}
		switch dir = strings.ToLower(dir); dir {
		case "", "asc":
			dir = "asc"
		case "desc":
		default:
			return p, fmt.Errorf("sort direction must be asc or desc")
		}
		order = append(order, spec.sql+" "+strings.ToUpper(dir))
		p.Sorts = append(p.Sorts, col+":"+dir)
	}
	if len(order) == 0 {
		p.Order = s.defaultSort
	} else {
		p.Order = strings.Join(append(order, s.tiebreak), ", ")
	}
	if o := q.Get("offset"); o != "" {
		n, err := strconv.Atoi(o)
		if err != nil || n < 0 {
			return p, fmt.Errorf("offset must be a non-negative number")
		}
		p.Offset = n
	}
	return p, nil
}

var likeEscaper = strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)

func filterCond(c colSpec, v string) (string, []any, error) {
	switch c.kind {
	case colText:
		if exact, ok := strings.CutPrefix(v, "="); ok {
			return c.sql + " = ?", []any{exact}, nil
		}
		return "LOWER(COALESCE(" + c.sql + `,'')) LIKE ? ESCAPE '\'`, []any{"%" + strings.ToLower(likeEscaper.Replace(v)) + "%"}, nil
	case colNum:
		return numCond(c.sql, v)
	default:
		return timeCond(c.sql, v)
	}
}

// numFilter is a parsed number filter: 500 | 5xx | >=400 | <100 | 200-299.
// Every bound is inclusive except the comparison operators' own.
type numFilter struct {
	op   string // = >= <= > < between
	a, b int64
}

func parseNumFilter(v string) (numFilter, error) {
	v = strings.ReplaceAll(v, " ", "")
	bad := fmt.Errorf("%q: use a number, 5xx, >=400, <100 or 200-299", v)
	if len(v) == 3 && strings.HasSuffix(strings.ToLower(v), "xx") && v[0] >= '1' && v[0] <= '9' {
		lo := int64(v[0]-'0') * 100
		return numFilter{"between", lo, lo + 99}, nil
	}
	for _, op := range []string{">=", "<=", ">", "<", "="} {
		if rest, ok := strings.CutPrefix(v, op); ok {
			n, err := strconv.ParseInt(rest, 10, 64)
			if err != nil {
				return numFilter{}, bad
			}
			return numFilter{op, n, 0}, nil
		}
	}
	if a, b, ok := strings.Cut(v, "-"); ok && a != "" {
		lo, err1 := strconv.ParseInt(a, 10, 64)
		hi, err2 := strconv.ParseInt(b, 10, 64)
		if err1 != nil || err2 != nil {
			return numFilter{}, bad
		}
		return numFilter{"between", lo, hi}, nil
	}
	n, err := strconv.ParseInt(v, 10, 64)
	if err != nil {
		return numFilter{}, bad
	}
	return numFilter{"=", n, 0}, nil
}

func (f numFilter) sql(col string) (string, []any) {
	if f.op == "between" {
		return col + " BETWEEN ? AND ?", []any{f.a, f.b}
	}
	return col + " " + f.op + " ?", []any{f.a}
}

func (f numFilter) match(n int64) bool {
	switch f.op {
	case "between":
		return n >= f.a && n <= f.b
	case ">=":
		return n >= f.a
	case "<=":
		return n <= f.a
	case ">":
		return n > f.a
	case "<":
		return n < f.a
	}
	return n == f.a
}

func numCond(col, v string) (string, []any, error) {
	f, err := parseNumFilter(v)
	if err != nil {
		return "", nil, err
	}
	c, a := f.sql(col)
	return c, a, nil
}

// parseInstant accepts RFC3339 (the UI sends local times converted to UTC)
// or a relative duration like "1h" meaning "that long ago".
func parseInstant(s string) (time.Time, error) {
	if t, err := time.Parse(time.RFC3339, s); err == nil {
		return t, nil
	}
	if t, err := parseTimeArg(s); err == nil && !t.IsZero() {
		return t, nil
	}
	return time.Time{}, fmt.Errorf("%q: use RFC3339 (2026-11-17T10:00:00Z) or a duration like 1h", s)
}

// timeFilter is a parsed time filter: "a..b" (from a, before b; either may
// be empty), ">=a", "<=a", ">a", "<a", or a bare instant meaning ">=a".
type timeFilter []timeBound

type timeBound struct {
	op string
	t  time.Time
}

func parseTimeFilter(v string) (timeFilter, error) {
	if a, b, ok := strings.Cut(v, ".."); ok {
		var f timeFilter
		if a != "" {
			t, err := parseInstant(a)
			if err != nil {
				return nil, err
			}
			f = append(f, timeBound{">=", t})
		}
		if b != "" {
			t, err := parseInstant(b)
			if err != nil {
				return nil, err
			}
			f = append(f, timeBound{"<", t})
		}
		return f, nil
	}
	for _, op := range []string{">=", "<=", ">", "<"} {
		if rest, ok := strings.CutPrefix(v, op); ok {
			t, err := parseInstant(rest)
			if err != nil {
				return nil, err
			}
			return timeFilter{{op, t}}, nil
		}
	}
	t, err := parseInstant(v)
	if err != nil {
		return nil, err
	}
	return timeFilter{{">=", t}}, nil
}

func (f timeFilter) sql(col string) (string, []any) {
	if len(f) == 0 {
		return "1=1", nil
	}
	conds, args := make([]string, len(f)), make([]any, len(f))
	for i, b := range f {
		conds[i], args[i] = col+" "+b.op+" ?", b.t.UnixMilli()
	}
	return strings.Join(conds, " AND "), args
}

// match: a zero time (never set) matches no bound.
func (f timeFilter) match(t time.Time) bool {
	if len(f) > 0 && t.IsZero() {
		return false
	}
	ms := t.UnixMilli()
	for _, b := range f {
		n := numFilter{b.op, b.t.UnixMilli(), 0}
		if !n.match(ms) {
			return false
		}
	}
	return true
}

func timeCond(col, v string) (string, []any, error) {
	f, err := parseTimeFilter(v)
	if err != nil {
		return "", nil, err
	}
	c, a := f.sql(col)
	return c, a, nil
}

// ---------- the three lists ----------

var eventListSpec = listSpec{
	cols: map[string]colSpec{
		"id": {"e.id", colText}, "ts": {"e.ts", colTime}, "source": {"e.source", colText}, "route": {"e.route", colText},
		"vendor": {"e.vendor", colText}, "event_type": {"e.event_type", colText}, "method": {"e.method", colText},
		"path": {"e.path", colText}, "source_ip": {"e.source_ip", colText}, "body_size": {"e.body_size", colNum},
		"status": {eventStatusSQL, colText},
	},
	defaultSort: "e.id DESC", tiebreak: "e.id DESC",
}

var deliveryListSpec = listSpec{
	cols: map[string]colSpec{
		"id": {"id", colNum}, "event_id": {"event_id", colText}, "route": {"route", colText}, "target": {"target", colText},
		"mode": {"mode", colText}, "status": {"status", colText}, "attempts": {"attempts", colNum},
		"last_status": {"last_status", colNum}, "last_error": {"last_error", colText}, "duration_ms": {"duration_ms", colNum},
		"next_at": {"next_at", colTime}, "created_at": {"created_at", colTime}, "updated_at": {"updated_at", colTime},
	},
	defaultSort: "id DESC", tiebreak: "id DESC",
}

var logListSpec = listSpec{
	cols: map[string]colSpec{
		"id": {"id", colNum}, "ts": {"ts", colTime}, "level": {"level", colText}, "kind": {"kind", colText},
		"direction": {"direction", colText}, "msg": {"msg", colText}, "client": {"client", colText},
		"method": {"method", colText}, "host": {"host", colText}, "url": {"url", colText}, "status": {"status", colNum},
		"bytes_in": {"bytes_in", colNum}, "bytes_out": {"bytes_out", colNum}, "duration_ms": {"duration_ms", colNum},
		"source_ip": {"source_ip", colText}, "route": {"route", colText}, "trace_id": {"trace_id", colText},
	},
	defaultSort: "id DESC", tiebreak: "id DESC",
}

func clampLimit(n, def int) int {
	if n <= 0 {
		return def
	}
	return min(n, maxPageSize)
}
