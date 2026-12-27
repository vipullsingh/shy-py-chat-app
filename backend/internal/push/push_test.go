package push

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/rsa"
	"crypto/x509"
	"encoding/json"
	"encoding/pem"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"github.com/golang-jwt/jwt/v5"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/config"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/coretest"
)

func TestMain(m *testing.M) {
	os.Exit(coretest.Main(m, func(context.Context, *core.App) {}))
}

// request is what a stand-in provider received.
type request struct {
	path, auth string
	header     http.Header
	body       map[string]any
}

// provider is a stand-in for Google's and Apple's servers. Tokens listed in
// gone are answered the way each provider reports a removed app.
type fakeProvider struct {
	mu     sync.Mutex
	got    []request
	tokens int // OAuth token requests
	gone   map[string]bool
	rsaPub *rsa.PublicKey
	ecPub  *ecdsa.PublicKey
	t      *testing.T
}

func (f *fakeProvider) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	defer f.mu.Unlock()
	raw, _ := io.ReadAll(r.Body)
	switch {
	case r.URL.Path == "/token":
		// The assertion must be signed by the service account's key, for the messaging scope.
		_ = r.ParseForm()
		form, _ := parseForm(string(raw))
		claims := jwt.MapClaims{}
		if _, err := jwt.ParseWithClaims(form["assertion"], claims, func(*jwt.Token) (any, error) { return f.rsaPub, nil }, jwt.WithValidMethods([]string{"RS256"})); err != nil {
			f.t.Errorf("assertion: %v", err)
		}
		if claims["scope"] != fcmScope || claims["iss"] != "push@test.iam.gserviceaccount.com" {
			f.t.Errorf("assertion claims = %v", claims)
		}
		f.tokens++
		_ = json.NewEncoder(w).Encode(map[string]any{"access_token": "access-1", "expires_in": 3600})
	case r.URL.Path == "/fcm":
		var body map[string]any
		_ = json.Unmarshal(raw, &body)
		f.got = append(f.got, request{path: r.URL.Path, auth: r.Header.Get("Authorization"), body: body})
		if f.gone[body["message"].(map[string]any)["token"].(string)] {
			http.Error(w, `{"error":{"status":"NOT_FOUND","details":[{"errorCode":"UNREGISTERED"}]}}`, http.StatusNotFound)
		}
	case strings.HasPrefix(r.URL.Path, "/3/device/"):
		// The bearer must be signed by the APNs key and name the team and key id.
		bearer := strings.TrimPrefix(r.Header.Get("Authorization"), "bearer ")
		claims := jwt.MapClaims{}
		tok, err := jwt.ParseWithClaims(bearer, claims, func(*jwt.Token) (any, error) { return f.ecPub, nil }, jwt.WithValidMethods([]string{"ES256"}))
		if err != nil || claims["iss"] != "TEAM123456" || tok.Header["kid"] != "KEY1234567" {
			f.t.Errorf("apns bearer: err=%v claims=%v header=%v", err, claims, tok.Header)
		}
		var body map[string]any
		_ = json.Unmarshal(raw, &body)
		f.got = append(f.got, request{path: r.URL.Path, header: r.Header.Clone(), body: body})
		if f.gone[strings.TrimPrefix(r.URL.Path, "/3/device/")] {
			http.Error(w, `{"reason":"Unregistered"}`, http.StatusGone)
		}
	default:
		http.NotFound(w, r)
	}
}

func parseForm(raw string) (map[string]string, error) {
	out := map[string]string{}
	for _, kv := range strings.Split(raw, "&") {
		k, v, _ := strings.Cut(kv, "=")
		out[k] = v // a JWT needs no unescaping
	}
	return out, nil
}

func TestPushReachesEveryPhoneAndForgetsDeadTokens(t *testing.T) {
	ctx, a := context.Background(), coretest.App()
	fake := &fakeProvider{t: t, gone: map[string]bool{"android-dead": true, "ios-dead": true}}
	srv := httptest.NewServer(fake)
	defer srv.Close()

	// A service-account file and a .p8 key, as the two consoles hand them out.
	dir := t.TempDir()
	rsaKey, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	fake.rsaPub = &rsaKey.PublicKey
	rsaDER, _ := x509.MarshalPKCS8PrivateKey(rsaKey)
	acct, _ := json.Marshal(map[string]string{
		"project_id": "shypy-test", "client_email": "push@test.iam.gserviceaccount.com", "token_uri": srv.URL + "/token",
		"private_key": string(pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: rsaDER})),
	})
	fcmFile := filepath.Join(dir, "fcm.json")
	if err := os.WriteFile(fcmFile, acct, 0o600); err != nil {
		t.Fatal(err)
	}
	ecKey, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	fake.ecPub = &ecKey.PublicKey
	ecDER, _ := x509.MarshalPKCS8PrivateKey(ecKey)
	apnsFile := filepath.Join(dir, "apns.p8")
	if err := os.WriteFile(apnsFile, pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: ecDER}), 0o600); err != nil {
		t.Fatal(err)
	}

	s, err := New(config.Push{FCMCredentialsFile: fcmFile, APNsKeyFile: apnsFile, APNsKeyID: "KEY1234567", APNsTeamID: "TEAM123456", APNsTopic: "in.shypy.app"}, a.DB)
	if err != nil {
		t.Fatal(err)
	}
	if got := strings.Join(s.Platforms(), ","); got != "android,ios" {
		t.Fatalf("platforms = %s", got)
	}
	s.providers["android"].(*fcm).sendURL = srv.URL + "/fcm"
	s.providers["ios"].(*apns).baseURL = srv.URL

	u, other := coretest.NewUser(t, "PushMe"), coretest.NewUser(t, "NotMe")
	for _, d := range [][3]string{
		{u.ID, "android", "android-live"}, {u.ID, "android", "android-dead"},
		{u.ID, "ios", "ios-live"}, {u.ID, "ios", "ios-dead"},
		{u.ID, "web", "web-token"}, {other.ID, "android", "someone-else"},
	} {
		if _, err := a.DB.Exec(ctx, `insert into devices(user_id, platform, push_token) values($1,$2,$3)`, d[0], d[1], d[2]); err != nil {
			t.Fatal(err)
		}
	}

	s.Push(ctx, u.ID, "ShyPy", "Asha wants to talk", map[string]string{"kind": "talk_request", "collapseKey": "requests"})

	sent := map[string]request{}
	for _, r := range fake.got {
		if r.path == "/fcm" {
			sent[r.body["message"].(map[string]any)["token"].(string)] = r
		} else {
			sent[strings.TrimPrefix(r.path, "/3/device/")] = r
		}
	}
	if len(sent) != 4 || len(fake.got) != 4 {
		t.Fatalf("pushes sent to %d tokens in %d requests, want the person's 4 phones only", len(sent), len(fake.got))
	}
	// Android: bearer token, title and body, data without the collapse key, which becomes collapse_key.
	msg := sent["android-live"].body["message"].(map[string]any)
	note, data, android := msg["notification"].(map[string]any), msg["data"].(map[string]any), msg["android"].(map[string]any)
	if sent["android-live"].auth != "Bearer access-1" || note["title"] != "ShyPy" || note["body"] != "Asha wants to talk" ||
		data["kind"] != "talk_request" || data["collapseKey"] != nil || android["collapse_key"] != "requests" {
		t.Fatalf("fcm message = %v", msg)
	}
	// iOS: topic, alert push, collapse id; the data sits beside aps.
	ios := sent["ios-live"]
	alert := ios.body["aps"].(map[string]any)["alert"].(map[string]any)
	if ios.header.Get("apns-topic") != "in.shypy.app" || ios.header.Get("apns-push-type") != "alert" || ios.header.Get("apns-collapse-id") != "requests" ||
		alert["body"] != "Asha wants to talk" || ios.body["kind"] != "talk_request" {
		t.Fatalf("apns request = %v %v", ios.header, ios.body)
	}

	// The two dead tokens are forgotten; the live ones stay.
	var left int
	if err := a.DB.QueryRow(ctx, `select count(*) from devices where user_id=$1 and push_token is not null and platform <> 'web'`, u.ID).Scan(&left); err != nil {
		t.Fatal(err)
	}
	if left != 2 {
		t.Fatalf("tokens left = %d, want 2", left)
	}

	// A second push reuses the access token and skips the forgotten phones.
	before := len(fake.got)
	s.Push(ctx, u.ID, "ShyPy", "Again", nil)
	if len(fake.got)-before != 2 || fake.tokens != 1 {
		t.Fatalf("second push: %d requests, %d token requests", len(fake.got)-before, fake.tokens)
	}
}

func TestNewWithoutKeysIsOff(t *testing.T) {
	s, err := New(config.Push{}, nil)
	if s != nil || err != nil {
		t.Fatalf("New = %v, %v; want nil, nil", s, err)
	}
	if _, err := New(config.Push{FCMCredentialsFile: filepath.Join(t.TempDir(), "missing.json")}, nil); err == nil {
		t.Fatal("a missing key file must be an error, not a silent default")
	}
}
