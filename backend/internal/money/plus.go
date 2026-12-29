package money

import (
	"context"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/config"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// plan matches Me["plan"] in docs/api.md.
type plan struct {
	Tier      string     `json:"tier"`
	RenewsAt  *time.Time `json:"renewsAt"`
	ProductID *string    `json:"productId"`
	Status    string     `json:"status"`
}

type planOption struct {
	ProductID   string `json:"productId"`
	Months      int    `json:"months"`
	INR         int    `json:"inr"`
	PerMonthINR int    `json:"perMonthInr"`
	Best        bool   `json:"best"`
}

// benefit is one row of the S1 comparison table. The app localises the label by key.
type benefit struct {
	Key  string `json:"key"`
	Free string `json:"free"`
	Plus string `json:"plus"`
}

func (s *service) loadPlan(ctx context.Context, q core.Querier, userID string) (plan, error) {
	var p plan
	err := q.QueryRow(ctx, `select plan_tier, plan_renews_at, plan_product, plan_status from users where id=$1`, userID).
		Scan(&p.Tier, &p.RenewsAt, &p.ProductID, &p.Status)
	if p.RenewsAt != nil {
		t := p.RenewsAt.UTC()
		p.RenewsAt = &t
	}
	return p, err
}

func (s *service) plusPlan(productID string) (config.PlusPlan, bool) {
	for _, p := range s.app.Prices().Plus {
		if p.ProductID == productID {
			return p, true
		}
	}
	return config.PlusPlan{}, false
}

// benefits is the PRD S1 table, with the numbers taken from config.
func (s *service) benefits() []benefit {
	l := s.app.Limits()
	n := strconv.Itoa
	return []benefit{
		{"talking", "Yes", "Yes"},
		{"carouselCards", n(l.FreeCarouselCards), "Unlimited"},
		{"talkRequests", n(l.FreeRequestsPerDay) + " (up to " + n(l.FreeCarouselRequests) + " in the Carousel)", "Unlimited"},
		{"carouselUndo", "No", "Yes"},
		{"stateAgeFilters", "No", "Yes"},
		{"visitors", "Count only", "Full list, " + n(l.VisitorsDays) + " days"},
		{"privateBrowsing", "No", "Yes"},
		{"clubsLed", n(l.FreeClubsLed), n(l.PlusClubsLed)},
		{"profileStyle", "No", "Yes"},
		{"monthlyCoins", "None", n(l.PlusMonthlyCoins)},
	}
}

func (s *service) getPlus(w http.ResponseWriter, r *http.Request) error {
	p, err := s.loadPlan(r.Context(), s.app.DB, httpx.UserID(r.Context()))
	if err != nil {
		return err
	}
	longest := 0
	for _, o := range s.app.Prices().Plus {
		longest = max(longest, o.Months)
	}
	plans := make([]planOption, 0, len(s.app.Prices().Plus))
	for _, o := range s.app.Prices().Plus {
		plans = append(plans, planOption{ProductID: o.ProductID, Months: o.Months, INR: o.INR,
			PerMonthINR: int(math.Round(float64(o.INR) / float64(max(o.Months, 1)))), Best: o.Months == longest && longest > 1})
	}
	return httpx.OK(w, map[string]any{"plan": p, "plans": plans, "benefits": s.benefits()})
}

func (s *service) verifyPlus(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	uid := httpx.UserID(ctx)
	var in purchaseReq
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	idem, err := idemKey(r)
	if err != nil {
		return err
	}
	if _, ok := s.plusPlan(strings.TrimSpace(in.ProductID)); !ok {
		return httpx.Validation("productId", "Unknown plan.")
	}
	v, err := s.verify(ctx, uid, in, idem)
	if err != nil {
		return err
	}
	p, _, err := s.grantPlus(ctx, uid, v, idem)
	if err != nil {
		return err
	}
	return httpx.OK(w, map[string]any{"plan": p})
}

// grantPlus records a verified Plus purchase and applies it once.
func (s *service) grantPlus(ctx context.Context, uid string, v verified, idem string) (p plan, fresh bool, err error) {
	opt, ok := s.plusPlan(v.ProductID)
	if !ok {
		return p, false, httpx.Validation("productId", "Unknown plan.")
	}
	balance, coins := 0, false
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		var e error
		if _, fresh, e = s.recordPurchase(ctx, tx, uid, "plus", v, idem); e != nil {
			return e
		}
		if fresh {
			if balance, coins, e = s.applyPlus(ctx, tx, uid, opt, v.ExpiresAt); e != nil {
				return e
			}
		}
		p, e = s.loadPlan(ctx, tx, uid)
		return e
	})
	if err == nil && coins {
		s.app.CoinsChanged(uid, balance)
	}
	return p, fresh, err
}

// applyPlus starts or extends the plan and grants this period's coins.
func (s *service) applyPlus(ctx context.Context, tx pgx.Tx, uid string, opt config.PlusPlan, expires time.Time) (balance int, coins bool, err error) {
	var tier string
	var renews *time.Time
	if err = tx.QueryRow(ctx, `select plan_tier, plan_renews_at from users where id=$1 for update`, uid).Scan(&tier, &renews); err != nil {
		return 0, false, err
	}
	now := s.app.Now().UTC()
	base := now
	if tier == "plus" && renews != nil && renews.After(now) {
		base = *renews // buying again while subscribed extends the plan
	}
	until := base.AddDate(0, opt.Months, 0)
	if !expires.IsZero() {
		until = expires
	}
	if _, err = tx.Exec(ctx, `update users set plan_tier='plus', plan_product=$2, plan_renews_at=$3, plan_status='active', updated_at=now() where id=$1`,
		uid, opt.ProductID, until.UTC()); err != nil {
		return 0, false, err
	}
	return s.grantMonthly(ctx, tx, uid)
}

// grantMonthly gives an active Plus member the monthly coins once per period.
// The period is anchored on plan_coins_granted_at, and the ledger key
// "plus:<period start>" makes a second grant for the same period impossible.
func (s *service) grantMonthly(ctx context.Context, tx pgx.Tx, uid string) (balance int, granted bool, err error) {
	now := s.app.Now().UTC()
	var due bool
	var period time.Time
	err = tx.QueryRow(ctx, `select plan_coins_granted_at is null or plan_coins_granted_at + interval '1 month' <= $2,
			coalesce(plan_coins_granted_at + interval '1 month', $2)
		from users where id=$1 and plan_tier='plus' and plan_status='active' for update`, uid, now).Scan(&due, &period)
	if core.IsNoRows(err) || (err == nil && !due) {
		return 0, false, nil
	}
	if err != nil {
		return 0, false, err
	}
	amount := s.app.Limits().PlusMonthlyCoins
	if amount <= 0 {
		return 0, false, nil
	}
	balance, replayed, err := s.app.MoveCoins(ctx, tx, core.CoinMove{UserID: uid, Amount: amount, Reason: "plus_monthly",
		Note: "ShyPy Plus monthly coins", IdemKey: "plus:" + period.UTC().Format("2006-01-02")})
	if err != nil {
		return 0, false, err
	}
	if _, err = tx.Exec(ctx, `update users set plan_coins_granted_at=$2 where id=$1`, uid, now); err != nil {
		return 0, false, err
	}
	return balance, !replayed, nil
}

type restoreReq struct {
	Platform string   `json:"platform"`
	Receipts []string `json:"receipts"`
}

// restorePlus re-applies Plus purchases the store still knows about (S1 "Restore purchases").
// Receipts already recorded for this account change nothing; receipts that
// belong to another account or fail verification are skipped.
// In dev, a receipt is "<productId>" or "<productId>:<anything>".
func (s *service) restorePlus(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	uid := httpx.UserID(ctx)
	var in restoreReq
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if len(in.Receipts) > maxRestore {
		return httpx.Validation("receipts", "Too many receipts.")
	}
	restored := 0
	var firstErr error
	for _, receipt := range in.Receipts {
		req := purchaseReq{Platform: in.Platform, Receipt: receipt}
		if in.Platform == "dev" {
			req.ProductID, _, _ = strings.Cut(receipt, ":")
		}
		v, err := s.verify(ctx, uid, req, "")
		if err == nil {
			var fresh bool
			if _, fresh, err = s.grantPlus(ctx, uid, v, ""); err == nil && fresh {
				restored++
			}
		}
		if err != nil {
			var he *httpx.Error
			if !asHTTP(err, &he) {
				return err
			}
			if firstErr == nil {
				firstErr = err
			}
		}
	}
	// A platform the server cannot verify at all is an error, not an empty restore.
	if restored == 0 && firstErr != nil && (firstErr == errStoreNotConfigured || isPlatformError(firstErr)) {
		return firstErr
	}
	p, err := s.loadPlan(ctx, s.app.DB, uid)
	if err != nil {
		return err
	}
	return httpx.OK(w, map[string]any{"plan": p, "restored": restored})
}

// runPlanJob moves lapsed plans to grace, downgrades plans whose grace has run
// out, and grants the monthly coins to active Plus members.
func (s *service) runPlanJob(ctx context.Context) error {
	now := s.app.Now().UTC()
	if _, err := s.app.DB.Exec(ctx, `update users set plan_status='grace', updated_at=now()
		where plan_tier='plus' and plan_status='active' and plan_renews_at is not null and plan_renews_at <= $1`, now); err != nil {
		return err
	}
	if _, err := s.app.DB.Exec(ctx, `update users set plan_tier='free', plan_status='none', plan_product=null, plan_renews_at=null, updated_at=now()
		where plan_tier='plus' and plan_status='grace' and plan_renews_at <= $1`, now.AddDate(0, 0, -s.app.Limits().PlanGraceDays)); err != nil {
		return err
	}
	rows, err := s.app.DB.Query(ctx, `select id from users
		where plan_tier='plus' and plan_status='active' and status='active'
		  and (plan_coins_granted_at is null or plan_coins_granted_at + interval '1 month' <= $1)
		order by plan_coins_granted_at nulls first limit 500`, now)
	if err != nil {
		return err
	}
	ids, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return err
	}
	for _, id := range ids {
		var balance int
		var granted bool
		err := s.app.Tx(ctx, func(tx pgx.Tx) error {
			var e error
			balance, granted, e = s.grantMonthly(ctx, tx, id)
			return e
		})
		if err != nil {
			return err
		}
		if granted {
			s.app.CoinsChanged(id, balance)
		}
	}
	return nil
}
