package agent

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"encoding/hex"
	"errors"
	"fmt"
	"html"
	"mime"
	"mime/quotedprintable"
	"net"
	"net/mail"
	"net/smtp"
	"os"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/skpjr001/fluid-agent/internal/config"
)

// ---------- the SMTP channel ----------

// SMTPSettings is an integration's "smtp" object.
type SMTPSettings struct {
	Host          string          `json:"host"`
	Port          int             `json:"port,omitempty"`         // default by security: 587, 465 or 25
	Security      string          `json:"security,omitempty"`     // starttls (default) | tls | none
	Username      string          `json:"username,omitempty"`     // empty: no authentication
	Password      string          `json:"password,omitempty"`     // write-only over the API
	PasswordEnv   string          `json:"password_env,omitempty"` // or: the environment variable holding it
	FromName      string          `json:"from_name,omitempty"`    // default "Fluid Agent"
	FromEmail     string          `json:"from_email,omitempty"`   // default: username, when it is an address
	To            []string        `json:"to,omitempty"`
	Cc            []string        `json:"cc,omitempty"`
	Bcc           []string        `json:"bcc,omitempty"` // never written into the message
	SubjectPrefix string          `json:"subject_prefix,omitempty"`
	Timeout       config.Duration `json:"timeout,omitempty"` // per connection, default 10s
	CAFile        string          `json:"ca_file,omitempty"` // PEM roots for a private mail server

	roots *x509.CertPool
}

const (
	defaultFromName    = "Fluid Agent"
	defaultSMTPTimeout = 10 * time.Second
	maxRecipients      = 50
)

var (
	smtpSecurity = []string{"starttls", "tls", "none"}
	envNameRe    = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]*$`)
	hostRe       = regexp.MustCompile(`^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$|^\[[0-9A-Fa-f:.]+\]$|^[0-9.]+$`)
)

var smtpKind = channelKind{
	ChannelType: ChannelType{
		Type:  "smtp",
		Label: "Email (SMTP)",
		Fields: []FieldDef{
			{Key: "smtp.host", Label: "Server host", Type: "text", Group: "Server", Placeholder: "smtp.example.com"},
			{Key: "smtp.port", Label: "Port", Type: "number", Group: "Server", Help: "Empty: 587 for STARTTLS, 465 for TLS, 25 for none."},
			{Key: "smtp.security", Label: "Security", Type: "select", Group: "Server", Options: smtpSecurity,
				Help: "starttls: upgrade on 587 (most providers). tls: encrypted from the start, on 465. none: a local relay only, without a password."},
			{Key: "smtp.username", Label: "Username", Type: "text", Group: "Server", Help: "Empty: no authentication."},
			{Key: "smtp.password", Label: "Password", Type: "secret", Group: "Server", Help: "Or leave empty and name an environment variable below."},
			{Key: "smtp.password_env", Label: "Password from environment variable", Type: "text", Group: "Server", Placeholder: "FLUID_SMTP_PASSWORD"},
			{Key: "smtp.timeout", Label: "Timeout", Type: "duration", Group: "Server", Placeholder: "10s"},
			{Key: "smtp.ca_file", Label: "CA file (PEM)", Type: "text", Group: "Server", Help: "Only for a mail server with a private certificate."},
			{Key: "smtp.from_name", Label: "From name", Type: "text", Group: "Sender", Placeholder: defaultFromName},
			{Key: "smtp.from_email", Label: "From email", Type: "text", Group: "Sender", Help: "Empty: the username, when it is an email address."},
			{Key: "smtp.to", Label: "To", Type: "list", Group: "Recipients", Help: "One address per line."},
			{Key: "smtp.cc", Label: "Cc", Type: "list", Group: "Recipients", Help: "One address per line."},
			{Key: "smtp.bcc", Label: "Bcc", Type: "list", Group: "Recipients", Help: "One address per line. Never shown to the other recipients."},
			{Key: "smtp.subject_prefix", Label: "Subject prefix", Type: "text", Group: "Recipients", Help: "Empty: [fluid-agent <agent name>]."},
		},
		Template: map[string]any{"id": "", "type": "smtp", "smtp": map[string]any{"host": "", "security": "starttls", "username": "", "to": []string{}}},
	},
	present:   func(in *Integration) bool { return in.SMTP != nil },
	normalize: func(in *Integration) error { return in.SMTP.normalize() },
	open:      func(in *Integration) Channel { return smtpChannel{in.SMTP} },
	secrets: func(in *Integration) []secretRef {
		if in.SMTP == nil {
			return nil
		}
		return []secretRef{fieldRef("smtp.password", &in.SMTP.Password)}
	},
}

func (s *SMTPSettings) normalize() error {
	var errs []error
	add := func(f string, a ...any) { errs = append(errs, fmt.Errorf(f, a...)) }
	for field, v := range map[string]string{"host": s.Host, "username": s.Username, "password_env": s.PasswordEnv,
		"from_name": s.FromName, "from_email": s.FromEmail, "subject_prefix": s.SubjectPrefix, "ca_file": s.CAFile} {
		if err := noControl(field, v); err != nil {
			errs = append(errs, err)
		}
	}
	s.Host = strings.TrimSpace(s.Host)
	switch {
	case s.Host == "":
		add("host is required")
	case !hostRe.MatchString(s.Host):
		add("host must be a host name or IP address, without a scheme or port")
	}
	if s.Security == "" {
		s.Security = "starttls"
	}
	if !slices.Contains(smtpSecurity, s.Security) {
		add("security must be one of: %s", strings.Join(smtpSecurity, ", "))
	}
	if s.Port == 0 {
		s.Port = map[string]int{"starttls": 587, "tls": 465, "none": 25}[s.Security]
	}
	if s.Port < 1 || s.Port > 65535 {
		add("port must be between 1 and 65535")
	}
	switch {
	case s.Password != "" && s.PasswordEnv != "":
		add("set password or password_env, not both")
	case s.PasswordEnv != "" && !envNameRe.MatchString(s.PasswordEnv):
		add("password_env must be an environment variable name")
	case s.Username != "" && s.Password == "" && s.PasswordEnv == "":
		add("username needs a password (or password_env)")
	case s.Username == "" && (s.Password != "" || s.PasswordEnv != ""):
		add("a password needs a username")
	}
	if s.Username != "" && s.Security == "none" {
		add(`security "none" would send the password unencrypted: use starttls or tls`)
	}
	if strings.TrimSpace(s.FromName) == "" {
		s.FromName = defaultFromName
	}
	if s.FromEmail == "" && bareAddress(s.Username) == nil {
		s.FromEmail = s.Username
	}
	switch {
	case s.FromEmail == "":
		add("from_email is required (the username is not an email address)")
	default:
		if err := bareAddress(s.FromEmail); err != nil {
			add("from_email: %v", err)
		}
	}
	seen, total := map[string]bool{}, 0
	for _, l := range []struct {
		name string
		list *[]string
	}{{"to", &s.To}, {"cc", &s.Cc}, {"bcc", &s.Bcc}} {
		var kept []string
		for i, a := range *l.list {
			a = strings.TrimSpace(a)
			if err := bareAddress(a); err != nil {
				add("%s[%d]: %v", l.name, i, err)
				continue
			}
			if k := strings.ToLower(a); !seen[k] {
				seen[k] = true
				kept = append(kept, a)
			}
		}
		*l.list = kept
		total += len(kept)
	}
	if total == 0 {
		add("at least one recipient is required (to, cc or bcc)")
	}
	if total > maxRecipients {
		add("at most %d recipients", maxRecipients)
	}
	if len(s.SubjectPrefix) > 100 {
		add("subject_prefix must be at most 100 characters")
	}
	if s.Timeout == 0 {
		s.Timeout = config.Duration(defaultSMTPTimeout)
	}
	if d := s.Timeout.D(); d < time.Second || d > time.Minute {
		add("timeout must be between 1s and 1m")
	}
	s.roots = nil
	if s.CAFile != "" {
		pem, err := os.ReadFile(s.CAFile)
		if err != nil {
			add("ca_file: %v", err)
		} else if s.roots = x509.NewCertPool(); !s.roots.AppendCertsFromPEM(pem) {
			add("ca_file: no PEM certificates in %s", s.CAFile)
		}
	}
	return errors.Join(errs...)
}

// bareAddress accepts a plain address (no display name, no brackets).
func bareAddress(s string) error {
	if s == "" {
		return errors.New("empty address")
	}
	a, err := mail.ParseAddress(s)
	if err != nil || a.Address != s || a.Name != "" {
		return fmt.Errorf("%q is not a plain email address", s)
	}
	return nil
}

func (s *SMTPSettings) recipients() []string {
	return slices.Concat(s.To, s.Cc, s.Bcc)
}

func (s *SMTPSettings) password() (string, error) {
	if s.PasswordEnv == "" {
		return s.Password, nil
	}
	if v := os.Getenv(s.PasswordEnv); v != "" {
		return v, nil
	}
	return "", fmt.Errorf("environment variable %s is not set", s.PasswordEnv)
}

type smtpChannel struct{ s *SMTPSettings }

// Send succeeds once the server accepts the message (DATA), even if it
// refused some recipients; the rest still get it.
func (c smtpChannel) Send(ctx context.Context, a Alert) error {
	return stepsErr(c.session(ctx, &a, ""), "data")
}

// stepsErr is nil when the step named done succeeded, else the first failure.
func stepsErr(steps []Step, done string) error {
	for _, st := range steps {
		if st.Name == done && st.OK {
			return nil
		}
	}
	for _, st := range steps {
		if !st.OK {
			return fmt.Errorf("%s: %s", st.Name, st.Error)
		}
	}
	return fmt.Errorf("%s did not happen", done)
}

func (c smtpChannel) Check(ctx context.Context) []Step { return c.session(ctx, nil, "") }

func (c smtpChannel) Test(ctx context.Context, a Alert, to string) ([]Step, error) {
	steps := c.session(ctx, &a, to)
	return steps, stepsErr(steps, "data")
}

// session runs one SMTP conversation: connect, TLS, EHLO, AUTH and, with
// an alert, MAIL/RCPT/DATA. Each stage is a Step; the first failure ends it
// (a rejected recipient does not, unless every one is rejected).
func (c smtpChannel) session(ctx context.Context, a *Alert, onlyTo string) (steps []Step) {
	s := c.s
	ctx, cancel := context.WithTimeout(ctx, s.Timeout.D())
	defer cancel()
	step := func(name string, fn func() (string, error)) bool {
		start := time.Now()
		detail, err := fn()
		st := Step{Name: name, OK: err == nil, Ms: time.Since(start).Milliseconds(), Detail: detail}
		if err != nil {
			st.Error = smtpErr(err)
		}
		steps = append(steps, st)
		return err == nil
	}
	addr := net.JoinHostPort(strings.Trim(s.Host, "[]"), strconv.Itoa(s.Port))
	tlsCfg := &tls.Config{ServerName: strings.Trim(s.Host, "[]"), RootCAs: s.roots, MinVersion: tls.VersionTLS12}
	var conn net.Conn
	if !step("connect", func() (string, error) {
		var d net.Dialer
		var err error
		conn, err = d.DialContext(ctx, "tcp", addr)
		if err != nil {
			return "", err
		}
		return addr, nil
	}) {
		return
	}
	defer conn.Close()
	if dl, ok := ctx.Deadline(); ok {
		conn.SetDeadline(dl)
	}
	stop := context.AfterFunc(ctx, func() { conn.SetDeadline(time.Now()) })
	defer stop()
	if s.Security == "tls" && !step("tls", func() (string, error) {
		tc := tls.Client(conn, tlsCfg)
		if err := tc.HandshakeContext(ctx); err != nil {
			return "", err
		}
		conn = tc
		return tls.VersionName(tc.ConnectionState().Version), nil
	}) {
		return
	}
	var cl *smtp.Client
	if !step("greeting", func() (string, error) {
		var err error
		cl, err = smtp.NewClient(conn, tlsCfg.ServerName)
		return "", err
	}) {
		return
	}
	defer cl.Close()
	if !step("ehlo", func() (string, error) { return "", cl.Hello(ehloName()) }) {
		return
	}
	if s.Security == "starttls" && !step("tls", func() (string, error) {
		if ok, _ := cl.Extension("STARTTLS"); !ok {
			return "", errors.New("the server does not offer STARTTLS: use security tls (port 465), or none for a local relay")
		}
		if err := cl.StartTLS(tlsCfg); err != nil {
			return "", err
		}
		st, _ := cl.TLSConnectionState()
		return "STARTTLS, " + tls.VersionName(st.Version), nil
	}) {
		return
	}
	if s.Username != "" && !step("auth", func() (string, error) {
		pw, err := s.password()
		if err != nil {
			return "", err
		}
		_, mechs := cl.Extension("AUTH")
		switch m := strings.Fields(strings.ToUpper(mechs)); {
		case slices.Contains(m, "PLAIN"):
			return "PLAIN as " + s.Username, cl.Auth(smtp.PlainAuth("", s.Username, pw, tlsCfg.ServerName))
		case slices.Contains(m, "LOGIN"):
			return "LOGIN as " + s.Username, cl.Auth(&loginAuth{s.Username, pw})
		default:
			return "", fmt.Errorf("the server offers no PLAIN or LOGIN authentication (offers %q)", mechs)
		}
	}) {
		return
	}
	if a == nil {
		step("quit", func() (string, error) { return "", cl.Quit() })
		return
	}
	rcpts := s.recipients()
	if onlyTo != "" {
		rcpts = []string{onlyTo}
	}
	msg := buildMessage(s, *a, onlyTo)
	if !step("mail from", func() (string, error) { return s.FromEmail, cl.Mail(s.FromEmail) }) {
		return
	}
	accepted := 0
	for _, r := range rcpts {
		if step("rcpt to", func() (string, error) { return r, cl.Rcpt(r) }) {
			accepted++
		}
	}
	if accepted == 0 {
		return
	}
	if !step("data", func() (string, error) {
		w, err := cl.Data()
		if err != nil {
			return "", err
		}
		if _, err := w.Write(msg); err != nil {
			return "", err
		}
		return fmt.Sprintf("%d bytes to %d recipient(s)", len(msg), accepted), w.Close()
	}) {
		return
	}
	step("quit", func() (string, error) { return "", cl.Quit() })
	return
}

// smtpErr makes an SMTP or network error readable.
func smtpErr(err error) string {
	msg := err.Error()
	var ne net.Error
	if errors.As(err, &ne) && ne.Timeout() {
		return "timed out: " + msg
	}
	return msg
}

func ehloName() string {
	if h, err := os.Hostname(); err == nil && h != "" && !strings.ContainsAny(h, " \t") {
		return h
	}
	return "localhost"
}

// loginAuth is AUTH LOGIN, for servers that do not offer PLAIN. Like
// smtp.PlainAuth it refuses to send credentials without TLS.
type loginAuth struct{ user, pass string }

func (l *loginAuth) Start(srv *smtp.ServerInfo) (string, []byte, error) {
	if !srv.TLS {
		return "", nil, errors.New("unencrypted connection")
	}
	return "LOGIN", nil, nil
}

func (l *loginAuth) Next(from []byte, more bool) ([]byte, error) {
	if !more {
		return nil, nil
	}
	switch strings.ToLower(strings.TrimSuffix(string(from), ":")) {
	case "username":
		return []byte(l.user), nil
	case "password":
		return []byte(l.pass), nil
	}
	return nil, fmt.Errorf("unexpected server challenge %q", from)
}

// buildMessage is a MIME message with a plain-text and an HTML part. Bcc is
// never written; with onlyTo (a test to one address) only that address is.
func buildMessage(s *SMTPSettings, a Alert, onlyTo string) []byte {
	prefix := s.SubjectPrefix
	if prefix == "" {
		prefix = "[fluid-agent " + a.Agent + "]"
	}
	subject := strings.TrimSpace(prefix + " " + a.Title)
	var b bytes.Buffer
	hdr := func(k, v string) { fmt.Fprintf(&b, "%s: %s\r\n", k, v) }
	hdr("From", (&mail.Address{Name: s.FromName, Address: s.FromEmail}).String())
	if onlyTo != "" {
		hdr("To", onlyTo)
	} else {
		if len(s.To) > 0 {
			hdr("To", strings.Join(s.To, ", "))
		} else {
			hdr("To", "undisclosed-recipients:;")
		}
		if len(s.Cc) > 0 {
			hdr("Cc", strings.Join(s.Cc, ", "))
		}
	}
	hdr("Subject", mime.QEncoding.Encode("utf-8", subject))
	hdr("Date", a.At.Format(time.RFC1123Z))
	hdr("Message-ID", "<"+randomHex(12)+"@"+ehloName()+">")
	hdr("MIME-Version", "1.0")
	hdr("Auto-Submitted", "auto-generated")
	hdr("X-Auto-Response-Suppress", "All")
	hdr("X-Fluid-Alert", string(a.Type))
	hdr("X-Fluid-Severity", string(a.Severity))
	boundary := "fluid-" + randomHex(12)
	hdr("Content-Type", `multipart/alternative; boundary="`+boundary+`"`)
	b.WriteString("\r\n")
	part := func(ctype, body string) {
		fmt.Fprintf(&b, "--%s\r\nContent-Type: %s; charset=utf-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n", boundary, ctype)
		qw := quotedprintable.NewWriter(&b)
		qw.Write([]byte(body))
		qw.Close()
		b.WriteString("\r\n")
	}
	part("text/plain", alertText(a))
	part("text/html", alertHTML(a))
	fmt.Fprintf(&b, "--%s--\r\n", boundary)
	return b.Bytes()
}

func alertText(a Alert) string {
	var b strings.Builder
	fmt.Fprintf(&b, "%s\n\n%s\n\n", a.Title, a.Summary)
	for _, d := range a.Details {
		fmt.Fprintf(&b, "%s: %s\n", d[0], d[1])
	}
	fmt.Fprintf(&b, "\nAgent: %s\nSeverity: %s\nTime: %s\n", a.Agent, a.Severity, a.At.Format(time.RFC3339))
	return strings.ReplaceAll(b.String(), "\n", "\r\n")
}

var severityColour = map[Severity]string{SeverityInfo: "#0c66e4", SeverityOK: "#1f845a", SeverityWarning: "#a54800", SeverityCritical: "#c9372c"}

func alertHTML(a Alert) string {
	var b strings.Builder
	e := html.EscapeString
	fmt.Fprintf(&b, `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;font-size:14px;color:#172b4d">`)
	fmt.Fprintf(&b, `<div style="border-left:4px solid %s;padding:4px 12px;margin-bottom:12px"><div style="font-size:12px;text-transform:uppercase;color:%s">%s · %s</div><h2 style="margin:4px 0">%s</h2></div>`,
		severityColour[a.Severity], severityColour[a.Severity], e(string(a.Severity)), e(a.Agent), e(a.Title))
	fmt.Fprintf(&b, `<p style="white-space:pre-wrap">%s</p>`, e(a.Summary))
	if len(a.Details) > 0 {
		b.WriteString(`<table style="border-collapse:collapse">`)
		for _, d := range a.Details {
			fmt.Fprintf(&b, `<tr><td style="padding:2px 12px 2px 0;color:#626f86;vertical-align:top">%s</td><td style="padding:2px 0;font-family:monospace;white-space:pre-wrap">%s</td></tr>`, e(d[0]), e(d[1]))
		}
		b.WriteString(`</table>`)
	}
	fmt.Fprintf(&b, `<p style="color:#626f86;font-size:12px;margin-top:16px">%s · fluid-agent</p></div>`, e(a.At.Format(time.RFC1123)))
	return b.String()
}

func randomHex(n int) string {
	b := make([]byte, n)
	rand.Read(b)
	return hex.EncodeToString(b)
}
