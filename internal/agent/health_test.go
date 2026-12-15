package agent

import (
	"encoding/json"
	"net/http"
	"testing"
)

func TestHealthReport(t *testing.T) {
	sa := serveApp(t, nil)
	get := func() HealthReport {
		t.Helper()
		req, _ := http.NewRequest("GET", "http://"+sa.addrs["admin"]+"/api/health", nil)
		req.Header.Set("Authorization", "Bearer "+editorToken)
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		if resp.StatusCode != 200 {
			t.Fatalf("status %d", resp.StatusCode)
		}
		var rep HealthReport
		if err := json.NewDecoder(resp.Body).Decode(&rep); err != nil {
			t.Fatal(err)
		}
		return rep
	}

	rep := get()
	if !rep.Healthy || !rep.Database.OK || rep.Draining || len(rep.Listeners) != 3 {
		t.Fatalf("want healthy with 3 listeners: %+v", rep)
	}
	for i, name := range []string{"proxy", "webhook", "admin"} {
		l := rep.Listeners[i]
		if l.Name != name || !l.Live || !l.Ready || l.Error != "" || l.Addr != "127.0.0.1:0" || l.URL != "http://"+sa.addrs[name] {
			t.Errorf("%s: %+v", name, l)
		}
	}

	// draining: still live, no longer ready
	sa.draining.Store(true)
	rep = get()
	sa.draining.Store(false)
	if rep.Healthy || !rep.Draining {
		t.Fatalf("draining must be unhealthy: %+v", rep)
	}
	for _, l := range rep.Listeners {
		if !l.Live || l.Ready {
			t.Errorf("%s while draining: live=%v ready=%v", l.Name, l.Live, l.Ready)
		}
	}

	// unauthenticated: refused like the rest of the API
	resp, _ := http.Get("http://" + sa.addrs["admin"] + "/api/health")
	if resp.StatusCode != 401 {
		t.Fatalf("without a token: %d", resp.StatusCode)
	}
}
