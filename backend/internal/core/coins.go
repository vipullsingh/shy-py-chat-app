package core

import (
	"context"
	"net/http"

	"github.com/jackc/pgx/v5"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// The coin ledger is append-only (PRD §11 "Backend rules"). Every movement is
// one row with the balance after it, and an idempotency key so a retry can
// never charge or grant twice. users.coins mirrors the latest balance.

// CoinMove describes one ledger entry. Amount is negative for spending.
type CoinMove struct {
	UserID    string
	Amount    int
	Reason    string // purchase | gift_sent | promote | plus_monthly | refund | gift_refund | promo_refund | admin
	Note      string
	Reference string // gift id, topic id, purchase id…
	IdemKey   string // unique per user; "" = not idempotent
	// AllowNegative lets store refunds push the balance below zero (spending is then paused).
	AllowNegative bool
}

var ErrInsufficientCoins = httpx.Err(http.StatusPaymentRequired, "insufficient_coins", "You don't have enough coins.")
var ErrSpendingPaused = httpx.Err(http.StatusPaymentRequired, "spending_paused", "Spending is paused until your balance is above zero.")

// MoveCoins appends a ledger entry inside tx and returns the new balance.
// If the idempotency key was already used it returns the balance recorded by
// the first attempt and replayed=true, without moving coins again.
func (a *App) MoveCoins(ctx context.Context, tx pgx.Tx, m CoinMove) (balance int, replayed bool, err error) {
	if m.IdemKey != "" {
		err = tx.QueryRow(ctx, `select balance_after from coin_ledger where user_id=$1 and idem_key=$2`, m.UserID, m.IdemKey).Scan(&balance)
		if err == nil {
			return balance, true, nil
		}
		if !IsNoRows(err) {
			return 0, false, err
		}
	}
	// Lock the user row so concurrent moves serialise.
	var current int
	if err = tx.QueryRow(ctx, `select coins from users where id=$1 for update`, m.UserID).Scan(&current); err != nil {
		return 0, false, err
	}
	if m.Amount < 0 && !m.AllowNegative {
		if current < 0 {
			return current, false, ErrSpendingPaused
		}
		if current+m.Amount < 0 {
			return current, false, ErrInsufficientCoins
		}
	}
	balance = current + m.Amount
	var idem, ref *string
	if m.IdemKey != "" {
		idem = &m.IdemKey
	}
	if m.Reference != "" {
		ref = &m.Reference
	}
	if _, err = tx.Exec(ctx, `insert into coin_ledger(user_id, amount, reason, note, reference, idem_key, balance_after) values($1,$2,$3,$4,$5,$6,$7)`,
		m.UserID, m.Amount, m.Reason, m.Note, ref, idem, balance); err != nil {
		return 0, false, err
	}
	if _, err = tx.Exec(ctx, `update users set coins=$2, updated_at=now() where id=$1`, m.UserID, balance); err != nil {
		return 0, false, err
	}
	return balance, false, nil
}

// SpentThisMonth returns coins spent in the current calendar month (a positive number).
func (a *App) SpentThisMonth(ctx context.Context, q Querier, userID string) (int, error) {
	var n int
	err := q.QueryRow(ctx, `select coalesce(-sum(amount), 0)::int from coin_ledger
		where user_id=$1 and amount < 0 and reason in ('gift_sent','promote') and created_at >= date_trunc('month', now())`, userID).Scan(&n)
	return n, err
}

// CheckSpend enforces the user's own monthly spending limit before a spend.
func (a *App) CheckSpend(ctx context.Context, q Querier, userID string, coins int) error {
	var limit *int
	if err := q.QueryRow(ctx, `select coin_monthly_limit from users where id=$1`, userID).Scan(&limit); err != nil {
		return err
	}
	if limit == nil {
		return nil
	}
	spent, err := a.SpentThisMonth(ctx, q, userID)
	if err != nil {
		return err
	}
	if spent+coins > *limit {
		return httpx.ErrD(http.StatusTooManyRequests, "limit_reached", "This would go over your monthly spending limit.", map[string]any{"limit": *limit, "spent": spent, "plusRemoves": false})
	}
	return nil
}

// CoinsChanged tells the user's open apps about a new balance.
func (a *App) CoinsChanged(userID string, balance int) {
	a.Hub.Send(userID, "coins.updated", map[string]int{"balance": balance})
}
