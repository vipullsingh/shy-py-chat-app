package account

import (
	"bufio"
	"context"
	"net"
	"strings"
	"testing"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/config"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/coretest"
)

// fakeSMTP is a one-connection SMTP server on localhost that keeps what it was sent.
func fakeSMTP(t *testing.T) (host, port string, got func() (from, to, data string)) {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { ln.Close() })
	type mail struct{ from, to, data string }
	done := make(chan mail, 1)
	go func() {
		conn, err := ln.Accept()
		if err != nil {
			return
		}
		defer conn.Close()
		r, say := bufio.NewReader(conn), func(s string) { _, _ = conn.Write([]byte(s + "\r\n")) }
		var m mail
		say("220 test ESMTP")
		for {
			line, err := r.ReadString('\n')
			if err != nil {
				return
			}
			cmd := strings.ToUpper(strings.TrimSpace(line))
			switch {
			case strings.HasPrefix(cmd, "EHLO"), strings.HasPrefix(cmd, "HELO"):
				say("250 test")
			case strings.HasPrefix(cmd, "MAIL FROM:"):
				m.from = strings.TrimSpace(line[len("MAIL FROM:"):])
				say("250 ok")
			case strings.HasPrefix(cmd, "RCPT TO:"):
				m.to = strings.TrimSpace(line[len("RCPT TO:"):])
				say("250 ok")
			case cmd == "DATA":
				say("354 go")
				var b strings.Builder
				for {
					l, err := r.ReadString('\n')
					if err != nil || l == ".\r\n" {
						break
					}
					b.WriteString(l)
				}
				m.data = b.String()
				say("250 ok")
			case cmd == "QUIT":
				say("221 bye")
				done <- m
				return
			default:
				say("502 no")
			}
		}
	}()
	host, port, _ = net.SplitHostPort(ln.Addr().String())
	return host, port, func() (string, string, string) { m := <-done; return m.from, m.to, m.data }
}

func TestEmailCodeIsSentBySMTP(t *testing.T) {
	host, port, got := fakeSMTP(t)
	s, err := newSMTPSender(config.Mail{Host: host, Port: port, From: "ShyPy <no-reply@shypy.in>"}, func() int { return 10 })
	if err != nil {
		t.Fatal(err)
	}
	if s.Supports("phone") || !s.Supports("email") {
		t.Fatal("SMTP sends email codes only")
	}
	if err := s.SendCode(context.Background(), "phone", "+919876543210", "111111"); err == nil {
		t.Fatal("a phone code must not be reported as sent")
	}
	if err := s.SendCode(context.Background(), "email", "asha@example.com", "482913"); err != nil {
		t.Fatal(err)
	}
	from, to, data := got()
	if !strings.Contains(from, "<no-reply@shypy.in>") || !strings.Contains(to, "<asha@example.com>") {
		t.Fatalf("envelope = %s -> %s", from, to)
	}
	for _, want := range []string{"Subject: Your ShyPy code", "To: asha@example.com", "Your ShyPy code is 482913", "10 minutes", "आपका ShyPy कोड 482913 है"} {
		if !strings.Contains(data, want) {
			t.Fatalf("email lacks %q:\n%s", want, data)
		}
	}
}

// A server that offers no TLS is refused unless it is on this machine.
func TestEmailCodeNeedsTLSOffLocalhost(t *testing.T) {
	if isLocalhost("smtp.example.com") || !isLocalhost("127.0.0.1") || !isLocalhost("localhost") {
		t.Fatal("isLocalhost is wrong")
	}
	if _, err := newSMTPSender(config.Mail{Host: "smtp.example.com", Port: "587", From: "not an address"}, nil); err == nil {
		t.Fatal("a bad EMAIL_FROM must be refused")
	}
}

// The Welcome screen offers only what can work: outside dev, with no SMS
// provider, phone sign-in is off; email follows the configured sender (O2, issue 018).
func TestMetaSaysWhichSignInMethodsWork(t *testing.T) {
	methods := func() map[string]any {
		return ok(t, "GET", "/meta", "", nil)["signIn"].(map[string]any)
	}
	if m := methods(); m["phone"] != true || m["email"] != true || m["google"] != true || m["apple"] != true {
		t.Fatalf("dev offers everything, got %v", m)
	}
	a := coretest.App()
	savedCode, savedEnv, savedSender := a.Cfg.DevOTPCode, a.Cfg.Env, Deliver
	a.Cfg.DevOTPCode, a.Cfg.Env = "", "prod"
	defer func() { a.Cfg.DevOTPCode, a.Cfg.Env, Deliver = savedCode, savedEnv, savedSender }()
	if m := methods(); m["phone"] != false || m["email"] != false || m["google"] != false || m["apple"] != false {
		t.Fatalf("nothing is configured, got %v", m)
	}
	Deliver = &smtpSender{}
	t.Setenv("GOOGLE_CLIENT_IDS", "client-1")
	if m := methods(); m["phone"] != false || m["email"] != true || m["google"] != true || m["apple"] != false {
		t.Fatalf("with SMTP and Google configured, got %v", m)
	}
}

// A shared link opens the app when the well-known files name it, and otherwise
// shows a page that offers the app without showing what was shared (issue 040).
func TestSharedLinks(t *testing.T) {
	a := coretest.App()
	saved := a.Cfg.Links
	defer func() { a.Cfg.Links = saved }()

	raw := func(path string, headers ...string) coretest.Resp {
		return coretest.Do(t, "GET", path, "", nil, headers...)
	}
	// Nothing configured: valid, empty files.
	a.Cfg.Links.AppleAppID, a.Cfg.Links.AndroidCertSHA256 = "", nil
	if got := strings.TrimSpace(string(coretest.Must(t, raw("/.well-known/assetlinks.json"), 200).Body)); got != "[]" {
		t.Fatalf("assetlinks = %s", got)
	}
	a.Cfg.Links.AppleAppID, a.Cfg.Links.AndroidPackage, a.Cfg.Links.AndroidCertSHA256 = "TEAM123456.in.shypy.app", "in.shypy.app", []string{"AA:BB"}
	aasa := string(coretest.Must(t, raw("/.well-known/apple-app-site-association"), 200).Body)
	if !strings.Contains(aasa, `"TEAM123456.in.shypy.app"`) || !strings.Contains(aasa, `"/t/*"`) || !strings.Contains(aasa, `"/u/*"`) {
		t.Fatalf("apple-app-site-association = %s", aasa)
	}
	links := string(coretest.Must(t, raw("/.well-known/assetlinks.json"), 200).Body)
	if !strings.Contains(links, `"in.shypy.app"`) || !strings.Contains(links, `"AA:BB"`) || !strings.Contains(links, "handle_all_urls") {
		t.Fatalf("assetlinks = %s", links)
	}

	s, _ := onboard(t, "Sharer")
	exec(t, `insert into topics(author_id, body, language, category, audience, expires_at) values($1,'A very private thought','en','chat','everyone', now() + interval '1 day')`, s.ID)
	topic := scalar[string](t, `select id::text from topics where author_id=$1`, s.ID)
	page := string(coretest.Must(t, raw("/t/"+topic), 200).Body)
	if !strings.Contains(page, "shypy://topic/"+topic) || !strings.Contains(page, a.Cfg.Links.AndroidStoreURL) {
		t.Fatalf("topic page lacks the app link or the store link:\n%s", page)
	}
	if strings.Contains(page, "A very private thought") || strings.Contains(page, "Sharer") {
		t.Fatal("the page shows the topic or its author to someone who is not signed in")
	}
	profile := string(coretest.Must(t, raw("/u/"+s.ID, "User-Agent", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)"), 200).Body)
	if !strings.Contains(profile, "shypy://user/"+s.ID) || !strings.Contains(profile, a.Cfg.Links.IOSStoreURL) || strings.Contains(profile, "Sharer") {
		t.Fatalf("profile page:\n%s", profile)
	}
	coretest.Must(t, raw("/t/not-an-id"), 404)
	if base := ok(t, "GET", "/meta", "", nil)["shareBaseUrl"]; base != a.Cfg.Links.BaseURL || base == "" {
		t.Fatalf("shareBaseUrl = %v", base)
	}
}
