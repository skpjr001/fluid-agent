package agent

// AlertType is the kind of an alert. This file is the single source of
// truth for alert types: integrations validate their "alerts" switches
// against it, GET /api/integrations/types serves it to the console and the
// app (which hard-code none), and a test keeps the JSON Schemas' enum of
// alert names equal to it. Add a type here, emit it, and every channel and
// screen picks it up.
type AlertType string

const (
	AlertStartup     AlertType = "startup"      // the agent has started (cleanly stopped before)
	AlertRestart     AlertType = "restart"      // started again after a crash or kill
	AlertShutdown    AlertType = "shutdown"     // a stop signal arrived
	AlertHealth      AlertType = "health"       // a self-check failed, or recovered
	AlertConfigError AlertType = "config_error" // a dynamic file failed to load
	AlertDeadLetters AlertType = "dead_letters" // a delivery gave up after every retry
	AlertTest        AlertType = "test"         // sent by POST /api/integrations/{id}/test; not a switch
)

// Severity orders alerts and colours them in messages.
type Severity string

const (
	SeverityInfo     Severity = "info"
	SeverityOK       Severity = "ok" // a recovery
	SeverityWarning  Severity = "warning"
	SeverityCritical Severity = "critical"
)

// AlertInfo describes an alert type for people: the screens draw a switch
// from each one.
type AlertInfo struct {
	Type        AlertType `json:"type"`
	Label       string    `json:"label"`
	Description string    `json:"description"`
	Default     bool      `json:"default"` // when an integration's "alerts" leaves it out
	Severity    Severity  `json:"severity"`
}

// AlertCatalog lists every alert an integration can switch on or off, in
// the order the screens show them. AlertTest is not here: a test is sent
// only when asked for.
var AlertCatalog = []AlertInfo{
	{AlertStartup, "Startup", "The agent has started and every listener is up.", true, SeverityInfo},
	{AlertRestart, "Restart after a crash", "The agent started again after it stopped without shutting down (a crash, kill or power loss), with how long it was down.", true, SeverityWarning},
	{AlertShutdown, "Shutdown", "The agent received a stop signal and is shutting down.", true, SeverityWarning},
	{AlertHealth, "Health", "A self-check (a listener, the database, another integration) failed, and again when it recovers.", true, SeverityCritical},
	{AlertConfigError, "Config error", "A file in the dynamic directory failed to load; the previous version stays in use.", true, SeverityWarning},
	{AlertDeadLetters, "Dead letters", "A delivery gave up after every retry: its target stayed unreachable. One alert per route within the cooldown.", true, SeverityCritical},
}

// alertInfo returns the catalog entry for t.
func alertInfo(t AlertType) (AlertInfo, bool) {
	for _, a := range AlertCatalog {
		if a.Type == t {
			return a, true
		}
	}
	return AlertInfo{}, false
}

// alertNames is every switchable alert type, as strings (for the schema test).
func alertNames() []string {
	out := make([]string, len(AlertCatalog))
	for i, a := range AlertCatalog {
		out[i] = string(a.Type)
	}
	return out
}
