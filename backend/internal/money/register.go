// Package money — ShyPy Plus, coins and gifts (PRD §9, docs/api.md "Money").
// Register wires this domain's routes and jobs.
package money

import (
	"context"
	"net/http"
	"strings"
	"time"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// Numbers that have no remote-config field yet (config is owned by another package).
const (
	// planGraceDays is how long a lapsed Plus plan stays usable as plan_status 'grace'
	// (S1 "payment problem with a grace period") before it drops to free.
	planGraceDays = 3
	// scamCoinsPerDay pauses gifts from one sender to one receiver above this many
	// coins in 24 hours and alerts moderators (S3 "looks like a scam").
	scamCoinsPerDay = 2000
	// maxMonthlyLimit bounds the user's own monthly spending limit.
	maxMonthlyLimit = 1_000_000
	maxIdemKeyLen   = 200
	maxRestore      = 20
	planJobEvery    = 10 * time.Minute
)

type service struct {
	app   *core.App
	store StoreVerifier
}

// Register adds this package's HTTP routes and background jobs.
// ctx is cancelled on shutdown.
func Register(ctx context.Context, a *core.App) {
	s := &service{app: a, store: currentVerifier()}

	a.Route("GET /v1/plus", s.on(s.getPlus))
	a.Route("POST /v1/plus/verify", s.on(s.verifyPlus))
	a.Route("POST /v1/plus/restore", s.on(s.restorePlus))

	a.Route("GET /v1/coins", s.on(s.getCoins))
	a.Route("POST /v1/coins/verify", s.on(s.verifyCoins))
	a.Route("GET /v1/coins/history", s.on(s.coinHistory))
	a.Route("PUT /v1/coins/limit", s.on(s.setCoinLimit))

	a.Route("GET /v1/gifts", s.on(s.getGifts))
	a.Route("POST /v1/gifts/send", s.on(s.sendGift))
	a.Route("DELETE /v1/me/gifts/{giftId}", s.on(s.hideGift))

	a.AdminOnly("POST /v1/admin/refunds", s.refund)

	a.Every(ctx, "plus-plans", planJobEvery, s.runPlanJob)
}

// on hides the money routes while the feature flag is off (PRD §12: later releases stay hidden).
func (s *service) on(fn httpx.HandlerFunc) httpx.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) error {
		if !s.app.Cfg.Features.Money {
			return httpx.Err(http.StatusForbidden, "feature_off", "This isn't available yet.")
		}
		return fn(w, r)
	}
}

// idemKey reads the Idempotency-Key header ("" when absent).
func idemKey(r *http.Request) (string, error) {
	k := strings.TrimSpace(r.Header.Get("Idempotency-Key"))
	if len(k) > maxIdemKeyLen {
		return "", httpx.Validation("idempotencyKey", "Too long.")
	}
	return k, nil
}
