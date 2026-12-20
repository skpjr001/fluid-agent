// Package telemetry sets up OpenTelemetry tracing and W3C trace propagation.
package telemetry

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"strings"
	"sync"
	"time"

	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/codes"
	"go.opentelemetry.io/otel/exporters/otlp/otlptrace/otlptracehttp"
	"go.opentelemetry.io/otel/propagation"
	"go.opentelemetry.io/otel/sdk/resource"
	sdktrace "go.opentelemetry.io/otel/sdk/trace"
	"go.opentelemetry.io/otel/trace"
)

// Config is the telemetry block of config.json. Traces go to an
// OpenTelemetry collector (or a vendor's OTLP intake) over OTLP/HTTP.
type Config struct {
	OTLPEndpoint   string            `json:"otlp_endpoint"`             // base URL, e.g. "http://otel-collector:4318": traces go to <base>/v1/traces; empty = tracing off
	TracesEndpoint string            `json:"traces_endpoint,omitempty"` // the full traces URL, when it isn't <base>/v1/traces
	ServiceName    string            `json:"service_name"`
	SampleRatio    float64           `json:"sample_ratio"`
	Headers        map[string]string `json:"headers,omitempty"`     // sent with every export, e.g. an API key
	Compression    string            `json:"compression,omitempty"` // gzip (default) | none
	Timeout        string            `json:"timeout,omitempty"`     // per export, a Go duration; default 10s
}

// The standard OpenTelemetry variables, used when config.json and the
// FLUID_* variables leave a setting empty.
const (
	EnvEndpoint       = "OTEL_EXPORTER_OTLP_ENDPOINT"
	EnvTracesEndpoint = "OTEL_EXPORTER_OTLP_TRACES_ENDPOINT"
	EnvHeaders        = "OTEL_EXPORTER_OTLP_HEADERS"
	EnvServiceName    = "OTEL_SERVICE_NAME"
)

// Resolve fills what is empty from the standard OTEL_* variables.
func (c Config) Resolve(getenv func(string) string) Config {
	if c.OTLPEndpoint == "" && c.TracesEndpoint == "" {
		c.OTLPEndpoint = strings.TrimSpace(getenv(EnvEndpoint))
		c.TracesEndpoint = strings.TrimSpace(getenv(EnvTracesEndpoint))
	}
	if len(c.Headers) == 0 {
		if h, err := ParseHeaders(getenv(EnvHeaders)); err == nil {
			c.Headers = h
		}
	}
	if v := strings.TrimSpace(getenv(EnvServiceName)); v != "" && (c.ServiceName == "" || c.ServiceName == "fluid-agent") {
		c.ServiceName = v
	}
	return c
}

// Enabled reports whether traces are exported.
func (c Config) Enabled() bool { return c.OTLPEndpoint != "" || c.TracesEndpoint != "" }

// TracesURL is where spans are POSTed: traces_endpoint as given, else
// <otlp_endpoint>/v1/traces (a base that already ends in /v1/traces is
// used as it is).
func (c Config) TracesURL() string {
	if c.TracesEndpoint != "" {
		return c.TracesEndpoint
	}
	base := strings.TrimRight(c.OTLPEndpoint, "/")
	if base == "" || strings.HasSuffix(base, "/v1/traces") {
		return base
	}
	return base + "/v1/traces"
}

// Validate checks the block; the endpoints must be absolute http(s) URLs.
func (c Config) Validate() error {
	var errs []error
	for name, u := range map[string]string{"otlp_endpoint": c.OTLPEndpoint, "traces_endpoint": c.TracesEndpoint} {
		if u == "" {
			continue
		}
		p, err := url.Parse(u)
		if err != nil || (p.Scheme != "http" && p.Scheme != "https") || p.Host == "" || p.User != nil {
			errs = append(errs, fmt.Errorf("%s: %q must be an absolute http(s) URL, without credentials (put them in headers)", name, u))
		}
	}
	for k, v := range c.Headers {
		if k == "" || strings.ContainsAny(k, " \t\r\n:") || strings.ContainsAny(v, "\r\n") {
			errs = append(errs, fmt.Errorf("headers: %q is not a valid header", k))
		}
	}
	switch c.Compression {
	case "", "gzip", "none":
	default:
		errs = append(errs, fmt.Errorf("compression: want gzip or none, got %q", c.Compression))
	}
	if c.Timeout != "" {
		if d, err := time.ParseDuration(c.Timeout); err != nil || d < time.Second || d > time.Minute {
			errs = append(errs, fmt.Errorf("timeout: want a duration from 1s to 1m, got %q", c.Timeout))
		}
	}
	if c.SampleRatio < 0 || c.SampleRatio > 1 {
		errs = append(errs, errors.New("sample_ratio must be between 0 and 1"))
	}
	return errors.Join(errs...)
}

// ParseHeaders reads "key=value,key2=value2" (OTEL_EXPORTER_OTLP_HEADERS'
// format; values may be URL-encoded).
func ParseHeaders(s string) (map[string]string, error) {
	out := map[string]string{}
	for _, part := range strings.Split(s, ",") {
		if part = strings.TrimSpace(part); part == "" {
			continue
		}
		k, v, ok := strings.Cut(part, "=")
		if !ok || strings.TrimSpace(k) == "" {
			return nil, fmt.Errorf("want key=value, got %q", part)
		}
		if dv, err := url.QueryUnescape(strings.TrimSpace(v)); err == nil {
			v = dv
		}
		out[strings.TrimSpace(k)] = strings.TrimSpace(v)
	}
	return out, nil
}

// ExportState is how exporting goes: the last failure, if any.
type ExportState struct {
	Endpoint    string    `json:"endpoint,omitempty"` // the traces URL, without its query
	LastError   string    `json:"last_error,omitempty"`
	LastErrorAt time.Time `json:"last_error_at,omitzero"`
}

var (
	stateMu sync.Mutex
	state   ExportState
	logged  time.Time
)

// State is the current ExportState.
func State() ExportState {
	stateMu.Lock()
	defer stateMu.Unlock()
	return state
}

// failed records an export error, logging at most one a minute.
func failed(err error) {
	stateMu.Lock()
	state.LastError, state.LastErrorAt = err.Error(), time.Now().UTC()
	log := time.Since(logged) > time.Minute
	if log {
		logged = time.Now()
	}
	stateMu.Unlock()
	if log {
		slog.Warn("telemetry export failed", "kind", "system", "endpoint", State().Endpoint, "err", err)
	}
}

var (
	tracer     trace.Tracer = otel.Tracer("fluid-agent")
	propagator              = propagation.TraceContext{}
)

// Tracer returns the tracer for the agent's spans.
func Tracer() trace.Tracer { return tracer }

// Setup enables OTLP/HTTP trace export when an endpoint is configured
// (telemetry.otlp_endpoint or traces_endpoint, FLUID_OTLP_*, or the
// standard OTEL_EXPORTER_OTLP_* variables). It returns a shutdown func.
func Setup(ctx context.Context, cfg Config, version string) (func(context.Context) error, error) {
	otel.SetTextMapPropagator(propagator)
	cfg = cfg.Resolve(os.Getenv)
	if !cfg.Enabled() {
		return func(context.Context) error { return nil }, nil
	}
	if err := cfg.Validate(); err != nil {
		return nil, err
	}
	target := cfg.TracesURL()
	shown := target
	if u, err := url.Parse(target); err == nil {
		u.RawQuery = ""
		shown = u.String()
	}
	stateMu.Lock()
	state = ExportState{Endpoint: shown}
	stateMu.Unlock()
	otel.SetErrorHandler(otel.ErrorHandlerFunc(failed))
	opts := []otlptracehttp.Option{otlptracehttp.WithEndpointURL(target)}
	if len(cfg.Headers) > 0 {
		opts = append(opts, otlptracehttp.WithHeaders(cfg.Headers))
	}
	if cfg.Compression != "none" {
		opts = append(opts, otlptracehttp.WithCompression(otlptracehttp.GzipCompression))
	}
	timeout := 10 * time.Second
	if d, err := time.ParseDuration(cfg.Timeout); err == nil {
		timeout = d
	}
	opts = append(opts, otlptracehttp.WithTimeout(timeout))
	exp, err := otlptracehttp.New(ctx, opts...)
	if err != nil {
		return nil, err
	}
	res := resource.NewSchemaless(
		attribute.String("service.name", cfg.ServiceName),
		attribute.String("service.version", version),
	)
	tp := sdktrace.NewTracerProvider(
		sdktrace.WithBatcher(exp),
		sdktrace.WithResource(res),
		sdktrace.WithSampler(sdktrace.ParentBased(sdktrace.TraceIDRatioBased(cfg.SampleRatio))),
	)
	otel.SetTracerProvider(tp)
	tracer = tp.Tracer("fluid-agent")
	return tp.Shutdown, nil
}

// TraceID returns the trace id in ctx, or "".
func TraceID(ctx context.Context) string {
	if ctx == nil {
		return ""
	}
	sc := trace.SpanContextFromContext(ctx)
	if !sc.HasTraceID() {
		return ""
	}
	return sc.TraceID().String()
}

// Extract continues a trace started by the caller (traceparent header).
func Extract(ctx context.Context, h http.Header) context.Context {
	return propagator.Extract(ctx, propagation.HeaderCarrier(h))
}

// Inject writes the traceparent header for ctx.
func Inject(ctx context.Context, h http.Header) {
	propagator.Inject(ctx, propagation.HeaderCarrier(h))
}

// Traceparent serializes the span context so a later background delivery
// can continue the same trace.
func Traceparent(ctx context.Context) string {
	h := http.Header{}
	Inject(ctx, h)
	return h.Get("Traceparent")
}

// FromTraceparent returns a context that continues the trace tp.
func FromTraceparent(tp string) context.Context {
	if tp == "" {
		return context.Background()
	}
	h := http.Header{}
	h.Set("Traceparent", tp)
	return Extract(context.Background(), h)
}

// EndSpan records the status and error on span and ends it.
func EndSpan(span trace.Span, status int, err error) {
	if status > 0 {
		span.SetAttributes(attribute.Int("http.response.status_code", status))
	}
	if err != nil {
		span.RecordError(err)
		span.SetStatus(codes.Error, err.Error())
	} else if status >= 500 {
		span.SetStatus(codes.Error, http.StatusText(status))
	}
	span.End()
}
