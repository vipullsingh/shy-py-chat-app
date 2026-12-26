package money

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

var (
	errGiftsOff    = httpx.Conflict("gifts_off", "This person has gifts turned off.")
	errGiftsPaused = httpx.Conflict("gifts_paused", "Gifts to this person are paused for now.")
)

var giftContexts = map[string]bool{"call": true, "room": true, "chat": true, "topic": true, "profile": true}

// getGifts returns the catalogue with what the picker needs about the receiver.
func (s *service) getGifts(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	uid := httpx.UserID(ctx)
	wishlist := []string{}
	accepts := true
	if to := r.URL.Query().Get("for"); to != "" {
		if !core.IsUUID(to) {
			return httpx.ErrNotFound
		}
		blocked, err := s.app.Blocked(ctx, s.app.DB, uid, to)
		if err != nil {
			return err
		}
		_, ok, err := s.app.Brief(ctx, s.app.DB, to)
		if err != nil {
			return err
		}
		if blocked || !ok {
			accepts = false
		} else {
			priv, err := s.app.Privacy(ctx, s.app.DB, to)
			if err != nil {
				return err
			}
			accepts = priv.AcceptGifts
			var raw []string
			if err := s.app.DB.QueryRow(ctx, `select wishlist from users where id=$1`, to).Scan(&raw); err != nil && !core.IsNoRows(err) {
				return err
			}
			for _, id := range raw {
				if _, ok := giftByID[id]; ok {
					wishlist = append(wishlist, id)
				}
			}
		}
	}
	var balance int
	if err := s.app.DB.QueryRow(ctx, `select coins from users where id=$1`, uid).Scan(&balance); err != nil {
		return err
	}
	return httpx.OK(w, map[string]any{"gifts": catalogue, "wishlist": wishlist, "balance": balance, "receiverAccepts": accepts})
}

type giftSendReq struct {
	ToUserID string `json:"toUserId"`
	GiftID   string `json:"giftId"`
	Note     string `json:"note"`
	Context  struct {
		Type string `json:"type"`
		ID   string `json:"id"`
	} `json:"context"`
	ConfirmLarge bool `json:"confirmLarge"`
}

// sendGift moves the coins and records the gift in one transaction; the
// realtime events and the notification go out after commit.
func (s *service) sendGift(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	uid := httpx.UserID(ctx)
	var in giftSendReq
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	idem, err := idemKey(r)
	if err != nil {
		return err
	}
	if !core.IsUUID(in.ToUserID) {
		return httpx.Validation("toUserId", "Unknown person.")
	}
	if in.ToUserID == uid {
		return httpx.Validation("toUserId", "You can't send a gift to yourself.")
	}
	g, ok := giftByID[in.GiftID]
	if !ok {
		return httpx.Validation("giftId", "Unknown gift.")
	}
	if !giftContexts[in.Context.Type] {
		return httpx.Validation("context", "Unknown context.")
	}
	needsID := in.Context.Type == "call" || in.Context.Type == "room"
	if (needsID || in.Context.ID != "") && !core.IsUUID(in.Context.ID) {
		return httpx.Validation("context", "Unknown context.")
	}
	note := strings.TrimSpace(in.Note)
	if note != "" {
		if err := core.CheckText(note, core.TextRule{Field: "note", Max: s.app.Cfg.Limits.GiftNoteMax}); err != nil {
			return err
		}
	}
	// Suspended and banned accounts cannot send gifts.
	if err := s.app.Require(ctx, s.app.DB, uid, "gifts"); err != nil {
		return err
	}
	ledgerKey := ""
	if idem != "" {
		ledgerKey = "gift:" + idem
	}

	var balance, sent24h int
	replayed, paused := false, false
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		// Lock the sender first: concurrent sends serialise here, so the checks below cannot race.
		if err := tx.QueryRow(ctx, `select coins from users where id=$1 for update`, uid).Scan(&balance); err != nil {
			return err
		}
		if ledgerKey != "" {
			var one int
			err := tx.QueryRow(ctx, `select 1 from coin_ledger where user_id=$1 and idem_key=$2`, uid, ledgerKey).Scan(&one)
			if err == nil {
				replayed = true // a repeat returns the first result and moves nothing
				return nil
			}
			if !core.IsNoRows(err) {
				return err
			}
		}
		if blocked, err := s.app.Blocked(ctx, tx, uid, in.ToUserID); err != nil {
			return err
		} else if blocked {
			return httpx.ErrBlocked
		}
		if _, ok, err := s.app.Brief(ctx, tx, in.ToUserID); err != nil {
			return err
		} else if !ok {
			return httpx.ErrNotFound
		}
		priv, err := s.app.Privacy(ctx, tx, in.ToUserID)
		if err != nil {
			return err
		}
		if !priv.AcceptGifts {
			return errGiftsOff
		}
		if err := s.checkGiftContext(ctx, tx, uid, in); err != nil {
			return err
		}
		if balance < 0 {
			return core.ErrSpendingPaused
		}
		if balance < g.Coins {
			return core.ErrInsufficientCoins
		}
		// Scam guard: heavy spending toward one person pauses gifts and alerts moderators.
		if err := tx.QueryRow(ctx, `select coalesce(sum(coins),0)::int from user_gifts
			where from_id=$1 and to_id=$2 and created_at > now() - interval '24 hours'`, uid, in.ToUserID).Scan(&sent24h); err != nil {
			return err
		}
		if sent24h+g.Coins > scamCoinsPerDay {
			paused = true
			return errGiftsPaused
		}
		if err := s.app.CheckSpend(ctx, tx, uid, g.Coins); err != nil {
			return err
		}
		if g.Coins > s.app.Cfg.Limits.ConfirmSpendOver && !in.ConfirmLarge {
			return httpx.ErrD(http.StatusConflict, "confirm_required", "Confirm this gift to send it.", map[string]any{"coins": g.Coins})
		}
		var again bool
		balance, again, err = s.app.MoveCoins(ctx, tx, core.CoinMove{UserID: uid, Amount: -g.Coins, Reason: "gift_sent",
			Note: g.Name, Reference: g.ID, IdemKey: ledgerKey})
		if err != nil {
			return err
		}
		if again {
			replayed = true
			return nil
		}
		var ctxID *string
		if in.Context.ID != "" {
			ctxID = &in.Context.ID
		}
		_, err = tx.Exec(ctx, `insert into user_gifts(to_id, from_id, gift_id, coins, note, context_type, context_id) values($1,$2,$3,$4,$5,$6,$7)`,
			in.ToUserID, uid, g.ID, g.Coins, note, in.Context.Type, ctxID)
		return err
	})
	if paused {
		s.app.Go(func(ctx context.Context) { s.fileScamReport(ctx, uid, in.ToUserID, sent24h, g.Coins) })
	}
	if err != nil {
		return err
	}
	if !replayed {
		s.app.CoinsChanged(uid, balance)
		s.app.Go(func(ctx context.Context) { s.announceGift(ctx, uid, in, g, note) })
	}
	return httpx.OK(w, map[string]int{"balance": balance})
}

// checkGiftContext makes sure a call or room gift belongs to a call between the
// two people, or to a room that is still open.
func (s *service) checkGiftContext(ctx context.Context, q core.Querier, uid string, in giftSendReq) error {
	var ok bool
	var err error
	switch in.Context.Type {
	case "call":
		err = q.QueryRow(ctx, `select exists(select 1 from calls where id=$1 and ((user_a=$2 and user_b=$3) or (user_a=$3 and user_b=$2)))`,
			in.Context.ID, uid, in.ToUserID).Scan(&ok)
	case "room":
		err = q.QueryRow(ctx, `select exists(select 1 from rooms where id=$1 and status <> 'ended')`, in.Context.ID).Scan(&ok)
	default:
		return nil
	}
	if err != nil {
		return err
	}
	if !ok {
		return httpx.Validation("context", "Unknown context.")
	}
	return nil
}

// announceGift animates the gift for both people (or everyone in the room) and
// tells the receiver.
func (s *service) announceGift(ctx context.Context, from string, in giftSendReq, g Gift, note string) {
	brief, ok, err := s.app.Brief(ctx, s.app.DB, from)
	if err != nil || !ok {
		return
	}
	event := map[string]any{"giftId": g.ID, "from": brief, "toUserId": in.ToUserID, "note": note}
	if in.Context.Type == "room" {
		s.app.Hub.Publish("room:"+in.Context.ID, "room.gift", event)
	} else {
		s.app.Hub.SendMany([]string{from, in.ToUserID}, "call.gift", event)
	}
	s.app.Notify(ctx, core.Notice{UserID: in.ToUserID, Kind: "gift", ActorID: from,
		Text: brief.Nickname + " sent you a gift: " + g.Name, TextHI: brief.Nickname + " ने आपको एक उपहार भेजा: " + g.Name, Target: &core.Target{Type: "user", ID: from}, PrefKey: "gifts"})
	s.app.SendBadges(ctx, in.ToUserID)
}

// fileScamReport puts a system report (no reporter) in the moderators' queue,
// at most one open report per pair.
func (s *service) fileScamReport(ctx context.Context, from, to string, sent24h, attempted int) {
	evidence, _ := json.Marshal(map[string]any{"kind": "gift_scam_guard", "senderId": from, "receiverId": to,
		"coinsLast24h": sent24h, "attemptedCoins": attempted})
	err := s.app.Tx(ctx, func(tx pgx.Tx) error {
		// Serialise per pair so two paused attempts cannot both file a report.
		if _, err := tx.Exec(ctx, `select pg_advisory_xact_lock(hashtextextended($1, 0))`, "gift-scam:"+from+":"+to); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `insert into reports(reporter_id, target_type, target_id, target_user_id, reason, details, evidence, priority)
			select null::uuid, 'profile', $1::text, $1::uuid, 'scam', 'Gifts paused: heavy spending toward one person in 24 hours.', $2, 2
			where not exists(select 1 from reports where status='open' and reporter_id is null and target_user_id=$1::uuid
				and evidence->>'kind'='gift_scam_guard' and evidence->>'senderId'=$3)`, to, evidence, from)
		return err
	})
	if err != nil {
		slog.Error("scam report", "err", err)
	}
}

// hideGift hides every received gift of one type from my profile (S3: receivers can hide or remove any gift).
func (s *service) hideGift(w http.ResponseWriter, r *http.Request) error {
	giftID := r.PathValue("giftId")
	if len(giftID) == 0 || len(giftID) > 64 {
		return httpx.ErrNotFound
	}
	if _, err := s.app.DB.Exec(r.Context(), `update user_gifts set hidden=true where to_id=$1 and gift_id=$2 and not hidden`,
		httpx.UserID(r.Context()), giftID); err != nil {
		return err
	}
	return httpx.NoContent(w)
}
