// Command api is the ShyPy backend: HTTP + WebSocket API over PostgreSQL.
//
//	go run ./cmd/api            # dev: embedded PostgreSQL under .data/, OTP code 123456
//	DATABASE_URL=postgres://... ENV=prod JWT_SECRET=... go run ./cmd/api
package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/account"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/community"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/config"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/db"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/money"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/push"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/safety"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/talk"
)

func main() {
	if err := run(); err != nil {
		slog.Error("fatal", "err", err)
		os.Exit(1)
	}
}

func run() error {
	cfg := config.Load()
	if err := cfg.Validate(); err != nil {
		return err
	}
	level := slog.LevelInfo
	if cfg.Dev() {
		level = slog.LevelDebug
	}
	slog.SetDefault(slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: level})))

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	url := cfg.DatabaseURL
	if url == "" {
		if !cfg.Dev() {
			return errors.New("DATABASE_URL is required outside dev")
		}
		slog.Info("starting embedded PostgreSQL (first run downloads it)", "dir", cfg.DataDir)
		emb, err := db.StartEmbedded(cfg.DataDir+"/pg", 5433)
		if err != nil {
			return err
		}
		defer emb.Stop()
		url = emb.URL
	}
	pool, err := db.Open(ctx, url)
	if err != nil {
		return err
	}
	defer pool.Close()

	app := core.New(cfg, pool)
	// Limits and prices an admin changed from the console: read now, and again
	// every minute so a change made on another node arrives here too.
	if err := app.ReloadConfig(ctx); err != nil {
		return err
	}
	app.Every(ctx, "config-reload", time.Minute, app.ReloadConfig)
	if err := app.LoadWordlist(ctx); err != nil {
		return err
	}
	// Push notifications: FCM and APNs when their keys are configured, else the default that only logs.
	sender, err := push.New(cfg.Push, pool)
	if err != nil {
		return err
	}
	if sender != nil {
		app.Push = sender.Push
		slog.Info("push notifications on", "platforms", sender.Platforms())
	} else {
		slog.Warn("push notifications are not configured: set FCM_CREDENTIALS_FILE and APNS_KEY_FILE")
	}
	// Health is registered on the mux directly so a load balancer's checks are
	// never rate limited. It fails when the database cannot be reached.
	app.Mux.Handle("GET /v1/health", httpx.H(func(w http.ResponseWriter, r *http.Request) error {
		pctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer cancel()
		if err := pool.Ping(pctx); err != nil {
			slog.Error("health: database unreachable", "err", err)
			return httpx.Err(http.StatusServiceUnavailable, "unavailable", "The service is starting or its database is down.")
		}
		return httpx.OK(w, map[string]any{"ok": true, "online": app.Hub.OnlineCount()})
	}))
	// One WebSocket per app session; the access token travels in ?token=.
	app.Mux.HandleFunc("GET /v1/ws", func(w http.ResponseWriter, r *http.Request) {
		claims, err := app.ParseAccess(httpx.BearerToken(r))
		if err != nil {
			httpx.WriteError(w, r, httpx.ErrUnauthorized)
			return
		}
		app.Hub.ServeWS(w, r, claims.Subject)
	})
	account.Register(ctx, app)
	talk.Register(ctx, app)
	community.Register(ctx, app)
	money.Register(ctx, app)
	safety.Register(ctx, app)

	srv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           httpx.Wrap(app.Mux, cfg.CORSOrigins),
		ReadHeaderTimeout: 10 * time.Second,
	}
	errc := make(chan error, 1)
	go func() { errc <- srv.ListenAndServe() }()
	slog.Info("ShyPy API listening", "addr", srv.Addr, "env", cfg.Env)

	select {
	case err := <-errc:
		return err
	case <-ctx.Done():
	}
	slog.Info("shutting down")
	sctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	_ = srv.Shutdown(sctx)
	app.Wait()
	return nil
}
