package money

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/config"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// coinEntry matches CoinEntry in docs/api.md.
type coinEntry struct {
	ID           string    `json:"id"`
	Amount       int       `json:"amount"`
	Reason       string    `json:"reason"`
	Note         string    `json:"note"`
	BalanceAfter int       `json:"balanceAfter"`
	CreatedAt    time.Time `json:"createdAt"`
}

type coinsView struct {
	Balance        int               `json:"balance"`
	Packs          []config.CoinPack `json:"packs"`
	MonthlyLimit   *int              `json:"monthlyLimit"`
	SpentThisMonth int               `json:"spentThisMonth"`
	Paused         bool              `json:"paused"`
}

func (s *service) coinPack(productID string) (config.CoinPack, bool) {
	for _, p := range s.app.Prices().Coins {
		if p.ProductID == productID {
			return p, true
		}
	}
	return config.CoinPack{}, false
}

func (s *service) coinsView(ctx context.Context, uid string) (coinsView, error) {
	v := coinsView{Packs: s.app.Prices().Coins}
	if v.Packs == nil {
		v.Packs = []config.CoinPack{}
	}
	if err := s.app.DB.QueryRow(ctx, `select coins, coin_monthly_limit from users where id=$1`, uid).Scan(&v.Balance, &v.MonthlyLimit); err != nil {
		return v, err
	}
	spent, err := s.app.SpentThisMonth(ctx, s.app.DB, uid)
	v.SpentThisMonth = spent
	// A store refund can push the balance below zero; spending pauses until it is back above zero.
	v.Paused = v.Balance < 0
	return v, err
}

func (s *service) getCoins(w http.ResponseWriter, r *http.Request) error {
	v, err := s.coinsView(r.Context(), httpx.UserID(r.Context()))
	if err != nil {
		return err
	}
	return httpx.OK(w, v)
}

// verifyCoins credits a coin pack after the store confirms the purchase. The
// ledger entry is keyed by the receipt hash, so a retry can never credit twice.
// Purchased coins never expire and cannot be transferred or cashed out: there
// is no route that moves coins between users or out of the app.
func (s *service) verifyCoins(w http.ResponseWriter, r *http.Request) error {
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
	if _, ok := s.coinPack(in.ProductID); !ok {
		return httpx.Validation("productId", "Unknown coin pack.")
	}
	v, err := s.verify(ctx, uid, in, idem)
	if err != nil {
		return err
	}
	pack, ok := s.coinPack(v.ProductID)
	if !ok {
		return httpx.Validation("productId", "Unknown coin pack.")
	}
	var balance int
	fresh := false
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		id, f, e := s.recordPurchase(ctx, tx, uid, "coins", v, idem)
		if e != nil {
			return e
		}
		if !f {
			return tx.QueryRow(ctx, `select coins from users where id=$1`, uid).Scan(&balance)
		}
		var replayed bool
		balance, replayed, e = s.app.MoveCoins(ctx, tx, core.CoinMove{UserID: uid, Amount: pack.Coins, Reason: "purchase",
			Note: fmt.Sprintf("%d coins", pack.Coins), Reference: id, IdemKey: "purchase:" + v.ReceiptHash})
		fresh = !replayed
		return e
	})
	if err != nil {
		return err
	}
	if fresh {
		s.app.CoinsChanged(uid, balance)
	}
	return httpx.OK(w, map[string]int{"balance": balance})
}

func (s *service) coinHistory(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	offset, limit := httpx.Page(r)
	rows, err := s.app.DB.Query(ctx, `select id, amount, reason, note, balance_after, created_at from coin_ledger
		where user_id=$1 order by created_at desc, id desc offset $2 limit $3`, httpx.UserID(ctx), offset, limit+1)
	if err != nil {
		return err
	}
	items, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (coinEntry, error) {
		var e coinEntry
		err := row.Scan(&e.ID, &e.Amount, &e.Reason, &e.Note, &e.BalanceAfter, &e.CreatedAt)
		e.CreatedAt = e.CreatedAt.UTC()
		return e, err
	})
	if err != nil {
		return err
	}
	next := ""
	if len(items) > limit {
		items = items[:limit]
		next = httpx.NextOffset(offset, limit, limit)
	}
	return httpx.OK(w, httpx.NewList(items, next))
}

// setCoinLimit sets or clears (null) the user's own monthly spending limit.
func (s *service) setCoinLimit(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	uid := httpx.UserID(ctx)
	var in struct {
		MonthlyLimit *json.Number `json:"monthlyLimit"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	var limit *int
	if in.MonthlyLimit != nil {
		n, err := in.MonthlyLimit.Int64()
		if err != nil || n < 0 || n > int64(s.app.Limits().SpendLimitMax) {
			return httpx.Validation("monthlyLimit", "Enter a whole number of coins.")
		}
		v := int(n)
		limit = &v
	}
	if _, err := s.app.DB.Exec(ctx, `update users set coin_monthly_limit=$2, updated_at=now() where id=$1`, uid, limit); err != nil {
		return err
	}
	v, err := s.coinsView(ctx, uid)
	if err != nil {
		return err
	}
	return httpx.OK(w, v)
}

// refund (admins) records a store refund by hand.
func (s *service) refund(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	var in struct {
		PurchaseID string `json:"purchaseId"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if !core.IsUUID(in.PurchaseID) {
		return httpx.Validation("purchaseId", "Unknown purchase.")
	}
	actor := httpx.UserID(ctx)
	balance, err := s.refundPurchase(ctx, in.PurchaseID, &actor)
	if err != nil {
		return err
	}
	return httpx.OK(w, map[string]any{"purchaseId": in.PurchaseID, "status": "refunded", "balance": balance, "paused": balance < 0})
}

// refundPurchase marks a purchase refunded and removes its coins, even below
// zero (spending then pauses until the balance is back above zero). A refunded
// Plus purchase ends the plan. A repeat changes nothing and returns the same
// balance. actor is the admin, or nil when the store's own notice did it.
func (s *service) refundPurchase(ctx context.Context, purchaseID string, actor *string) (balance int, err error) {
	var uid string
	changed := false
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		var kind, product, status string
		err := tx.QueryRow(ctx, `select user_id, kind, product_id, status from purchases where id=$1 for update`, purchaseID).Scan(&uid, &kind, &product, &status)
		if core.IsNoRows(err) {
			return httpx.ErrNotFound
		}
		if err != nil {
			return err
		}
		if status == "refunded" { // a repeat returns the first result
			return tx.QueryRow(ctx, `select coins from users where id=$1`, uid).Scan(&balance)
		}
		if _, err = tx.Exec(ctx, `update purchases set status='refunded' where id=$1`, purchaseID); err != nil {
			return err
		}
		switch kind {
		case "coins":
			pack, ok := s.coinPack(product)
			if !ok {
				// The pack left the catalogue: take back what the ledger says was credited.
				if err = tx.QueryRow(ctx, `select coalesce(sum(amount),0)::int from coin_ledger where user_id=$1 and reason='purchase' and reference=$2`,
					uid, purchaseID).Scan(&pack.Coins); err != nil {
					return err
				}
			}
			var replayed bool
			balance, replayed, err = s.app.MoveCoins(ctx, tx, core.CoinMove{UserID: uid, Amount: -pack.Coins, Reason: "refund",
				Note: "Store refund", Reference: purchaseID, IdemKey: "refund:" + purchaseID, AllowNegative: true})
			if err != nil {
				return err
			}
			changed = !replayed
		default: // plus
			if _, err = tx.Exec(ctx, `update users set plan_tier='free', plan_status='none', plan_product=null, plan_renews_at=null, updated_at=now()
				where id=$1 and plan_product=$2`, uid, product); err != nil {
				return err
			}
			if err = tx.QueryRow(ctx, `select coins from users where id=$1`, uid).Scan(&balance); err != nil {
				return err
			}
		}
		data, _ := json.Marshal(map[string]any{"userId": uid, "kind": kind, "productId": product, "byStore": actor == nil})
		_, err = tx.Exec(ctx, `insert into audit_log(actor_id, action, target_type, target_id, data) values($1,'refund','purchase',$2,$3)`,
			actor, purchaseID, data)
		return err
	})
	if err != nil {
		return 0, err
	}
	if changed {
		s.app.CoinsChanged(uid, balance)
	}
	return balance, nil
}
