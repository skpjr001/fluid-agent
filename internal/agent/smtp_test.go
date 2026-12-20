package agent

import (
	"bufio"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/base64"
	"encoding/pem"
	"math/big"
	"mime"
	"net"
	"net/mail"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

// fakeSMTP is a small SMTP server for tests: STARTTLS or implicit TLS,
// AUTH PLAIN and/or LOGIN, and recipients containing "reject" refused.
type fakeSMTP struct {
	t        *testing.T
	ln       net.Listener
	tlsCfg   *tls.Config
	caFile   string
	implicit bool
	mechs    string // advertised AUTH mechanisms
	user     string
	pass     string

	mu   sync.Mutex
	msgs []fakeMsg
}

type fakeMsg struct {
	From  string
	Rcpts []string
	Data  string
	User  string
}

func newFakeSMTP(t *testing.T, implicit bool, mechs string) *fakeSMTP {
	t.Helper()
	key, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	tmpl := &x509.Certificate{SerialNumber: big.NewInt(1), Subject: pkix.Name{CommonName: "fake smtp"},
		NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(time.Hour),
		IPAddresses: []net.IP{net.ParseIP("127.0.0.1")}, DNSNames: []string{"localhost"},
		KeyUsage: x509.KeyUsageDigitalSignature | x509.KeyUsageCertSign, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
		IsCA: true, BasicConstraintsValid: true}
	der, err := x509.CreateCertificate(rand.Reader, tmpl, tmpl, &key.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	certPEM := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der})
	kb, _ := x509.MarshalECPrivateKey(key)
	cert, _ := tls.X509KeyPair(certPEM, pem.EncodeToMemory(&pem.Block{Type: "EC PRIVATE KEY", Bytes: kb}))
	f := &fakeSMTP{t: t, tlsCfg: &tls.Config{Certificates: []tls.Certificate{cert}}, implicit: implicit, mechs: mechs,
		user: "alerts@example.com", pass: "smtp-secret-pw"}
	f.caFile = filepath.Join(t.TempDir(), "ca.pem")
	os.WriteFile(f.caFile, certPEM, 0o600)
	f.ln, err = net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	if implicit {
		f.ln = tls.NewListener(f.ln, f.tlsCfg)
	}
	go f.serve()
	t.Cleanup(func() { f.ln.Close() })
	return f
}

func (f *fakeSMTP) port() int { return f.ln.Addr().(*net.TCPAddr).Port }

func (f *fakeSMTP) messages() []fakeMsg {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]fakeMsg(nil), f.msgs...)
}

func (f *fakeSMTP) serve() {
	for {
		c, err := f.ln.Accept()
		if err != nil {
			return
		}
		go f.handle(c)
	}
}

func (f *fakeSMTP) handle(c net.Conn) {
	defer c.Close()
	c.SetDeadline(time.Now().Add(10 * time.Second))
	r, w := bufio.NewReader(c), bufio.NewWriter(c)
	say := func(s string) { w.WriteString(s + "\r\n"); w.Flush() }
	read := func() string { l, _ := r.ReadString('\n'); return strings.TrimRight(l, "\r\n") }
	secure := f.implicit
	var m fakeMsg
	var authed string
	say("220 fake ESMTP")
	for {
		line := read()
		cmd := strings.ToUpper(line)
		switch {
		case line == "":
			return
		case strings.HasPrefix(cmd, "EHLO"):
			w.WriteString("250-fake\r\n")
			if !secure {
				w.WriteString("250-STARTTLS\r\n")
			}
			if secure && f.mechs != "" {
				w.WriteString("250-AUTH " + f.mechs + "\r\n")
			}
			say("250 8BITMIME")
		case cmd == "STARTTLS":
			say("220 go ahead")
			tc := tls.Server(c, f.tlsCfg)
			if tc.Handshake() != nil {
				return
			}
			c, secure = tc, true
			r, w = bufio.NewReader(c), bufio.NewWriter(c)
		case strings.HasPrefix(cmd, "AUTH PLAIN"):
			b, _ := base64.StdEncoding.DecodeString(strings.TrimSpace(line[len("AUTH PLAIN"):]))
			parts := strings.Split(string(b), "\x00")
			if len(parts) == 3 && parts[1] == f.user && parts[2] == f.pass {
				authed = parts[1]
				say("235 ok")
			} else {
				say("535 5.7.8 Authentication credentials invalid")
			}
		case cmd == "AUTH LOGIN":
			say("334 " + base64.StdEncoding.EncodeToString([]byte("Username:")))
			u, _ := base64.StdEncoding.DecodeString(read())
			say("334 " + base64.StdEncoding.EncodeToString([]byte("Password:")))
			p, _ := base64.StdEncoding.DecodeString(read())
			if string(u) == f.user && string(p) == f.pass {
				authed = string(u)
				say("235 ok")
			} else {
				say("535 5.7.8 Authentication credentials invalid")
			}
		case strings.HasPrefix(cmd, "MAIL FROM:"):
			if f.mechs != "" && authed == "" {
				say("530 5.7.0 Authentication required")
				continue
			}
			from, _, _ := strings.Cut(line[len("MAIL FROM:"):], ">") // drop parameters such as BODY=8BITMIME
			m = fakeMsg{From: strings.Trim(from, "< "), User: authed}
			say("250 ok")
		case strings.HasPrefix(cmd, "RCPT TO:"):
			to := strings.Trim(line[len("RCPT TO:"):], "<> ")
			if strings.Contains(to, "reject") {
				say("550 5.1.1 no such user")
				continue
			}
			m.Rcpts = append(m.Rcpts, to)
			say("250 ok")
		case cmd == "DATA":
			say("354 go ahead")
			var b strings.Builder
			for {
				l := read()
				if l == "." {
					break
				}
				b.WriteString(l + "\r\n")
			}
			m.Data = b.String()
			f.mu.Lock()
			f.msgs = append(f.msgs, m)
			f.mu.Unlock()
			say("250 queued")
		case cmd == "QUIT":
			say("221 bye")
			return
		default:
			say("250 ok")
		}
	}
}

// smtpIntegration is an integration for f.
func (f *fakeSMTP) integration(id string, mutate ...func(*SMTPSettings)) *Integration {
	security := "starttls"
	if f.implicit {
		security = "tls"
	}
	s := &SMTPSettings{Host: "127.0.0.1", Port: f.port(), Security: security, CAFile: f.caFile,
		Username: f.user, Password: f.pass, FromName: "Fluid Agent – Mumbai",
		To: []string{"ops@example.com"}, Cc: []string{"lead@example.com"}, Bcc: []string{"audit@example.com"}}
	for _, m := range mutate {
		m(s)
	}
	return &Integration{ID: id, Type: "smtp", SMTP: s}
}

func TestSMTPDefaultsAndValidation(t *testing.T) {
	in := &Integration{ID: "mail", Type: "smtp", SMTP: &SMTPSettings{Host: "smtp.example.com", Username: "alerts@example.com", Password: "pw",
		To: []string{"ops@example.com", "OPS@example.com"}, Cc: []string{"ops@example.com"}}}
	if err := in.normalize(); err != nil {
		t.Fatal(err)
	}
	s := in.SMTP
	if s.Port != 587 || s.Security != "starttls" || s.FromName != "Fluid Agent" || s.FromEmail != "alerts@example.com" || s.Timeout.D() != 10*time.Second {
		t.Fatalf("defaults: %+v", s)
	}
	if len(s.To) != 1 || len(s.Cc) != 0 {
		t.Fatalf("duplicates kept: to %v cc %v", s.To, s.Cc)
	}
	if !in.wants(AlertStartup) || !in.wants(AlertDeadLetters) {
		t.Fatal("every alert defaults to on")
	}
	in.Alerts = map[AlertType]bool{AlertStartup: false}
	if in.wants(AlertStartup) || !in.wants(AlertRestart) {
		t.Fatal("alert switches")
	}

	for name, c := range map[string]struct {
		mutate func(*Integration)
		want   string
	}{
		"no recipients":   {func(i *Integration) { i.SMTP.To = nil }, "at least one recipient"},
		"bad address":     {func(i *Integration) { i.SMTP.To = []string{"Ops <ops@example.com>"} }, "not a plain email address"},
		"header inject":   {func(i *Integration) { i.SMTP.FromName = "x\r\nBcc: evil@example.com" }, "line breaks"},
		"no from":         {func(i *Integration) { i.SMTP.Username, i.SMTP.Password = "relay-user", "pw" }, "from_email is required"},
		"plain password":  {func(i *Integration) { i.SMTP.Security = "none" }, "unencrypted"},
		"both passwords":  {func(i *Integration) { i.SMTP.PasswordEnv = "SMTP_PW" }, "not both"},
		"no password":     {func(i *Integration) { i.SMTP.Password = "" }, "needs a password"},
		"unknown alert":   {func(i *Integration) { i.Alerts = map[AlertType]bool{"nope": true} }, `unknown alert "nope"`},
		"unknown type":    {func(i *Integration) { i.Type = "pigeon" }, "type must be one of"},
		"settings needed": {func(i *Integration) { i.SMTP = nil }, "smtp: settings are required"},
		"host with port":  {func(i *Integration) { i.SMTP.Host = "smtp.example.com:587" }, "without a scheme or port"},
		"reserved id":     {func(i *Integration) { i.ID = "types" }, "reserved"},
	} {
		i := &Integration{ID: "mail", Type: "smtp", SMTP: &SMTPSettings{Host: "smtp.example.com", Username: "alerts@example.com", Password: "pw", To: []string{"ops@example.com"}}}
		c.mutate(i)
		if err := i.normalize(); err == nil || !strings.Contains(err.Error(), c.want) {
			t.Errorf("%s: got %v, want %q", name, err, c.want)
		}
	}
}

func TestSMTPSendsOverSTARTTLSWithCcAndHiddenBcc(t *testing.T) {
	f := newFakeSMTP(t, false, "PLAIN LOGIN")
	in := f.integration("mail", func(s *SMTPSettings) { s.To = append(s.To, "reject-me@example.com") })
	if err := in.normalize(); err != nil {
		t.Fatal(err)
	}
	a := Alert{Type: AlertHealth, Severity: SeverityCritical, Title: "Health check failing: database", Summary: "boom",
		Details: [][2]string{{"Error", "disk full"}}, Agent: "mumbai-1", At: time.Now()}
	if err := in.channel().Send(t.Context(), a); err != nil {
		t.Fatal(err)
	}
	msgs := f.messages()
	if len(msgs) != 1 {
		t.Fatalf("%d messages", len(msgs))
	}
	m := msgs[0]
	if m.User != "alerts@example.com" || m.From != "alerts@example.com" {
		t.Fatalf("auth/from: %+v", m)
	}
	if strings.Join(m.Rcpts, ",") != "ops@example.com,lead@example.com,audit@example.com" {
		t.Fatalf("recipients (the rejected one left out): %v", m.Rcpts)
	}
	msg, err := mail.ReadMessage(strings.NewReader(m.Data))
	if err != nil {
		t.Fatal(err)
	}
	from, _ := mail.ParseAddress(msg.Header.Get("From"))
	if from.Name != "Fluid Agent – Mumbai" || from.Address != "alerts@example.com" {
		t.Errorf("From: %q", msg.Header.Get("From"))
	}
	if msg.Header.Get("Cc") != "lead@example.com" || !strings.Contains(msg.Header.Get("To"), "ops@example.com") {
		t.Errorf("To/Cc: %q / %q", msg.Header.Get("To"), msg.Header.Get("Cc"))
	}
	if strings.Contains(m.Data, "audit@example.com") || msg.Header.Get("Bcc") != "" {
		t.Error("Bcc must never appear in the message")
	}
	subj, _ := new(mime.WordDecoder).DecodeHeader(msg.Header.Get("Subject"))
	if subj != "[fluid-agent mumbai-1] Health check failing: database" {
		t.Errorf("Subject: %q", subj)
	}
	if msg.Header.Get("X-Fluid-Alert") != "health" || !strings.Contains(m.Data, "disk full") {
		t.Errorf("body/headers: %s", m.Data)
	}
}

func TestSMTPImplicitTLSWithLoginAuth(t *testing.T) {
	f := newFakeSMTP(t, true, "LOGIN")
	in := f.integration("mail")
	if err := in.normalize(); err != nil {
		t.Fatal(err)
	}
	steps := in.channel().Check(t.Context())
	names := []string{}
	for _, s := range steps {
		if !s.OK {
			t.Fatalf("%s: %s", s.Name, s.Error)
		}
		names = append(names, s.Name)
	}
	if strings.Join(names, ",") != "connect,tls,greeting,ehlo,auth,quit" {
		t.Fatalf("steps: %v", names)
	}
	if !strings.HasPrefix(steps[4].Detail, "LOGIN") || len(f.messages()) != 0 {
		t.Fatalf("check must authenticate with LOGIN and send nothing: %+v", steps)
	}
}

func TestSMTPFailuresAreReportedByStep(t *testing.T) {
	f := newFakeSMTP(t, false, "PLAIN")
	wrong := f.integration("mail", func(s *SMTPSettings) { s.Password = "wrong-password" })
	wrong.normalize()
	steps := wrong.channel().Check(t.Context())
	last := steps[len(steps)-1]
	if last.Name != "auth" || last.OK || !strings.Contains(last.Error, "535") {
		t.Fatalf("wrong password: %+v", steps)
	}
	untrusted := f.integration("mail", func(s *SMTPSettings) { s.CAFile = "" })
	untrusted.normalize()
	steps = untrusted.channel().Check(t.Context())
	if last := steps[len(steps)-1]; last.Name != "tls" || last.OK || !strings.Contains(last.Error, "certificate") {
		t.Fatalf("untrusted certificate must fail: %+v", steps)
	}
	f.ln.Close()
	steps = f.integration("mail").channel().Check(t.Context())
	if steps[0].Name != "connect" || steps[0].OK {
		t.Fatalf("closed server: %+v", steps)
	}
	t.Setenv("SMTP_TEST_PW", "")
	env := f.integration("mail", func(s *SMTPSettings) { s.Password, s.PasswordEnv = "", "SMTP_TEST_PW" })
	if err := env.normalize(); err != nil {
		t.Fatal(err)
	}
	if _, err := env.SMTP.password(); err == nil || !strings.Contains(err.Error(), "SMTP_TEST_PW is not set") {
		t.Fatalf("missing env: %v", err)
	}
}

// writeIntegration saves an integration file for the test app.
func (ta *testApp) writeIntegration(in *Integration) {
	ta.t.Helper()
	ta.writeJSON("integrations/"+in.ID+".json", in)
}

func TestIntegrationAPI(t *testing.T) {
	ta := newTestApp(t, nil)
	f := newFakeSMTP(t, false, "PLAIN")
	in := f.integration("ops-email")
	body := map[string]any{"id": in.ID, "type": "smtp", "alerts": map[string]bool{"startup": false}, "smtp": in.SMTP}

	code, b := ta.api("POST", "/api/integrations?dry_run", editorToken, body)
	if code != 200 || strings.Contains(string(b), f.pass) {
		t.Fatalf("dry run: %d %s", code, b)
	}
	if code, b := ta.api("POST", "/api/integrations", editorToken, body); code != 201 || strings.Contains(string(b), f.pass) {
		t.Fatalf("create: %d %s", code, b)
	}
	saved, _ := os.ReadFile(filepath.Join(ta.dir, "integrations", "ops-email.json"))
	if !strings.Contains(string(saved), f.pass) || !strings.Contains(string(saved), "integration.schema.json") {
		t.Fatalf("file: %s", saved)
	}
	for _, tok := range []string{viewerToken, editorToken} {
		_, b := ta.api("GET", "/api/integrations/ops-email", tok, nil)
		if strings.Contains(string(b), f.pass) || !strings.Contains(string(b), Mask) {
			t.Fatalf("password must be masked: %s", b)
		}
		_, b = ta.api("GET", "/api/config", tok, nil)
		if strings.Contains(string(b), f.pass) || !strings.Contains(string(b), "integrations/ops-email.json") {
			t.Fatalf("config view: %s", b)
		}
	}

	code, b = ta.api("GET", "/api/integrations/types", viewerToken, nil)
	var types struct {
		Types  []ChannelType `json:"types"`
		Alerts []AlertInfo   `json:"alerts"`
	}
	mustJSON(t, b, &types)
	if code != 200 || len(types.Types) != 2 || types.Types[0].Type != "smtp" || types.Types[1].Type != "webhook" || len(types.Alerts) != len(AlertCatalog) {
		t.Fatalf("types: %d %s", code, b)
	}

	// a masked password sent back keeps the stored one
	edit := map[string]any{"type": "smtp", "smtp": map[string]any{"host": "127.0.0.1", "port": f.port(), "ca_file": f.caFile,
		"username": f.user, "password": Mask, "to": []string{"new@example.com"}}}
	if code, b := ta.api("PUT", "/api/integrations/ops-email", editorToken, edit); code != 200 {
		t.Fatalf("edit: %d %s", code, b)
	}
	if ta.store.Integration("ops-email").SMTP.Password != f.pass {
		t.Fatal("masked password replaced the stored one")
	}

	if code, _ := ta.api("POST", "/api/integrations/ops-email/test", viewerToken, nil); code != 403 {
		t.Fatalf("viewer test: %d", code)
	}
	code, b = ta.api("POST", "/api/integrations/ops-email/test", editorToken, map[string]any{"to": "me@example.com"})
	var res struct {
		OK    bool   `json:"ok"`
		Steps []Step `json:"steps"`
	}
	mustJSON(t, b, &res)
	if code != 200 || !res.OK {
		t.Fatalf("test: %d %s", code, b)
	}
	if m := f.messages(); len(m) != 1 || strings.Join(m[0].Rcpts, ",") != "me@example.com" || !strings.Contains(m[0].Data, "Test alert") {
		t.Fatalf("test message: %+v", m)
	}
	if code, _ := ta.api("POST", "/api/integrations/ops-email/test", editorToken, nil); code != 429 {
		t.Fatalf("second test within 10s: %d", code)
	}

	// unsaved settings: a wrong password is tested, not saved
	ta.alerts.lastTest.Store(0)
	unsaved := map[string]any{"config": map[string]any{"type": "smtp", "smtp": map[string]any{"host": "127.0.0.1", "port": f.port(),
		"ca_file": f.caFile, "username": f.user, "password": "not-it", "to": []string{"x@example.com"}}}}
	_, b = ta.api("POST", "/api/integrations/ops-email/test", editorToken, unsaved)
	mustJSON(t, b, &res)
	if res.OK || res.Steps[len(res.Steps)-1].Name != "auth" {
		t.Fatalf("unsaved wrong password: %s", b)
	}
	if ta.store.Integration("ops-email").SMTP.Password != f.pass {
		t.Fatal("testing unsaved settings changed the saved ones")
	}

	code, b = ta.api("GET", "/api/integrations/ops-email/check", viewerToken, nil)
	if code != 200 || !strings.Contains(string(b), `"ok": true`) {
		t.Fatalf("check: %d %s", code, b)
	}
	_, b = ta.api("GET", "/api/health", viewerToken, nil)
	var hr HealthReport
	mustJSON(t, b, &hr)
	if len(hr.Integrations) != 1 || !hr.Integrations[0].OK || hr.Integrations[0].ID != "ops-email" {
		t.Fatalf("health: %s", b)
	}

	if code, b := ta.api("PUT", "/api/alerts?dry_run", editorToken, map[string]any{"cooldown": "48h"}); code != 400 {
		t.Fatalf("alerts dry run: %d %s", code, b)
	}
	if code, b := ta.api("PUT", "/api/alerts", editorToken, map[string]any{"agent_name": "mumbai-1", "cooldown": "5m"}); code != 200 || !strings.Contains(string(b), `"agent_name": "mumbai-1"`) {
		t.Fatalf("alerts: %d %s", code, b)
	}
	if code, _ := ta.api("DELETE", "/api/integrations/ops-email", editorToken, nil); code != 204 {
		t.Fatalf("delete: %d", code)
	}
}

func TestAlertsQueueCooldownAndSwitches(t *testing.T) {
	ta := newTestApp(t, nil)
	f := newFakeSMTP(t, false, "PLAIN")
	ta.writeIntegration(f.integration("all"))
	quiet := f.integration("no-dead", func(s *SMTPSettings) { s.To = []string{"quiet@example.com"}; s.Cc, s.Bcc = nil, nil })
	quiet.Alerts = map[AlertType]bool{AlertDeadLetters: false}
	ta.writeIntegration(quiet)
	off := f.integration("off")
	off.Disabled = true
	ta.writeIntegration(off)

	d := Delivery{Route: "razorpay", Target: "https://down.example/cb", Attempts: 8}
	ta.alerts.deadLetter(d, "connection refused")
	ta.alerts.deadLetter(d, "connection refused") // within the cooldown
	ta.alerts.Emit(Alert{Type: AlertStartup, Title: "Started"}, nil)
	ta.alerts.sendDue(t.Context())

	byRcpt := map[string][]string{}
	for _, m := range f.messages() {
		msg, _ := mail.ReadMessage(strings.NewReader(m.Data))
		byRcpt[m.Rcpts[0]] = append(byRcpt[m.Rcpts[0]], msg.Header.Get("X-Fluid-Alert"))
	}
	if strings.Join(byRcpt["ops@example.com"], ",") != "dead_letters,startup" {
		t.Errorf("integration all: %v", byRcpt["ops@example.com"])
	}
	if strings.Join(byRcpt["quiet@example.com"], ",") != "startup" {
		t.Errorf("integration no-dead (dead letters off): %v", byRcpt["quiet@example.com"])
	}
	hist, _ := ta.alerts.History(t.Context(), 10)
	for _, h := range hist {
		if h.Integration == "off" || h.Status != "sent" {
			t.Errorf("history: %+v", h)
		}
	}

	// the master switch
	ta.writeJSON("alerts.json", AlertSettings{Disabled: true})
	ta.alerts.Emit(Alert{Type: AlertShutdown, Title: "x"}, nil)
	if h, _ := ta.alerts.History(t.Context(), 10); len(h) != len(hist) {
		t.Fatal("alerts.json disabled must stop every alert")
	}
}

func TestAlertsRetryThenGiveUp(t *testing.T) {
	ta := newTestApp(t, nil)
	f := newFakeSMTP(t, false, "PLAIN")
	ta.writeIntegration(f.integration("mail"))
	f.ln.Close() // the mail server is down
	ta.alerts.Emit(Alert{Type: AlertStartup, Title: "Started"}, nil)
	ta.alerts.sendDue(t.Context())
	h, _ := ta.alerts.History(t.Context(), 1)
	if h[0].Status != "pending" || h[0].Attempts != 1 || !strings.Contains(h[0].LastError, "connect") {
		t.Fatalf("after a failed send: %+v", h[0])
	}
	_, b := ta.api("GET", "/api/health", viewerToken, nil)
	if !strings.Contains(string(b), `"last_error"`) {
		t.Fatalf("health must show the failed send: %s", b)
	}
	ta.db.Exec(`UPDATE alerts SET attempts=?, next_at=0`, alertMaxAttempts-1)
	ta.alerts.sendDue(t.Context())
	if h, _ := ta.alerts.History(t.Context(), 1); h[0].Status != "failed" {
		t.Fatalf("gives up after %d attempts: %+v", alertMaxAttempts, h[0])
	}
}

func TestRestartAfterCrashIsToldApart(t *testing.T) {
	ta := newTestApp(t, nil)
	f := newFakeSMTP(t, false, "PLAIN")
	ta.writeIntegration(f.integration("restarts"))
	startupOnly := f.integration("startup-only", func(s *SMTPSettings) { s.To = []string{"s@example.com"}; s.Cc, s.Bcc = nil, nil })
	startupOnly.Alerts = map[AlertType]bool{AlertRestart: false}
	ta.writeIntegration(startupOnly)

	// a heartbeat left behind: the previous run did not stop cleanly
	os.WriteFile(ta.alerts.beatFile, []byte(strconv.FormatInt(time.Now().Add(-7*time.Minute).UnixMilli(), 10)), 0o640)
	ta.alerts.prepare()
	if !ta.alerts.unclean {
		t.Fatal("not detected as unclean")
	}
	ta.alerts.startedUp()
	ta.alerts.sendDue(t.Context())
	got := map[string]string{}
	for _, m := range f.messages() {
		msg, _ := mail.ReadMessage(strings.NewReader(m.Data))
		got[m.Rcpts[0]] += msg.Header.Get("X-Fluid-Alert") + " "
		if !strings.Contains(m.Data, "7m") {
			t.Errorf("downtime missing: %s", m.Data)
		}
	}
	if got["ops@example.com"] != "restart " || got["s@example.com"] != "startup " {
		t.Fatalf("restart to those who want it, startup to the rest: %v", got)
	}

	// a clean stop removes the heartbeat: the next start is a plain startup
	ta.alerts.stopped()
	a2 := newAlerter(ta.App)
	a2.prepare()
	if a2.unclean {
		t.Fatal("clean stop seen as a crash")
	}
}

func TestHealthAlertsAfterRepeatedFailuresAndOnRecovery(t *testing.T) {
	ta := newTestApp(t, nil)
	f := newFakeSMTP(t, false, "PLAIN")
	ta.writeIntegration(f.integration("mail"))
	other := f.integration("other", func(s *SMTPSettings) { s.To = []string{"o@example.com"}; s.Cc, s.Bcc = nil, nil })
	ta.writeIntegration(other)

	al := ta.alerts
	al.observe("database", "", false, "disk I/O error")
	if h, _ := al.History(t.Context(), 10); len(h) != 0 {
		t.Fatal("one failure must not alert")
	}
	al.observe("database", "", false, "disk I/O error")
	al.observe("database", "", false, "disk I/O error")
	al.observe("database", "", true, "")
	h, _ := al.History(t.Context(), 10)
	var titles []string
	for _, r := range h {
		if r.Integration == "mail" {
			titles = append([]string{r.Title}, titles...)
		}
	}
	if strings.Join(titles, " | ") != "Health check failing: database | Health check recovered: database" {
		t.Fatalf("health alerts: %v", titles)
	}

	// an integration's own failure goes out through the others only
	al.observe("integration other", "other", false, "auth: 535")
	al.observe("integration other", "other", false, "auth: 535")
	h, _ = al.History(t.Context(), 1)
	if h[0].Integration != "mail" || h[0].Title != "Health check failing: integration other" {
		t.Fatalf("integration failure: %+v", h[0])
	}
}

func TestConfigErrorAndShutdownAlerts(t *testing.T) {
	ta := newTestApp(t, nil)
	f := newFakeSMTP(t, false, "PLAIN")
	ta.writeIntegration(f.integration("mail"))
	ta.alerts.startedUp()
	before, _ := ta.alerts.History(t.Context(), 100)
	os.WriteFile(filepath.Join(ta.dir, "webhooks", "broken.json"), []byte("{"), 0o640)
	ta.store.Reload(true)
	ta.store.Reload(true) // the same error again: no second alert
	h, _ := ta.alerts.History(t.Context(), 100)
	if len(h) != len(before)+1 || h[0].Title != "Config file invalid: webhooks/broken.json" {
		t.Fatalf("config error alert: %+v", h)
	}

	start := time.Now()
	ta.alerts.shutdown("SIGTERM", 5*time.Second)
	if h, _ := ta.alerts.History(t.Context(), 1); h[0].Type != AlertShutdown || h[0].Status != "sent" {
		t.Fatalf("shutdown alert: %+v", h[0])
	}
	f.ln.Close()
	ta.alerts.shutdown("SIGTERM", 2*time.Second)
	if time.Since(start) > 6*time.Second {
		t.Fatal("shutdown alert must not hold up the stop")
	}
	if h, _ := ta.alerts.History(t.Context(), 1); h[0].Status != "pending" {
		t.Fatalf("a shutdown alert that failed is queued for the next start: %+v", h[0])
	}
}
