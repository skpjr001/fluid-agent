package telemetry

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestTracesURL(t *testing.T) {
	for _, c := range []struct {
		cfg  Config
		want string
	}{
		{Config{OTLPEndpoint: "http://collector:4318"}, "http://collector:4318/v1/traces"},
		{Config{OTLPEndpoint: "http://collector:4318/"}, "http://collector:4318/v1/traces"},
		{Config{OTLPEndpoint: "https://otlp.example.com/otlp"}, "https://otlp.example.com/otlp/v1/traces"},
		{Config{OTLPEndpoint: "http://collector:4318/v1/traces"}, "http://collector:4318/v1/traces"},
		{Config{OTLPEndpoint: "http://a:4318", TracesEndpoint: "https://b.example/api/traces"}, "https://b.example/api/traces"},
	} {
		if got := c.cfg.TracesURL(); got != c.want {
			t.Errorf("%+v: %s, want %s", c.cfg, got, c.want)
		}
	}
}

func TestResolveUsesStandardVariablesOnlyWhenEmpty(t *testing.T) {
	env := map[string]string{
		EnvEndpoint: "http://std:4318", EnvHeaders: "x-api-key=abc%20d,team=ops", EnvServiceName: "edge-agent",
	}
	got := Config{ServiceName: "fluid-agent"}.Resolve(func(k string) string { return env[k] })
	if got.OTLPEndpoint != "http://std:4318" || got.Headers["x-api-key"] != "abc d" || got.Headers["team"] != "ops" || got.ServiceName != "edge-agent" {
		t.Fatalf("%+v", got)
	}
	own := Config{OTLPEndpoint: "http://own:4318", ServiceName: "mine", Headers: map[string]string{"a": "b"}}.Resolve(func(k string) string { return env[k] })
	if own.OTLPEndpoint != "http://own:4318" || own.ServiceName != "mine" || len(own.Headers) != 1 {
		t.Fatalf("config must win: %+v", own)
	}
	if (Config{}).Resolve(func(string) string { return "" }).Enabled() {
		t.Fatal("nothing set: tracing off")
	}
}

func TestValidate(t *testing.T) {
	for name, c := range map[string]Config{
		"scheme":      {OTLPEndpoint: "collector:4318"},
		"credentials": {OTLPEndpoint: "https://user:pw@collector"},
		"header":      {OTLPEndpoint: "http://c", Headers: map[string]string{"x": "a\r\nInjected: 1"}},
		"compression": {Compression: "zstd"},
		"timeout":     {Timeout: "5m"},
		"ratio":       {SampleRatio: 2},
	} {
		if c.Validate() == nil {
			t.Errorf("%s: want an error", name)
		}
	}
	if err := (Config{OTLPEndpoint: "https://c:4318", Compression: "none", Timeout: "5s", SampleRatio: 0.5}).Validate(); err != nil {
		t.Fatal(err)
	}
	if _, err := ParseHeaders("novalue"); err == nil {
		t.Fatal("want key=value")
	}
}

// Spans reach the collector at the traces URL, gzipped, with the headers.
func TestExportReachesCollector(t *testing.T) {
	var mu sync.Mutex
	var got []*http.Request
	col := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		got = append(got, r)
		mu.Unlock()
		w.WriteHeader(200)
	}))
	defer col.Close()
	shutdown, err := Setup(context.Background(), Config{OTLPEndpoint: col.URL + "/", ServiceName: "t", SampleRatio: 1, Headers: map[string]string{"X-Api-Key": "k1"}}, "v-test")
	if err != nil {
		t.Fatal(err)
	}
	_, span := Tracer().Start(context.Background(), "op")
	span.End()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := shutdown(ctx); err != nil { // flushes
		t.Fatal(err)
	}
	mu.Lock()
	defer mu.Unlock()
	if len(got) == 0 {
		t.Fatal("no export reached the collector")
	}
	r := got[0]
	if r.Method != "POST" || r.URL.Path != "/v1/traces" || r.Header.Get("X-Api-Key") != "k1" || r.Header.Get("Content-Encoding") != "gzip" {
		t.Fatalf("export: %s %s %v", r.Method, r.URL.Path, r.Header)
	}
	if st := State(); !strings.HasSuffix(st.Endpoint, "/v1/traces") || st.LastError != "" {
		t.Fatalf("state: %+v", st)
	}
}
