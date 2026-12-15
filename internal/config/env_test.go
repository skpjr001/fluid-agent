package config

import (
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

func TestApplyEnv(t *testing.T) {
	env := map[string]string{
		"FLUID_ADMIN_ADDR":        ":9000",
		"FLUID_ADMIN_BASE_PATH":   "/fluid-admin/",
		"FLUID_WEBHOOK_BASE_PATH": "/fluid-webhook",
		"FLUID_TRUSTED_PROXIES":   "10.0.1.0/24, 172.18.0.0/16",
		"FLUID_RETENTION_DAYS":    "30",
		"FLUID_CAPTURE_PAYLOADS":  "false",
		"FLUID_PROXY_ADDR":        "   ", // blank: ignored
	}
	dir := t.TempDir()
	path := filepath.Join(dir, "config.json")
	os.WriteFile(path, []byte(`{"admin_addr":"127.0.0.1:9000","proxy_addr":":18080","webhook_base_path":"/x"}`), 0o600)
	for k, v := range env {
		t.Setenv(k, v)
	}
	c, err := Load(path)
	if err != nil {
		t.Fatal(err)
	}
	if c.AdminAddr != ":9000" || c.AdminBasePath != "/fluid-admin" || c.WebhookBasePath != "/fluid-webhook" {
		t.Fatalf("env must override the file: %+v", c)
	}
	if c.ProxyAddr != ":18080" {
		t.Fatalf("a blank variable must not override the file: %q", c.ProxyAddr)
	}
	if !reflect.DeepEqual(c.TrustedProxies, []string{"10.0.1.0/24", "172.18.0.0/16"}) || len(c.Trusted) != 2 {
		t.Fatalf("trusted proxies: %v %v", c.TrustedProxies, c.Trusted)
	}
	if c.Database.RetentionDays != 30 || c.Database.CapturePayloads {
		t.Fatalf("database: %+v", c.Database)
	}
	if strings.Join(c.FromEnv, ",") != "FLUID_ADMIN_ADDR,FLUID_WEBHOOK_BASE_PATH,FLUID_ADMIN_BASE_PATH,FLUID_TRUSTED_PROXIES,FLUID_RETENTION_DAYS,FLUID_CAPTURE_PAYLOADS" {
		t.Fatalf("FromEnv: %v", c.FromEnv)
	}

	// WithoutEnv: what the file alone gives (defaults for env-set keys)
	f := c.WithoutEnv()
	if f.AdminAddr != Default().AdminAddr || f.AdminBasePath != "" || len(f.TrustedProxies) != 0 || f.Database.RetentionDays != 14 ||
		!f.Database.CapturePayloads || f.ProxyAddr != ":18080" || f.FromEnv != nil {
		t.Fatalf("WithoutEnv: %+v", f)
	}
}

func TestApplyEnvErrors(t *testing.T) {
	path := filepath.Join(t.TempDir(), "missing.json")
	for k, v := range map[string]string{"FLUID_RETENTION_DAYS": "two", "FLUID_CAPTURE_PAYLOADS": "maybe"} {
		t.Setenv(k, v)
	}
	_, err := Load(path)
	if err == nil || !strings.Contains(err.Error(), "FLUID_RETENTION_DAYS") || !strings.Contains(err.Error(), "FLUID_CAPTURE_PAYLOADS") {
		t.Fatalf("want both bad variables named: %v", err)
	}
	t.Setenv("FLUID_RETENTION_DAYS", "")
	t.Setenv("FLUID_CAPTURE_PAYLOADS", "")
	t.Setenv("FLUID_ADMIN_BASE_PATH", "no-slash")
	if _, err := Load(path); err == nil || !strings.Contains(err.Error(), "FLUID_ADMIN_BASE_PATH") || !strings.Contains(err.Error(), "admin_base_path") {
		t.Fatalf("validation error must name the variable: %v", err)
	}
}
