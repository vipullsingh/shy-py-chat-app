package talk

import (
	"context"
	"fmt"
	"log/slog"

	"github.com/jackc/pgx/v5"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
)

// Promotion delivery (PRD H5): "If ShyPy fails to deliver the promotion, coins
// return automatically." A promotion counts as delivered once the topic has
// been served in a promoted feed slot at least once. When a promotion ends
// with no such showing, and the topic was not taken down (by moderators or by
// its author), every coin spent on that promotion goes back as a promo_refund
// ledger entry. The ledger stays append-only and each refund is idempotent.

// promoShown records that these topics were served in a promoted slot.
func (s *service) promoShown(ids []string) {
	if len(ids) == 0 {
		return
	}
	s.app.Go(func(ctx context.Context) {
		if _, err := s.app.DB.Exec(ctx, `update topics set promo_shown = promo_shown + 1 where id = any($1::uuid[])`, ids); err != nil {
			slog.Warn("promotion showing not recorded", "err", err)
		}
	})
}

// settlePromotions checks promotions that have ended and refunds the ones that were never shown.
func (s *service) settlePromotions(ctx context.Context) error {
	ids, err := collect(ctx, s.app.DB, `select id::text from topics
		where promoted_until is not null and promoted_until <= now() and promo_settled_at is null order by promoted_until limit 200`)
	if err != nil {
		return err
	}
	for _, id := range ids {
		if err := s.settlePromotion(ctx, id); err != nil {
			slog.Warn("promotion not settled", "topic", id, "err", err)
		}
	}
	return nil
}

func (s *service) settlePromotion(ctx context.Context, topicID string) error {
	var author string
	refunded, balance := 0, 0
	err := s.app.Tx(ctx, func(tx pgx.Tx) error {
		refunded = 0
		var status string
		var shown int
		var settled bool
		err := tx.QueryRow(ctx, `select author_id, status, promo_shown, promo_settled_at is not null from topics
			where id = $1 and promoted_until <= now() for update`, topicID).Scan(&author, &status, &shown, &settled)
		if core.IsNoRows(err) {
			return nil // promoted again in the meantime
		}
		if err != nil || settled {
			return err
		}
		if _, err := tx.Exec(ctx, `update topics set promo_settled_at = now() where id = $1`, topicID); err != nil {
			return err
		}
		// Shown at least once, or taken down: the coins stay spent.
		if shown > 0 || status == "rejected" || status == "deleted" {
			return nil
		}
		rows, err := tx.Query(ctx, `select l.id::text, -l.amount from coin_ledger l join topics t on t.id = $1
			where l.user_id = t.author_id and l.reason = 'promote' and l.reference = $1::text and l.amount < 0
			  and l.created_at >= coalesce(t.promo_started_at, '-infinity') order by l.created_at`, topicID)
		if err != nil {
			return err
		}
		type spend struct {
			id    string
			coins int
		}
		spends, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (spend, error) {
			var x spend
			return x, r.Scan(&x.id, &x.coins)
		})
		if err != nil {
			return err
		}
		for _, x := range spends {
			bal, replayed, err := s.app.MoveCoins(ctx, tx, core.CoinMove{UserID: author, Amount: x.coins, Reason: "promo_refund",
				Note: "Promotion not shown", Reference: topicID, IdemKey: "promo_refund:" + x.id})
			if err != nil {
				return err
			}
			balance = bal
			if !replayed {
				refunded += x.coins
			}
		}
		return nil
	})
	if err != nil || refunded == 0 {
		return err
	}
	s.app.CoinsChanged(author, balance)
	s.app.Notify(ctx, core.Notice{UserID: author, Kind: "account",
		Text:   fmt.Sprintf("Your promotion wasn't shown to anyone, so %d coins are back in your balance.", refunded),
		TextHI: fmt.Sprintf("आपका प्रमोशन किसी को नहीं दिखा, इसलिए %d कॉइन आपके बैलेंस में वापस आ गए हैं।", refunded),
		Target: &core.Target{Type: "coins", ID: topicID}, NoPush: true})
	return nil
}
