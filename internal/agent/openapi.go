package agent

import (
	"encoding/json"
	"io/fs"
	"net/http"
	"reflect"
	"sort"
	"strings"
	"time"
	"unicode"

	"github.com/skpjr001/fluid-agent/internal/config"
	"github.com/skpjr001/fluid-agent/schema"
	"github.com/skpjr001/fluid-agent/ui"
)

// ---------- API docs: OpenAPI 3.1 and Swagger UI (development only) ----------
//
// The document is built from the routes the admin API registers (a.routes)
// and apiDocs below; TestOpenAPICoversEveryRoute fails when a route has no
// docs or docs name a route that is gone. Resource bodies are the JSON
// Schemas in schema/ (the same files editors validate with); other bodies
// are derived from the Go types the handlers read and write, so they follow
// the code. Served only with FLUID_ENV=development: GET /api/openapi.json and
// Swagger UI at /api/docs/.

// apiRoute is one registered route: "GET /api/status", editor-only or not.
type apiRoute struct {
	Pattern string
	Editor  bool
	Public  bool // no token needed
}

// opDoc describes one operation.
type opDoc struct {
	Tag     string
	Summary string
	Desc    string
	Body    any      // request body: a schema file name ("webhook") or a Go value whose type is the shape
	Resp    any      // 2xx response: the same, or nil for a generic object
	Status  int      // success status, default 200
	Query   []string // names in queryParams
	Text    string   // a non-JSON response type (text/csv, text/event-stream, text/plain)
}

// Shapes that only exist inline in handlers.
type (
	apiError struct {
		Error string `json:"error"`
	}
	ipTest struct {
		IP string `json:"ip"`
	}
	clientCreate struct {
		Name     string `json:"name"`
		Disabled bool   `json:"disabled,omitempty"`
	}
	clientPatch struct {
		Disabled *bool `json:"disabled"`
	}
	queued struct {
		Queued any `json:"queued"`
	}
	reloaded struct {
		Reloaded bool              `json:"reloaded"`
		Errors   map[string]string `json:"errors"`
	}
	testBody struct {
		To     string          `json:"to,omitempty"`
		Config json.RawMessage `json:"config,omitempty"`
	}
	testResult struct {
		OK    bool   `json:"ok"`
		Steps []Step `json:"steps"`
	}
	typesView struct {
		Types  []ChannelType `json:"types"`
		Alerts []AlertInfo   `json:"alerts"`
	}
	historyView struct {
		Items []AlertRecord `json:"items"`
	}
)

// queryParams are the query parameters operations share.
var queryParams = map[string]map[string]any{
	"f":       {"name": "f.{column}", "in": "query", "description": "Filter by a column (several combine with AND). Text: contains, or =exact. Numbers: 500, 5xx, >=400, 200-299. Times: RFC 3339 or local, a..b, >=a, <b.", "schema": map[string]any{"type": "string"}},
	"sort":    {"name": "sort", "in": "query", "description": "Columns to sort by: col:desc,col2:asc.", "schema": map[string]any{"type": "string"}},
	"limit":   {"name": "limit", "in": "query", "description": "Page size (at most 500).", "schema": map[string]any{"type": "integer", "minimum": 1, "maximum": 500}},
	"offset":  {"name": "offset", "in": "query", "schema": map[string]any{"type": "integer", "minimum": 0}},
	"q":       {"name": "q", "in": "query", "description": "Free-text search.", "schema": map[string]any{"type": "string"}},
	"format":  {"name": "format", "in": "query", "description": "csv: the whole filtered list as CSV.", "schema": map[string]any{"type": "string", "enum": []string{"csv"}}},
	"dry_run": {"name": "dry_run", "in": "query", "description": "Validate only: run every check a save runs and write nothing. Answers {\"valid\": true, \"config\": …}.", "allowEmptyValue": true, "schema": map[string]any{"type": "boolean"}},
	"level":   {"name": "level", "in": "query", "description": "Minimum level: debug, info, warn or error.", "schema": map[string]any{"type": "string"}},
	"by":      {"name": "by", "in": "query", "description": "Group by this column (default kind).", "schema": map[string]any{"type": "string"}},
	"route":   {"name": "route", "in": "query", "description": "Only this webhook or ingest rule.", "schema": map[string]any{"type": "string"}},
	"topics":  {"name": "topics", "in": "query", "description": "Comma-separated: logs, events, deliveries, health. Default logs,events,deliveries. health sends the /api/health report at once, then every 10s.", "schema": map[string]any{"type": "string"}},
	"hlimit":  {"name": "limit", "in": "query", "description": "How many (default 50).", "schema": map[string]any{"type": "integer"}},
}

var listQuery = []string{"f", "sort", "limit", "offset", "q", "format"}

// crudDocs names the file resources registerCRUD serves.
var crudDocs = map[string]struct{ Tag, One, A, Schema string }{
	"webhooks":     {"Webhooks", "webhook", "a", "webhook"},
	"profiles":     {"Forward profiles", "profile", "a", "profile"},
	"ingest":       {"Ingest rules", "ingest rule", "an", "ingest"},
	"integrations": {"Alerts & integrations", "integration", "an", "integration"},
}

func crudDoc(pattern string) (opDoc, bool) {
	method, path, _ := strings.Cut(pattern, " ")
	rest, ok := strings.CutPrefix(path, "/api/")
	if !ok {
		return opDoc{}, false
	}
	name, id, _ := strings.Cut(rest, "/")
	c, ok := crudDocs[name]
	if !ok || (id != "" && id != "{id}") {
		return opDoc{}, false
	}
	switch {
	case method == "GET" && id == "":
		return opDoc{Tag: c.Tag, Summary: "List " + c.One + "s", Desc: "Secrets are masked (********). Viewers also see masked headers.", Resp: page(c.Schema), Query: listQuery}, true
	case method == "GET":
		return opDoc{Tag: c.Tag, Summary: "Get one " + c.One, Resp: c.Schema}, true
	case method == "POST":
		return opDoc{Tag: c.Tag, Summary: "Create " + c.A + " " + c.One, Desc: "Writes a JSON file to the dynamic directory. With ?dry_run, validates only.", Body: c.Schema, Resp: c.Schema, Status: 201, Query: []string{"dry_run"}}, true
	case method == "PUT":
		return opDoc{Tag: c.Tag, Summary: "Replace " + c.A + " " + c.One, Desc: "Send a secret back as ******** to keep the stored value.", Body: c.Schema, Resp: c.Schema, Query: []string{"dry_run"}}, true
	case method == "PATCH":
		return opDoc{Tag: c.Tag, Summary: "Change some fields of " + c.A + " " + c.One, Desc: "JSON merge patch: only the fields sent change.", Body: "object", Resp: c.Schema, Query: []string{"dry_run"}}, true
	case method == "DELETE":
		return opDoc{Tag: c.Tag, Summary: "Delete " + c.A + " " + c.One, Desc: "Removes its file.", Status: 204}, true
	}
	return opDoc{}, false
}

// page marks a list of `item` (a schema name or a Go value).
type pageOf struct{ item any }

func page(item any) pageOf { return pageOf{item} }

var apiDocs = map[string]opDoc{
	"GET /api/whoami":        {Tag: "Agent", Summary: "Who the token belongs to", Resp: Principal{}},
	"GET /api/status":        {Tag: "Agent", Summary: "Runtime state", Desc: "Version, environment (env: production or development), uptime, listeners, config counts and errors, deliveries, database, deployment notes."},
	"GET /api/health":        {Tag: "Agent", Summary: "Health checks", Desc: "Every listener's /livez and /readyz from inside the agent, the database, and each alert integration's last connection check (integrations never make the agent unhealthy).", Resp: HealthReport{}},
	"POST /api/reload":       {Tag: "Agent", Summary: "Reload the dynamic config files now", Resp: reloaded{}},
	"GET /api/config":        {Tag: "Agent", Summary: "Every config the agent runs with", Desc: "config.json after FLUID_* overrides, each dynamic file as loaded, and load errors. Read-only; every secret masked."},
	"GET /metrics":           {Tag: "Agent", Summary: "Prometheus metrics", Text: "text/plain"},
	"GET /api/schema/{name}": {Tag: "Agent", Summary: "A JSON Schema", Desc: "name: webhook.schema.json, ingest.schema.json, … No token needed."},
	"GET /api/stream":        {Tag: "Agent", Summary: "Live updates (Server-Sent Events)", Desc: "event: logs | events | deliveries | health, data: JSON. A comment ping every 15s. Read it with fetch and the Authorization header (EventSource cannot send one).", Query: []string{"topics"}, Text: "text/event-stream"},

	"GET /api/access":        {Tag: "Access", Summary: "IP allowlists of the proxy and the console", Resp: accessView{}},
	"PUT /api/access":        {Tag: "Access", Summary: "Replace the IP allowlists", Body: accessView{}, Resp: accessView{}, Query: []string{"dry_run"}},
	"GET /api/access/routes": {Tag: "Access", Summary: "Who may call each webhook and ingest rule", Resp: page(routeAccess{}), Query: listQuery},
	"POST /api/access/test":  {Tag: "Access", Summary: "Would this address be let in?", Desc: "For the proxy, the console and every webhook and ingest rule.", Body: ipTest{}},

	"GET /api/proxy":                        {Tag: "Proxy & clients", Summary: "Proxy destination rules", Resp: proxyView{}},
	"PUT /api/proxy":                        {Tag: "Proxy & clients", Summary: "Replace the proxy destination rules", Body: proxyView{}, Resp: proxyView{}, Query: []string{"dry_run"}},
	"GET /api/proxy/clients":                {Tag: "Proxy & clients", Summary: "List proxy clients", Desc: "Tokens are masked.", Resp: page(clientView{}), Query: listQuery},
	"POST /api/proxy/clients":               {Tag: "Proxy & clients", Summary: "Create a proxy client", Desc: "Answers the generated token once.", Body: clientCreate{}, Resp: clientView{}, Status: 201},
	"PATCH /api/proxy/clients/{name}":       {Tag: "Proxy & clients", Summary: "Enable or disable a proxy client", Body: clientPatch{}, Resp: clientView{}},
	"POST /api/proxy/clients/{name}/rotate": {Tag: "Proxy & clients", Summary: "Give a proxy client a new token", Desc: "Answers the new token once; the old one stops working.", Resp: clientView{}},
	"DELETE /api/proxy/clients/{name}":      {Tag: "Proxy & clients", Summary: "Delete a proxy client", Status: 204},

	"GET /api/integrations/types":      {Tag: "Alerts & integrations", Summary: "Channel types, their fields, and the alert types", Resp: typesView{}},
	"GET /api/integrations/{id}/check": {Tag: "Alerts & integrations", Summary: "Check an integration's connection", Desc: "Connects (and logs in) with the saved settings; sends nothing.", Resp: IntegrationHealth{}},
	"POST /api/integrations/{id}/test": {Tag: "Alerts & integrations", Summary: "Send a test alert", Desc: "to: one address only (email). config: unsaved settings to try. One test per 10s.", Body: testBody{}, Resp: testResult{}},
	"GET /api/alerts":                  {Tag: "Alerts & integrations", Summary: "Alert settings (alerts.json) and alert types", Resp: alertsView{}},
	"PUT /api/alerts":                  {Tag: "Alerts & integrations", Summary: "Replace the alert settings", Body: "alerts", Resp: alertsView{}, Query: []string{"dry_run"}},
	"GET /api/alerts/history":          {Tag: "Alerts & integrations", Summary: "Alerts sent, queued or given up", Resp: historyView{}, Query: []string{"hlimit"}},

	"GET /api/events":                 {Tag: "Traffic", Summary: "Webhook and ingest events", Resp: page("object"), Query: listQuery},
	"GET /api/events/{id}":            {Tag: "Traffic", Summary: "One event, with its body, headers and deliveries", Resp: Event{}},
	"GET /api/deliveries":             {Tag: "Traffic", Summary: "Deliveries", Resp: page(Delivery{}), Query: listQuery},
	"POST /api/deliveries/{id}/retry": {Tag: "Traffic", Summary: "Retry a delivery", Resp: queued{}, Status: 202},
	"POST /api/deliveries/retry-dead": {Tag: "Traffic", Summary: "Retry every dead delivery", Resp: queued{}, Status: 202, Query: []string{"route"}},
	"GET /api/logs":                   {Tag: "Logs", Summary: "Logs", Resp: page(LogRow{}), Query: append([]string{"level"}, listQuery...)},
	"GET /api/logs/{id}":              {Tag: "Logs", Summary: "One log row, with its captured request and response", Resp: LogRow{}},
	"GET /api/logs/summary":           {Tag: "Logs", Summary: "Log counts grouped by a column", Query: []string{"by", "level", "q", "f"}},
}

var tagOrder = []string{"Agent", "Webhooks", "Ingest rules", "Forward profiles", "Proxy & clients", "Access", "Alerts & integrations", "Traffic", "Logs"}

func (d opDoc) forRoute(rt apiRoute) opDoc {
	if d.Status == 0 {
		d.Status = 200
	}
	return d
}

func docFor(pattern string) (opDoc, bool) {
	if d, ok := apiDocs[pattern]; ok {
		return d, true
	}
	return crudDoc(pattern)
}

// openAPIDoc builds the document for the routes registered.
func openAPIDoc(routes []apiRoute) map[string]any {
	g := &schemaGen{comps: map[string]any{
		"Error": map[string]any{"type": "object", "properties": map[string]any{"error": map[string]any{"type": "string"}}, "required": []string{"error"}},
	}}
	paths := map[string]map[string]any{}
	for _, rt := range routes {
		d, ok := docFor(rt.Pattern)
		if !ok {
			continue
		}
		d = d.forRoute(rt)
		method, path, _ := strings.Cut(rt.Pattern, " ")
		op := map[string]any{
			"tags":        []string{d.Tag},
			"summary":     d.Summary,
			"operationId": operationID(method, path),
		}
		desc := d.Desc
		if rt.Editor {
			desc = strings.TrimSpace(desc + "\n\nEditor token only.")
		}
		if desc != "" {
			op["description"] = desc
		}
		var params []any
		for _, seg := range strings.Split(path, "/") {
			if strings.HasPrefix(seg, "{") && strings.HasSuffix(seg, "}") {
				params = append(params, map[string]any{"name": seg[1 : len(seg)-1], "in": "path", "required": true, "schema": map[string]any{"type": "string"}})
			}
		}
		for _, q := range d.Query {
			params = append(params, queryParams[q])
		}
		if len(params) > 0 {
			op["parameters"] = params
		}
		if d.Body != nil {
			op["requestBody"] = map[string]any{"required": true, "content": map[string]any{"application/json": map[string]any{"schema": g.any(d.Body)}}}
		}
		ok2 := map[string]any{"description": http.StatusText(d.Status)}
		switch {
		case d.Status == 204:
		case d.Text != "":
			ok2["content"] = map[string]any{d.Text: map[string]any{"schema": map[string]any{"type": "string"}}}
		default:
			s := map[string]any{"type": "object"}
			if d.Resp != nil {
				s = g.any(d.Resp)
			}
			ok2["content"] = map[string]any{"application/json": map[string]any{"schema": s}}
			if containsQuery(d.Query, "format") {
				ok2["content"].(map[string]any)["text/csv"] = map[string]any{"schema": map[string]any{"type": "string"}}
			}
		}
		errRef := map[string]any{"content": map[string]any{"application/json": map[string]any{"schema": map[string]any{"$ref": "#/components/schemas/Error"}}}}
		resp := map[string]any{itoa(d.Status): ok2}
		if !rt.Public {
			resp["401"] = withDesc(errRef, "No token, or not a valid one")
		}
		if rt.Editor {
			resp["403"] = withDesc(errRef, "A viewer token: this needs an editor token")
		}
		if d.Body != nil || len(d.Query) > 0 {
			resp["400"] = withDesc(errRef, "Invalid request or config")
		}
		if strings.Contains(path, "{") {
			resp["404"] = withDesc(errRef, "Not found")
		}
		op["responses"] = resp
		if rt.Public {
			op["security"] = []any{}
		}
		if paths[path] == nil {
			paths[path] = map[string]any{}
		}
		paths[path][strings.ToLower(method)] = op
	}
	var tags []any
	for _, t := range tagOrder {
		tags = append(tags, map[string]any{"name": t})
	}
	return map[string]any{
		"openapi": "3.1.0",
		"info": map[string]any{
			"title":       "fluid-agent admin API",
			"version":     version,
			"description": "The API behind the console and the Fluid Agent app. Send a viewer or editor token as `Authorization: Bearer <token>` (Authorize, above). Viewers read; editors also change config. Secrets are write-only: they come back as `********`, and sending that back keeps the stored value.\n\nServed only in the development environment (`FLUID_ENV=development`).",
		},
		"tags":     tags,
		"paths":    paths,
		"security": []any{map[string]any{"bearer": []any{}}},
		"components": map[string]any{
			"securitySchemes": map[string]any{"bearer": map[string]any{"type": "http", "scheme": "bearer", "description": "A token from admin.json, or PROXY_ADMIN_TOKEN (editor)."}},
			"schemas":         g.comps,
		},
	}
}

func containsQuery(qs []string, q string) bool {
	for _, x := range qs {
		if x == q {
			return true
		}
	}
	return false
}

func withDesc(m map[string]any, d string) map[string]any {
	c := map[string]any{"description": d}
	for k, v := range m {
		c[k] = v
	}
	return c
}

func itoa(n int) string { b, _ := json.Marshal(n); return string(b) }

// operationID: "GET /api/proxy/clients/{name}" → getProxyClientsName.
func operationID(method, path string) string {
	var b strings.Builder
	b.WriteString(strings.ToLower(method))
	up := true
	for _, r := range strings.TrimPrefix(path, "/api") {
		if !unicode.IsLetter(r) && !unicode.IsDigit(r) {
			up = true
			continue
		}
		if up {
			r = unicode.ToUpper(r)
			up = false
		}
		b.WriteRune(r)
	}
	return b.String()
}

// ---------- schemas ----------

type schemaGen struct{ comps map[string]any }

// any is the schema for a doc's Body or Resp.
func (g *schemaGen) any(v any) map[string]any {
	switch x := v.(type) {
	case string:
		if x == "object" {
			return map[string]any{"type": "object"}
		}
		return g.file(x)
	case pageOf:
		return map[string]any{"type": "object", "properties": map[string]any{
			"items":  map[string]any{"type": "array", "items": g.any(x.item)},
			"total":  map[string]any{"type": "integer"},
			"offset": map[string]any{"type": "integer"},
			"limit":  map[string]any{"type": "integer"},
			"sort":   map[string]any{"type": "array", "items": map[string]any{"type": "string"}},
		}}
	}
	return g.of(reflect.TypeOf(v))
}

// file adds schema/<name>.schema.json as a component (its $defs as
// components of their own) and refers to it.
func (g *schemaGen) file(name string) map[string]any {
	comp := exported(name)
	ref := map[string]any{"$ref": "#/components/schemas/" + comp}
	if _, ok := g.comps[comp]; ok {
		return ref
	}
	b, err := fs.ReadFile(schema.FS, name+".schema.json")
	if err != nil {
		return map[string]any{"type": "object"}
	}
	var s map[string]any
	json.Unmarshal(b, &s)
	delete(s, "$schema")
	delete(s, "$id")
	if defs, ok := s["$defs"].(map[string]any); ok {
		delete(s, "$defs")
		for k, d := range defs {
			g.comps[comp+exported(k)] = rewriteRefs(d, comp)
		}
	}
	g.comps[comp] = rewriteRefs(s, comp)
	return ref
}

// rewriteRefs points "#/$defs/x" at the component the def became.
func rewriteRefs(v any, comp string) any {
	switch x := v.(type) {
	case map[string]any:
		for k, e := range x {
			if s, ok := e.(string); ok && k == "$ref" && strings.HasPrefix(s, "#/$defs/") {
				x[k] = "#/components/schemas/" + comp + exported(strings.TrimPrefix(s, "#/$defs/"))
				continue
			}
			x[k] = rewriteRefs(e, comp)
		}
	case []any:
		for i := range x {
			x[i] = rewriteRefs(x[i], comp)
		}
	}
	return v
}

// exported: "integration" → "Integration", "smtp_settings" → "SmtpSettings".
func exported(s string) string {
	var b strings.Builder
	up := true
	for _, r := range s {
		if r == '_' || r == '-' || r == '.' {
			up = true
			continue
		}
		if up {
			r = unicode.ToUpper(r)
			up = false
		}
		b.WriteRune(r)
	}
	return b.String()
}

var (
	goTimeType      = reflect.TypeFor[time.Time]()
	cfgDurationType = reflect.TypeFor[config.Duration]()
	rawJSONType     = reflect.TypeFor[json.RawMessage]()
)

// of is the schema of a Go type as encoding/json writes it. Named structs
// become components.
func (g *schemaGen) of(t reflect.Type) map[string]any {
	for t.Kind() == reflect.Pointer {
		t = t.Elem()
	}
	switch t {
	case goTimeType:
		return map[string]any{"type": "string", "format": "date-time"}
	case cfgDurationType:
		return map[string]any{"type": "string", "description": "A Go duration: 90s, 15m, 1h30m."}
	case rawJSONType:
		return map[string]any{}
	}
	switch t.Kind() {
	case reflect.Bool:
		return map[string]any{"type": "boolean"}
	case reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64, reflect.Uint, reflect.Uint8, reflect.Uint16, reflect.Uint32, reflect.Uint64:
		return map[string]any{"type": "integer"}
	case reflect.Float32, reflect.Float64:
		return map[string]any{"type": "number"}
	case reflect.String:
		return map[string]any{"type": "string"}
	case reflect.Slice, reflect.Array:
		if t.Elem().Kind() == reflect.Uint8 {
			return map[string]any{"type": "string", "contentEncoding": "base64"}
		}
		s := map[string]any{"type": "array", "items": g.of(t.Elem())}
		if t.Kind() == reflect.Array {
			s["minItems"], s["maxItems"] = t.Len(), t.Len()
		}
		return s
	case reflect.Map:
		return map[string]any{"type": "object", "additionalProperties": g.of(t.Elem())}
	case reflect.Struct:
		name := exported(t.Name())
		if name == "" {
			return g.structSchema(t)
		}
		ref := map[string]any{"$ref": "#/components/schemas/" + name}
		if _, ok := g.comps[name]; !ok {
			g.comps[name] = map[string]any{} // reserve: types that refer to themselves
			g.comps[name] = g.structSchema(t)
		}
		return ref
	}
	return map[string]any{}
}

func (g *schemaGen) structSchema(t reflect.Type) map[string]any {
	props := map[string]any{}
	var required []string
	var walk func(t reflect.Type)
	walk = func(t reflect.Type) {
		for i := 0; i < t.NumField(); i++ {
			f := t.Field(i)
			tag := f.Tag.Get("json")
			if tag == "-" {
				continue
			}
			name, opts, _ := strings.Cut(tag, ",")
			if f.Anonymous && name == "" {
				ft := f.Type
				if ft.Kind() == reflect.Pointer {
					ft = ft.Elem()
				}
				if ft.Kind() == reflect.Struct {
					walk(ft)
					continue
				}
			}
			if !f.IsExported() {
				continue
			}
			if name == "" {
				name = f.Name
			}
			props[name] = g.of(f.Type)
			if !strings.Contains(opts, "omitempty") && !strings.Contains(opts, "omitzero") && f.Type.Kind() != reflect.Pointer {
				required = append(required, name)
			}
		}
	}
	walk(t)
	s := map[string]any{"type": "object", "properties": props}
	if len(required) > 0 {
		sort.Strings(required)
		s["required"] = required
	}
	return s
}

// ---------- serving ----------

// docsHandlers serves GET /api/openapi.json and Swagger UI at /api/docs/.
// Registered only in the development environment.
func (a *Admin) docsHandlers(mux *http.ServeMux) {
	spec := func() []byte {
		b, _ := json.MarshalIndent(openAPIDoc(a.routes), "", "  ")
		return b
	}
	mux.HandleFunc("GET /api/openapi.json", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		w.Write(spec())
	})
	sub, _ := fs.Sub(ui.Swagger, "swagger")
	files := http.StripPrefix("/api/docs/", http.FileServer(http.FS(sub)))
	mux.HandleFunc("GET /api/docs", func(w http.ResponseWriter, r *http.Request) {
		// relative, set by hand: http.Redirect would make it absolute, which
		// breaks behind a reverse proxy that strips a path prefix
		w.Header().Set("Location", "docs/")
		w.WriteHeader(http.StatusFound)
	})
	mux.Handle("GET /api/docs/", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		// Swagger UI sets inline styles and draws data: images; scripts stay 'self'
		h.Set("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("Cache-Control", "no-cache")
		files.ServeHTTP(w, r)
	}))
}
