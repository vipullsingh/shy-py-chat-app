// Package push delivers push notifications to phones: Firebase Cloud Messaging
// (HTTP v1) for Android and the Apple Push Notification service for iOS. It
// needs no SDK: each provider is one signed HTTPS request.
//
// The app registers the phone's native token with POST /v1/devices; New returns
// the function to put in core.App.Push. A token a provider says is gone is
// removed from the device, so a deleted app is not pushed to again.
//
// Nothing here logs the title or the body of a push.
package push

import (
	"bytes"
	"context"
	"crypto/ecdsa"
	"crypto/rsa"
	"crypto/x509"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/config"
)

// errGone means the provider no longer knows the token: the app was removed or the token rolled.
var errGone = errors.New("push token is no longer registered")

// message is one push for one phone.
type message struct {
	Token, Title, Body string
	Data               map[string]string // extra fields for the app; "collapseKey" is taken out and used as the collapse id
	Collapse           string
}

// provider sends to one platform.
type provider interface {
	send(ctx context.Context, m message) error
}

// Sender looks up a person's phones and sends to each through its platform's provider.
type Sender struct {
	db        *pgxpool.Pool
	providers map[string]provider // by devices.platform: "android", "ios"
}

// New builds the sender from the configuration. It returns nil when neither
// provider is configured, so the caller keeps the default (which only logs).
func New(cfg config.Push, db *pgxpool.Pool) (*Sender, error) {
	s := &Sender{db: db, providers: map[string]provider{}}
	client := &http.Client{Timeout: 10 * time.Second}
	if cfg.FCMCredentialsFile != "" {
		p, err := newFCM(cfg.FCMCredentialsFile, client)
		if err != nil {
			return nil, fmt.Errorf("FCM_CREDENTIALS_FILE: %w", err)
		}
		s.providers["android"] = p
	}
	if cfg.APNsKeyFile != "" {
		p, err := newAPNs(cfg, client)
		if err != nil {
			return nil, fmt.Errorf("APNS_KEY_FILE: %w", err)
		}
		s.providers["ios"] = p
	}
	if len(s.providers) == 0 {
		return nil, nil
	}
	return s, nil
}

// Platforms lists the platforms that can be pushed to, for the start-up log.
func (s *Sender) Platforms() []string {
	var out []string
	for _, p := range []string{"android", "ios"} {
		if _, ok := s.providers[p]; ok {
			out = append(out, p)
		}
	}
	return out
}

// Push sends one notification to every phone of the user. It has the signature
// of core.App.Push. Failures are logged, never returned: a push is a side effect.
func (s *Sender) Push(ctx context.Context, userID, title, body string, data map[string]string) {
	rows, err := s.db.Query(ctx, `select platform, push_token from devices where user_id = $1 and push_token is not null and push_token <> ''`, userID)
	if err != nil {
		slog.Error("push: devices", "err", err)
		return
	}
	type device struct{ platform, token string }
	devices, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (device, error) {
		var d device
		return d, row.Scan(&d.platform, &d.token)
	})
	if err != nil {
		slog.Error("push: devices", "err", err)
		return
	}
	m := message{Title: title, Body: body, Data: map[string]string{}}
	for k, v := range data {
		if k == "collapseKey" {
			m.Collapse = v
			continue
		}
		m.Data[k] = v
	}
	for _, d := range devices {
		p, ok := s.providers[d.platform]
		if !ok {
			continue
		}
		m.Token = d.token
		switch err := p.send(ctx, m); {
		case errors.Is(err, errGone):
			if _, err := s.db.Exec(ctx, `update devices set push_token = null where push_token = $1`, d.token); err != nil {
				slog.Error("push: forget token", "err", err)
			}
		case err != nil:
			slog.Warn("push not delivered", "platform", d.platform, "kind", data["kind"], "err", err)
		}
	}
}

// ---------- Firebase Cloud Messaging (Android) ----------

const fcmScope = "https://www.googleapis.com/auth/firebase.messaging"

type fcm struct {
	client      *http.Client
	projectID   string
	clientEmail string
	tokenURL    string
	key         *rsa.PrivateKey
	sendURL     string // tests replace it
	now         func() time.Time

	mu      sync.Mutex
	access  string
	expires time.Time
}

// newFCM reads a Firebase service-account key file (the JSON downloaded from
// the Firebase console: Project settings > Service accounts).
func newFCM(path string, client *http.Client) (*fcm, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	var acct struct {
		ProjectID   string `json:"project_id"`
		ClientEmail string `json:"client_email"`
		PrivateKey  string `json:"private_key"`
		TokenURI    string `json:"token_uri"`
	}
	if err := json.Unmarshal(raw, &acct); err != nil {
		return nil, errors.New("not a service-account JSON file")
	}
	if acct.ProjectID == "" || acct.ClientEmail == "" || acct.PrivateKey == "" {
		return nil, errors.New("the file needs project_id, client_email and private_key")
	}
	key, err := jwt.ParseRSAPrivateKeyFromPEM([]byte(acct.PrivateKey))
	if err != nil {
		return nil, fmt.Errorf("private_key: %w", err)
	}
	if acct.TokenURI == "" {
		acct.TokenURI = "https://oauth2.googleapis.com/token"
	}
	return &fcm{
		client: client, projectID: acct.ProjectID, clientEmail: acct.ClientEmail, tokenURL: acct.TokenURI, key: key,
		sendURL: "https://fcm.googleapis.com/v1/projects/" + url.PathEscape(acct.ProjectID) + "/messages:send",
		now:     time.Now,
	}, nil
}

// accessToken returns a Google OAuth access token, asking for a new one a
// minute before the old one runs out.
func (f *fcm) accessToken(ctx context.Context) (string, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	now := f.now()
	if f.access != "" && now.Before(f.expires.Add(-time.Minute)) {
		return f.access, nil
	}
	assertion, err := jwt.NewWithClaims(jwt.SigningMethodRS256, jwt.MapClaims{
		"iss": f.clientEmail, "scope": fcmScope, "aud": f.tokenURL,
		"iat": now.Unix(), "exp": now.Add(time.Hour).Unix(),
	}).SignedString(f.key)
	if err != nil {
		return "", err
	}
	form := url.Values{"grant_type": {"urn:ietf:params:oauth:grant-type:jwt-bearer"}, "assertion": {assertion}}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, f.tokenURL, strings.NewReader(form.Encode()))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	res, err := f.client.Do(req)
	if err != nil {
		return "", err
	}
	defer res.Body.Close()
	var out struct {
		AccessToken string `json:"access_token"`
		ExpiresIn   int    `json:"expires_in"`
	}
	if res.StatusCode != http.StatusOK {
		return "", fmt.Errorf("google token: %s", res.Status)
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, 1<<16)).Decode(&out); err != nil || out.AccessToken == "" {
		return "", errors.New("google token: unreadable answer")
	}
	f.access, f.expires = out.AccessToken, now.Add(time.Duration(out.ExpiresIn)*time.Second)
	return f.access, nil
}

func (f *fcm) send(ctx context.Context, m message) error {
	access, err := f.accessToken(ctx)
	if err != nil {
		return err
	}
	android := map[string]any{"priority": "HIGH"}
	if m.Collapse != "" {
		android["collapse_key"] = m.Collapse
	}
	body, _ := json.Marshal(map[string]any{"message": map[string]any{
		"token":        m.Token,
		"notification": map[string]string{"title": m.Title, "body": m.Body},
		"data":         m.Data,
		"android":      android,
	}})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, f.sendURL, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+access)
	req.Header.Set("Content-Type", "application/json")
	res, err := f.client.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	switch {
	case res.StatusCode == http.StatusOK:
		return nil
	case res.StatusCode == http.StatusNotFound: // UNREGISTERED
		return errGone
	case res.StatusCode == http.StatusUnauthorized:
		f.mu.Lock()
		f.access = "" // ask for a fresh token next time
		f.mu.Unlock()
	}
	return fmt.Errorf("fcm: %s", providerError(res))
}

// ---------- Apple Push Notification service (iOS) ----------

// apnsTokenLife is how long one provider token is used. Apple refuses tokens
// older than an hour and refuses a new one more often than every 20 minutes.
const apnsTokenLife = 45 * time.Minute

type apns struct {
	client  *http.Client
	key     *ecdsa.PrivateKey
	keyID   string
	teamID  string
	topic   string
	baseURL string // tests replace it
	now     func() time.Time

	mu     sync.Mutex
	bearer string
	issued time.Time
}

// newAPNs reads an APNs auth key (the .p8 file from the Apple developer account).
func newAPNs(cfg config.Push, client *http.Client) (*apns, error) {
	raw, err := os.ReadFile(cfg.APNsKeyFile)
	if err != nil {
		return nil, err
	}
	block, _ := pem.Decode(raw)
	if block == nil {
		return nil, errors.New("not a PEM file")
	}
	parsed, err := x509.ParsePKCS8PrivateKey(block.Bytes)
	if err != nil {
		return nil, err
	}
	key, ok := parsed.(*ecdsa.PrivateKey)
	if !ok {
		return nil, errors.New("the key is not an elliptic-curve key")
	}
	base := "https://api.push.apple.com"
	if cfg.APNsSandbox {
		base = "https://api.sandbox.push.apple.com"
	}
	return &apns{client: client, key: key, keyID: cfg.APNsKeyID, teamID: cfg.APNsTeamID, topic: cfg.APNsTopic, baseURL: base, now: time.Now}, nil
}

func (a *apns) token() (string, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	now := a.now()
	if a.bearer != "" && now.Sub(a.issued) < apnsTokenLife {
		return a.bearer, nil
	}
	t := jwt.NewWithClaims(jwt.SigningMethodES256, jwt.MapClaims{"iss": a.teamID, "iat": now.Unix()})
	t.Header["kid"] = a.keyID
	signed, err := t.SignedString(a.key)
	if err != nil {
		return "", err
	}
	a.bearer, a.issued = signed, now
	return signed, nil
}

func (a *apns) send(ctx context.Context, m message) error {
	bearer, err := a.token()
	if err != nil {
		return err
	}
	payload := map[string]any{"aps": map[string]any{
		"alert": map[string]string{"title": m.Title, "body": m.Body},
		"sound": "default",
	}}
	for k, v := range m.Data {
		if k != "aps" {
			payload[k] = v
		}
	}
	body, _ := json.Marshal(payload)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, a.baseURL+"/3/device/"+url.PathEscape(m.Token), bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "bearer "+bearer)
	req.Header.Set("apns-topic", a.topic)
	req.Header.Set("apns-push-type", "alert")
	req.Header.Set("apns-priority", "10")
	if m.Collapse != "" {
		req.Header.Set("apns-collapse-id", m.Collapse)
	}
	res, err := a.client.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode == http.StatusOK {
		return nil
	}
	reason := providerError(res)
	// 410 Unregistered: the app was removed. 400 BadDeviceToken: not a token of this app or environment.
	if res.StatusCode == http.StatusGone || (res.StatusCode == http.StatusBadRequest && strings.Contains(reason, "BadDeviceToken")) {
		return errGone
	}
	if res.StatusCode == http.StatusForbidden { // ExpiredProviderToken and the like
		a.mu.Lock()
		a.bearer = ""
		a.mu.Unlock()
	}
	return fmt.Errorf("apns: %s", reason)
}

// providerError is the status and the start of the provider's answer, which
// names the reason and never holds the notification's text.
func providerError(res *http.Response) string {
	msg, _ := io.ReadAll(io.LimitReader(res.Body, 300))
	return res.Status + " " + strings.Join(strings.Fields(string(msg)), " ")
}
