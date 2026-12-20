package agent

import (
	"net/http"
	"path/filepath"
	"slices"
	"time"

	"github.com/skpjr001/fluid-agent/internal/config"
)

// ---------- GET /api/config: the whole configuration, read-only ----------

// configView is every config the agent runs with, as one JSON document:
// config.json after FLUID_* overrides, and each dynamic file as loaded (with
// its defaults filled in). Secrets are always masked, for editors too: this
// view is for reading and sharing, and changes go through the editors.
type configView struct {
	Static  staticView        `json:"static"`
	Dynamic dynamicView       `json:"dynamic"`
	Errors  map[string]string `json:"errors"` // file -> load error; the previous version stays in use
}

type staticView struct {
	Path    string               `json:"path,omitempty"` // config.json, when the agent was started from a file
	FromEnv []string             `json:"from_env"`       // FLUID_* variables that override the file
	Config  *config.StaticConfig `json:"config"`         // read at startup; changes need a restart
}

type dynamicView struct {
	Dir      string         `json:"dir"`
	LoadedAt time.Time      `json:"loaded_at"`
	Files    map[string]any `json:"files"` // path relative to dir -> contents in effect
}

func (a *Admin) getConfig(w http.ResponseWriter, r *http.Request) {
	role := principalOf(r).Role
	snap := a.app.store.snap.Load()

	static := deepCopy(a.app.cfg)
	for k := range static.Telemetry.Headers {
		static.Telemetry.Headers[k] = Mask
	}

	files := map[string]any{}
	proxy := deepCopy(snap.proxy)
	for i := range proxy.Clients {
		proxy.Clients[i].Token = Mask
	}
	files["proxy.json"] = proxy
	files["access.json"] = snap.access
	admin := deepCopy(snap.admin)
	for i := range admin.Tokens {
		admin.Tokens[i].Token = Mask
	}
	files["admin.json"] = admin

	wr, pr, ir := webhookResource(a.app), profileResource(a.app), ingestResource(a.app)
	for id, it := range snap.webhooks {
		files[filepath.ToSlash(filepath.Join("webhooks", id+".json"))] = masked(wr, it, role)
	}
	for id, it := range snap.profiles {
		files[filepath.ToSlash(filepath.Join("profiles", id+".json"))] = masked(pr, it, role)
	}
	for _, it := range snap.ingest {
		files[filepath.ToSlash(filepath.Join("ingest", it.ID+".json"))] = masked(ir, it, role)
	}

	files["alerts.json"] = snap.alerts
	inr := integrationResource(a.app)
	for id, it := range snap.integrations {
		files[filepath.ToSlash(filepath.Join("integrations", id+".json"))] = masked(inr, it, role)
	}

	errs := snap.errors
	if errs == nil {
		errs = map[string]string{}
	}
	writeJSON(w, 200, configView{
		Static:  staticView{Path: a.app.cfgPath, FromEnv: orEmpty(slices.Clone(a.app.cfg.FromEnv)), Config: static}, // not in the copy: json:"-"
		Dynamic: dynamicView{Dir: a.app.cfg.DynamicDir, LoadedAt: snap.loadedAt, Files: files},
		Errors:  errs,
	})
}

// ---------- ?dry_run: validate without saving ----------

// dryRun reports whether a write should only be validated. Every save
// endpoint takes ?dry_run and runs exactly the checks a real save runs,
// then answers 200 {"valid": true, "config": <as it would be stored>}
// without writing anything; an invalid body gets the same 4xx a save would.
func dryRun(r *http.Request) bool { return r.URL.Query().Has("dry_run") }

type validView struct {
	Valid  bool `json:"valid"`
	Config any  `json:"config"`
}

func writeValid(w http.ResponseWriter, v any) { writeJSON(w, 200, validView{Valid: true, Config: v}) }
