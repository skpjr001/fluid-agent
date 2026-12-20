package config

import (
	"fmt"
	"os"
	"strconv"
	"strings"

	"github.com/skpjr001/fluid-agent/internal/telemetry"
)

// Environment overrides. A FLUID_* variable wins over config.json, so a
// platform (Coolify, Kubernetes, Compose, systemd) can set listeners, base
// paths and trusted proxies without editing a file. Empty values are
// ignored, so a blank variable in a platform's UI never clears a setting.

// EnvVar documents one supported variable.
type EnvVar struct {
	Name string // FLUID_ADMIN_ADDR
	Key  string // the config.json key it overrides
	set  func(c *StaticConfig, v string) error
}

func str(p func(c *StaticConfig) *string) func(*StaticConfig, string) error {
	return func(c *StaticConfig, v string) error { *p(c) = v; return nil }
}

// EnvVars lists every supported override, in documentation order.
var EnvVars = []EnvVar{
	{"FLUID_ENV", "environment", str(func(c *StaticConfig) *string { return &c.Environment })},
	{"FLUID_PROXY_ADDR", "proxy_addr", str(func(c *StaticConfig) *string { return &c.ProxyAddr })},
	{"FLUID_WEBHOOK_ADDR", "webhook_addr", str(func(c *StaticConfig) *string { return &c.WebhookAddr })},
	{"FLUID_ADMIN_ADDR", "admin_addr", str(func(c *StaticConfig) *string { return &c.AdminAddr })},
	{"FLUID_PROXY_BASE_PATH", "proxy_base_path", str(func(c *StaticConfig) *string { return &c.ProxyBasePath })},
	{"FLUID_WEBHOOK_BASE_PATH", "webhook_base_path", str(func(c *StaticConfig) *string { return &c.WebhookBasePath })},
	{"FLUID_ADMIN_BASE_PATH", "admin_base_path", str(func(c *StaticConfig) *string { return &c.AdminBasePath })},
	{"FLUID_TRUSTED_PROXIES", "trusted_proxies", func(c *StaticConfig, v string) error {
		c.TrustedProxies = strings.FieldsFunc(v, func(r rune) bool { return r == ',' || r == ' ' || r == '\t' || r == '\n' })
		return nil
	}},
	{"FLUID_DYNAMIC_DIR", "dynamic_dir", str(func(c *StaticConfig) *string { return &c.DynamicDir })},
	{"FLUID_DATABASE_PATH", "database.path", str(func(c *StaticConfig) *string { return &c.Database.Path })},
	{"FLUID_RETENTION_DAYS", "database.retention_days", func(c *StaticConfig, v string) error {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 {
			return fmt.Errorf("want a whole number of days (1 or more), got %q", v)
		}
		c.Database.RetentionDays = n
		return nil
	}},
	{"FLUID_LOG_LEVEL", "database.log_level", str(func(c *StaticConfig) *string { return &c.Database.LogLevel })},
	{"FLUID_OTLP_ENDPOINT", "telemetry.otlp_endpoint", str(func(c *StaticConfig) *string { return &c.Telemetry.OTLPEndpoint })},
	{"FLUID_OTLP_TRACES_ENDPOINT", "telemetry.traces_endpoint", str(func(c *StaticConfig) *string { return &c.Telemetry.TracesEndpoint })},
	{"FLUID_OTLP_HEADERS", "telemetry.headers", func(c *StaticConfig, v string) error {
		h, err := telemetry.ParseHeaders(v)
		if err != nil {
			return err
		}
		c.Telemetry.Headers = h
		return nil
	}},
	{"FLUID_OTEL_SERVICE_NAME", "telemetry.service_name", str(func(c *StaticConfig) *string { return &c.Telemetry.ServiceName })},
	{"FLUID_OTEL_SAMPLE_RATIO", "telemetry.sample_ratio", func(c *StaticConfig, v string) error {
		f, err := strconv.ParseFloat(v, 64)
		if err != nil || f < 0 || f > 1 {
			return fmt.Errorf("want a number from 0 to 1, got %q", v)
		}
		c.Telemetry.SampleRatio = f
		return nil
	}},
	{"FLUID_CAPTURE_PAYLOADS", "database.capture_payloads", func(c *StaticConfig, v string) error {
		b, err := strconv.ParseBool(v)
		if err != nil {
			return fmt.Errorf("want true or false, got %q", v)
		}
		c.Database.CapturePayloads = b
		return nil
	}},
}

// ApplyEnv applies the FLUID_* overrides that getenv returns and records
// their names in c.FromEnv.
func (c *StaticConfig) ApplyEnv(getenv func(string) string) error {
	var errs []string
	c.FromEnv = nil
	for _, e := range EnvVars {
		v := strings.TrimSpace(getenv(e.Name))
		if v == "" {
			continue
		}
		if err := e.set(c, v); err != nil {
			errs = append(errs, e.Name+": "+err.Error())
			continue
		}
		c.FromEnv = append(c.FromEnv, e.Name)
	}
	if len(errs) > 0 {
		return fmt.Errorf("environment: %s", strings.Join(errs, "; "))
	}
	return nil
}

// InContainer reports whether the process runs in a container (Docker,
// Podman, Kubernetes or a runtime that sets $container).
func InContainer() bool {
	if os.Getenv("KUBERNETES_SERVICE_HOST") != "" || os.Getenv("container") != "" {
		return true
	}
	for _, f := range []string{"/.dockerenv", "/run/.containerenv"} {
		if _, err := os.Stat(f); err == nil {
			return true
		}
	}
	return false
}

// defaultAdminAddr keeps the console on loopback on a host, where it is
// reached through an SSH tunnel. In a container loopback is unreachable for
// everyone (reverse proxy, published ports), so it listens on every
// interface there; nothing is published unless you publish it, and
// access.json still admits only loopback and private networks.
func defaultAdminAddr() string {
	if InContainer() {
		return ":9000"
	}
	return "127.0.0.1:9000"
}

// WithoutEnv returns a copy of c with every FLUID_* override replaced by its
// default, i.e. what config.json alone would give. The first-run config file
// is written from it, so environment values are not baked into the file.
func (c *StaticConfig) WithoutEnv() *StaticConfig {
	out, d := *c, Default()
	for _, name := range c.FromEnv {
		switch name {
		case "FLUID_PROXY_ADDR":
			out.ProxyAddr = d.ProxyAddr
		case "FLUID_WEBHOOK_ADDR":
			out.WebhookAddr = d.WebhookAddr
		case "FLUID_ADMIN_ADDR":
			out.AdminAddr = d.AdminAddr
		case "FLUID_PROXY_BASE_PATH":
			out.ProxyBasePath = d.ProxyBasePath
		case "FLUID_WEBHOOK_BASE_PATH":
			out.WebhookBasePath = d.WebhookBasePath
		case "FLUID_ADMIN_BASE_PATH":
			out.AdminBasePath = d.AdminBasePath
		case "FLUID_TRUSTED_PROXIES":
			out.TrustedProxies, out.Trusted = d.TrustedProxies, nil
		case "FLUID_DYNAMIC_DIR":
			out.DynamicDir = d.DynamicDir
		case "FLUID_DATABASE_PATH":
			out.Database.Path = d.Database.Path
		case "FLUID_RETENTION_DAYS":
			out.Database.RetentionDays = d.Database.RetentionDays
		case "FLUID_LOG_LEVEL":
			out.Database.LogLevel = d.Database.LogLevel
		case "FLUID_CAPTURE_PAYLOADS":
			out.Database.CapturePayloads = d.Database.CapturePayloads
		}
	}
	out.FromEnv = nil
	return &out
}
