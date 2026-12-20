package agent

import (
	"context"
	"net/http"
	"sync"
	"time"
)

// GET /api/health: the agent checks itself the way a container health
// check or a load balancer would, from the inside, and reports each part.
// A console or app that reaches only the admin URL still sees whether the
// proxy and webhook listeners answer.

// ListenerHealth is one listener probed over loopback (its own address,
// base path and TLS).
type ListenerHealth struct {
	Name  string `json:"name"` // proxy | webhook | admin
	Addr  string `json:"addr"` // configured listen address
	URL   string `json:"url"`  // what was probed, without the path
	TLS   bool   `json:"tls"`
	Live  bool   `json:"live"`  // /livez answered 200
	Ready bool   `json:"ready"` // /readyz answered 200
	Ms    int64  `json:"ms"`    // /livez round trip
	Error string `json:"error,omitempty"`
}

// HealthReport is the whole agent's answer.
type HealthReport struct {
	Healthy   bool             `json:"healthy"` // every listener live and ready, database answering
	Draining  bool             `json:"draining"`
	Database  DatabaseHealth   `json:"database"`
	Listeners []ListenerHealth `json:"listeners"`
	// Integrations are the alert channels' last connection checks. They do
	// not count towards healthy: a mail server being down does not make the
	// agent unhealthy.
	Integrations []IntegrationHealth `json:"integrations"`
	CheckedAt    time.Time           `json:"checked_at"`
}

type DatabaseHealth struct {
	OK    bool   `json:"ok"`
	Ms    int64  `json:"ms"`
	Error string `json:"error,omitempty"`
}

// checkHealth probes every listener and the database, in parallel, each
// within its own short timeout.
func (app *App) checkHealth(ctx context.Context) HealthReport {
	rep := HealthReport{Draining: app.draining.Load(), CheckedAt: time.Now().UTC()}

	// probe the addresses actually bound (":0" in tests, the real port otherwise)
	cfg := *app.cfg
	for name, p := range map[string]*string{"proxy": &cfg.ProxyAddr, "webhook": &cfg.WebhookAddr, "admin": &cfg.AdminAddr} {
		if a := app.addrs[name]; a != "" {
			*p = a
		}
	}
	targets, err := healthTargets(&cfg, "all", "")
	if err != nil {
		rep.Listeners = []ListenerHealth{{Name: "config", Error: err.Error()}}
		return rep
	}
	configured := map[string]string{"proxy": app.cfg.ProxyAddr, "webhook": app.cfg.WebhookAddr, "admin": app.cfg.AdminAddr}
	rep.Listeners = make([]ListenerHealth, len(targets))
	var wg sync.WaitGroup
	for i, t := range targets {
		rep.Listeners[i] = ListenerHealth{Name: t.name, Addr: configured[t.name], URL: t.url, TLS: t.tls != nil}
		wg.Add(1)
		go func(l *ListenerHealth, t healthTarget) {
			defer wg.Done()
			live, ready := t, t
			live.url, ready.url = t.url+"/livez", t.url+"/readyz"
			start := time.Now()
			if err := probe(live); err != nil {
				l.Error = err.Error()
			} else {
				l.Live = true
			}
			l.Ms = time.Since(start).Milliseconds()
			if l.Live {
				l.Ready = probe(ready) == nil
			}
		}(&rep.Listeners[i], t)
	}
	wg.Add(1)
	go func() {
		defer wg.Done()
		c, cancel := context.WithTimeout(ctx, 2*time.Second)
		defer cancel()
		start := time.Now()
		if err := app.db.PingContext(c); err != nil {
			rep.Database.Error = err.Error()
		} else {
			rep.Database.OK = true
		}
		rep.Database.Ms = time.Since(start).Milliseconds()
	}()
	wg.Wait()

	rep.Healthy = rep.Database.OK && !rep.Draining
	for _, l := range rep.Listeners {
		rep.Healthy = rep.Healthy && l.Live && l.Ready
	}
	return rep
}

func (a *Admin) health(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, a.app.fullHealth(r.Context()))
}

// fullHealth is every check: listeners, database and the alert integrations'
// last connection checks.
func (app *App) fullHealth(ctx context.Context) HealthReport {
	rep := app.checkHealth(ctx)
	rep.Integrations = app.alerts.Health()
	return rep
}

// How often the live stream sends the health report, and how old a report
// its viewers may share: many open consoles still probe once per round.
const (
	streamHealthEvery = 10 * time.Second
	healthFresh       = 5 * time.Second
)

type healthCache struct {
	mu   sync.Mutex
	last HealthReport
	at   time.Time
}

// sharedHealth is a report at most healthFresh old. GET /api/health always
// probes afresh (a Refresh means now); the stream shares.
func (app *App) sharedHealth(ctx context.Context) HealthReport {
	c := &app.health
	c.mu.Lock()
	defer c.mu.Unlock()
	if !c.at.IsZero() && time.Since(c.at) < healthFresh {
		return c.last
	}
	c.last, c.at = app.fullHealth(ctx), time.Now()
	return c.last
}
