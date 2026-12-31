// Package core holds what every domain package shares: the App dependencies,
// authentication, user summaries, blocks, privacy, limits, restrictions,
// moderation checks, notifications, the coin ledger and media tokens.
//
// Domain packages (account, talk, community, money, safety) depend on core and
// never on each other.
package core

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"log/slog"
	"net/http"
	"sync"
	"sync/atomic"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/config"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/realtime"
)

// App is the dependency container passed to every domain package.
type App struct {
	Cfg config.Config
	DB  *pgxpool.Pool
	Hub *realtime.Hub
	Mux *http.ServeMux
	// Now is the clock; tests may replace it.
	Now func() time.Time
	// Push delivers a push notification. The default logs; wire APNs/FCM here.
	// data["collapseKey"], when set, must become the provider's collapse id so
	// a later push with the same key replaces the earlier one on the device.
	Push func(ctx context.Context, userID, title, body string, data map[string]string)
	// CloseRoom disconnects everyone from a media room. The default calls the
	// LiveKit server; tests may replace it. Use EndMedia to call it.
	CloseRoom func(ctx context.Context, room string) error
	// ControlMedia changes one person's right to publish in a media room, or
	// ejects them. The default calls the LiveKit server; tests may replace it.
	// Use SetPublish and Eject to call it.
	ControlMedia func(ctx context.Context, room, userID string, canPublish, eject bool) error
	// ListMedia says who the media server has in a room right now and whose
	// microphone is on. The default asks the LiveKit server; tests may replace
	// it. An error means "unknown", so callers change nothing.
	ListMedia func(ctx context.Context, room string) ([]MediaPerson, error)

	// ClubGift shows a gift sent inside a club in that club's chat. The community
	// package sets it; it is nil when clubs are not registered (money tests).
	ClubGift func(ctx context.Context, clubID, fromID, body string)

	// Request limits (httpx.Limiter): per signed-in user, and per IP address on public routes.
	userLimit, publicLimit *httpx.Limiter

	// live is the limits and prices in force (overrides.go). Read them with
	// Limits and Prices; Cfg.Limits and Cfg.Prices are only what the process started with.
	live  atomic.Pointer[liveConfig]
	cfgMu sync.Mutex // one writer of live at a time

	// media is who LiveKit says is connected to each media room (mediahook.go).
	media mediaPresence

	seenMu sync.Mutex
	seen   map[string]time.Time
	bg     sync.WaitGroup
}

func New(cfg config.Config, db *pgxpool.Pool) *App {
	a := &App{Cfg: cfg, DB: db, Hub: realtime.NewHub(), Mux: http.NewServeMux(), Now: time.Now, seen: map[string]time.Time{}}
	a.Push = func(_ context.Context, userID, title, _ string, _ map[string]string) {
		slog.Debug("push (not configured)", "user", userID, "title", title)
	}
	a.CloseRoom = a.closeLiveKitRoom
	// Signed by LiveKit and sent from one address, so it is not behind the per-address limit.
	a.Mux.Handle("POST /v1/livekit/webhook", httpx.H(a.liveKitWebhook))
	a.ControlMedia = a.controlLiveKit
	a.ListMedia = a.listLiveKit
	a.live.Store(&liveConfig{limits: cfg.Limits, prices: cfg.Prices})
	a.userLimit = httpx.NewLimiter(func() int { return a.Limits().RateUserPerMin }, func() time.Time { return a.Now() })
	a.publicLimit = httpx.NewLimiter(func() int { return a.Limits().RatePublicPerMin }, func() time.Time { return a.Now() })
	return a
}

// Querier is satisfied by *pgxpool.Pool and pgx.Tx, so helpers work inside or outside a transaction.
type Querier interface {
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// Tx runs fn in a transaction, committing when fn returns nil.
func (a *App) Tx(ctx context.Context, fn func(tx pgx.Tx) error) error {
	tx, err := a.DB.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(context.WithoutCancel(ctx)) }()
	if err := fn(tx); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// Go runs fn in a tracked goroutine with a background context (for work that
// should outlive the request, such as fan-out). Shutdown waits for these.
func (a *App) Go(fn func(ctx context.Context)) {
	a.bg.Add(1)
	go func() {
		defer a.bg.Done()
		defer func() {
			if r := recover(); r != nil {
				slog.Error("background panic", "panic", r)
			}
		}()
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		fn(ctx)
	}()
}

// Wait blocks until background work started with Go has finished.
func (a *App) Wait() { a.bg.Wait() }

// Every runs fn on an interval until ctx is cancelled (background jobs).
func (a *App) Every(ctx context.Context, name string, d time.Duration, fn func(ctx context.Context) error) {
	go func() {
		t := time.NewTicker(d)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				jctx, cancel := context.WithTimeout(ctx, d)
				if err := fn(jctx); err != nil && !errors.Is(err, context.Canceled) {
					slog.Error("job failed", "job", name, "err", err)
				}
				cancel()
			}
		}
	}()
}

// IsNoRows reports whether err is pgx.ErrNoRows.
func IsNoRows(err error) bool { return errors.Is(err, pgx.ErrNoRows) }

// IsUUID validates path/body IDs before they reach SQL (a bad UUID would be a 500).
func IsUUID(s string) bool { _, err := uuid.Parse(s); return err == nil }

// PathID returns a UUID path value or a 404 error.
func PathID(r *http.Request, name string) (string, error) {
	v := r.PathValue(name)
	if !IsUUID(v) {
		return "", httpx.ErrNotFound
	}
	return v, nil
}

// ---------- routing ----------

// Public registers an unauthenticated route, e.g. a.Public("POST /v1/auth/otp/start", fn).
// Requests are limited per IP address: there is no user to count against.
func (a *App) Public(pattern string, fn httpx.HandlerFunc) {
	a.Mux.Handle(pattern, httpx.H(func(w http.ResponseWriter, r *http.Request) error {
		if err := a.publicLimit.Allow(httpx.ClientIP(r, a.Cfg.TrustProxy)); err != nil {
			return err
		}
		return fn(w, r)
	}))
}

// Route registers an authenticated route. The handler reads the user with httpx.UserID(r.Context()).
func (a *App) Route(pattern string, fn httpx.HandlerFunc) {
	a.Mux.Handle(pattern, httpx.H(func(w http.ResponseWriter, r *http.Request) error {
		claims, err := a.ParseAccess(httpx.BearerToken(r))
		if err != nil {
			return httpx.ErrUnauthorized
		}
		if err := a.userLimit.Allow(claims.Subject); err != nil {
			return err
		}
		a.touch(claims.Subject)
		if err := fn(w, r.WithContext(httpx.WithAuth(r.Context(), claims.Subject, claims.SessionID, claims.Role))); err != nil {
			return err
		}
		// The request succeeded: record its analytics event, if it has one.
		if ev, ok := routeEvents[pattern]; ok {
			a.Track(claims.Subject, ev, r)
		}
		return nil
	}))
}

// Admin registers a staff route: moderators and admins. Moderators work the
// queues (reports, appeals, tickets); see AdminOnly for what they cannot do.
func (a *App) Admin(pattern string, fn httpx.HandlerFunc) {
	a.Route(pattern, func(w http.ResponseWriter, r *http.Request) error {
		if role := httpx.Role(r.Context()); role != "moderator" && role != "admin" {
			return httpx.ErrForbidden
		}
		return fn(w, r)
	})
}

// AdminOnly registers a route for the admin role alone: changing the word
// list, reading the audit log and refunding purchases.
func (a *App) AdminOnly(pattern string, fn httpx.HandlerFunc) {
	a.Route(pattern, func(w http.ResponseWriter, r *http.Request) error {
		if httpx.Role(r.Context()) != "admin" {
			return httpx.ErrForbidden
		}
		return fn(w, r)
	})
}

// touch records activity at most once a minute per user (drives "active in the last 5 minutes").
func (a *App) touch(userID string) {
	now := a.Now()
	a.seenMu.Lock()
	last := a.seen[userID]
	if now.Sub(last) < time.Minute {
		a.seenMu.Unlock()
		return
	}
	a.seen[userID] = now
	a.seenMu.Unlock()
	a.Go(func(ctx context.Context) {
		// Activity also keeps the "Available to talk" switch alive (auto-off after 30 idle minutes).
		_, _ = a.DB.Exec(ctx, `update users set last_seen_at = now(),
			available_until = case when available_until > now() then now() + make_interval(mins => $2) else available_until end
			where id = $1`, userID, a.Limits().AvailableIdleMin)
	})
}

// ---------- tokens ----------

type Claims struct {
	SessionID string `json:"sid"`
	Role      string `json:"role"`
	jwt.RegisteredClaims
}

const accessTTL = 15 * time.Minute

// IssueAccess signs a short-lived access token.
func (a *App) IssueAccess(userID, sessionID, role string) (string, error) {
	now := a.Now()
	return jwt.NewWithClaims(jwt.SigningMethodHS256, Claims{
		SessionID: sessionID, Role: role,
		RegisteredClaims: jwt.RegisteredClaims{Subject: userID, IssuedAt: jwt.NewNumericDate(now), ExpiresAt: jwt.NewNumericDate(now.Add(accessTTL))},
	}).SignedString([]byte(a.Cfg.JWTSecret))
}

func (a *App) ParseAccess(token string) (*Claims, error) {
	if token == "" {
		return nil, errors.New("missing token")
	}
	var c Claims
	_, err := jwt.ParseWithClaims(token, &c, func(*jwt.Token) (any, error) { return []byte(a.Cfg.JWTSecret), nil },
		jwt.WithValidMethods([]string{"HS256"}), jwt.WithTimeFunc(a.Now))
	if err != nil || c.Subject == "" {
		return nil, errors.New("invalid token")
	}
	return &c, nil
}

// NewSecret returns a random URL-safe secret (refresh tokens) and its SHA-256 hash for storage.
func NewSecret() (secret, hash string) {
	b := make([]byte, 32)
	_, _ = rand.Read(b)
	secret = base64.RawURLEncoding.EncodeToString(b)
	return secret, Hash(secret)
}

// Hash is SHA-256 hex, used for refresh tokens, OTP codes and receipts.
func Hash(s string) string {
	sum := sha256.Sum256([]byte(s))
	return hex.EncodeToString(sum[:])
}
