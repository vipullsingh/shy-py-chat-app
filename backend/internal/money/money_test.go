package money

import (
	"context"
	"fmt"
	"os"
	"testing"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/coretest"
)

func TestMain(m *testing.M) { os.Exit(coretest.Main(m, Register)) }

var bg = context.Background()

func exec(t *testing.T, sql string, args ...any) {
	t.Helper()
	if _, err := coretest.App().DB.Exec(bg, sql, args...); err != nil {
		t.Fatalf("exec: %v", err)
	}
}

func intOf(t *testing.T, sql string, args ...any) int {
	t.Helper()
	var n int
	if err := coretest.App().DB.QueryRow(bg, sql, args...).Scan(&n); err != nil {
		t.Fatalf("query: %v", err)
	}
	return n
}

func balanceOf(t *testing.T, u coretest.User) int {
	t.Helper()
	return intOf(t, `select coins from users where id=$1`, u.ID)
}

func moderator(t *testing.T) coretest.User {
	t.Helper()
	u := coretest.NewUser(t, "Admin", "role='admin'")
	tok, err := coretest.App().IssueAccess(u.ID, "", "admin")
	if err != nil {
		t.Fatal(err)
	}
	u.Token = tok
	return u
}

func buy(t *testing.T, u coretest.User, product, receipt string, headers ...string) coretest.Resp {
	t.Helper()
	return coretest.Do(t, "POST", "/v1/coins/verify", u.Token, map[string]any{"platform": "dev", "productId": product, "receipt": receipt}, headers...)
}

func gift(t *testing.T, from, to coretest.User, giftID string, extra map[string]any, headers ...string) coretest.Resp {
	t.Helper()
	body := map[string]any{"toUserId": to.ID, "giftId": giftID, "context": map[string]any{"type": "profile", "id": to.ID}}
	for k, v := range extra {
		body[k] = v
	}
	if len(headers) == 0 { // every spend needs a key; tests that do not care get a fresh one
		giftKeys++
		headers = []string{"Idempotency-Key", fmt.Sprintf("auto-%d", giftKeys)}
	}
	return coretest.Do(t, "POST", "/v1/gifts/send", from.Token, body, headers...)
}

var giftKeys int

func TestCoinPurchaseCreditsOnce(t *testing.T) {
	a := coretest.App()
	u := coretest.NewUser(t, "Meera")
	other := coretest.NewUser(t, "Kabir")

	got := coretest.Must(t, buy(t, u, "coins_100", "receipt-1"), 200).Map(t)
	if got["balance"] != float64(100) {
		t.Fatalf("first purchase: %v", got)
	}
	// A replayed receipt returns the same result and credits nothing.
	if got := coretest.Must(t, buy(t, u, "coins_100", "receipt-1"), 200).Map(t); got["balance"] != float64(100) {
		t.Fatalf("replayed receipt credited again: %v", got)
	}
	// A replayed Idempotency-Key does not credit twice, even with a new receipt string or none.
	coretest.Must(t, buy(t, u, "coins_300", "receipt-2", "Idempotency-Key", "k1"), 200)
	coretest.Must(t, buy(t, u, "coins_300", "receipt-3", "Idempotency-Key", "k1"), 200)
	coretest.Must(t, buy(t, u, "coins_100", "", "Idempotency-Key", "k2"), 200)
	coretest.Must(t, buy(t, u, "coins_100", "", "Idempotency-Key", "k2"), 200)
	if b := balanceOf(t, u); b != 500 {
		t.Fatalf("balance = %d, want 500", b)
	}
	if n := intOf(t, `select count(*) from coin_ledger where user_id=$1 and reason='purchase'`, u.ID); n != 3 {
		t.Fatalf("ledger entries = %d, want 3", n)
	}
	// A receipt used by another account is a conflict.
	if r := buy(t, other, "coins_100", "receipt-1"); r.Status != 409 || r.ErrCode() != "receipt_used" {
		t.Fatalf("other account: %d %s", r.Status, r.Body)
	}
	if r := buy(t, u, "coins_9", "x"); r.Status != 422 {
		t.Fatalf("unknown pack: %d %s", r.Status, r.Body)
	}
	// Real stores go through the verifier; the default one refuses.
	r := coretest.Do(t, "POST", "/v1/coins/verify", u.Token, map[string]any{"platform": "ios", "productId": "coins_100", "receipt": "abc"})
	if r.Status != 503 || r.ErrCode() != "store_not_configured" {
		t.Fatalf("ios without verifier: %d %s", r.Status, r.Body)
	}
	if b := balanceOf(t, other); b != 0 {
		t.Fatalf("other balance = %d", b)
	}

	// Outside dev the "dev" platform is refused for coins and Plus.
	a.Cfg.Env = "prod"
	defer func() { a.Cfg.Env = "dev" }()
	if r := buy(t, other, "coins_100", "receipt-9"); r.Status != 422 || balanceOf(t, other) != 0 {
		t.Fatalf("prod must reject dev: %d %s", r.Status, r.Body)
	}
	r = coretest.Do(t, "POST", "/v1/plus/verify", other.Token, map[string]any{"platform": "dev", "productId": "plus_1m", "receipt": "p"})
	if r.Status != 422 || intOf(t, `select count(*) from users where id=$1 and plan_tier='plus'`, other.ID) != 0 {
		t.Fatalf("prod must reject dev plus: %d %s", r.Status, r.Body)
	}
}

func TestCoinsViewHistoryAndLimit(t *testing.T) {
	u := coretest.NewUser(t, "Zoya")
	coretest.Must(t, buy(t, u, "coins_300", "zr1"), 200)
	v := coretest.Must(t, coretest.Do(t, "GET", "/v1/coins", u.Token, nil), 200).Map(t)
	if v["balance"] != float64(300) || v["monthlyLimit"] != nil || v["paused"] != false || len(v["packs"].([]any)) != 3 {
		t.Fatalf("coins = %v", v)
	}
	v = coretest.Must(t, coretest.Do(t, "PUT", "/v1/coins/limit", u.Token, `{"monthlyLimit":200}`), 200).Map(t)
	if v["monthlyLimit"] != float64(200) {
		t.Fatalf("limit = %v", v)
	}
	if r := coretest.Do(t, "PUT", "/v1/coins/limit", u.Token, `{"monthlyLimit":-1}`); r.Status != 422 {
		t.Fatalf("negative limit: %d", r.Status)
	}
	v = coretest.Must(t, coretest.Do(t, "PUT", "/v1/coins/limit", u.Token, `{"monthlyLimit":null}`), 200).Map(t)
	if v["monthlyLimit"] != nil {
		t.Fatalf("cleared limit = %v", v)
	}
	h := coretest.Must(t, coretest.Do(t, "GET", "/v1/coins/history", u.Token, nil), 200).Map(t)
	items := h["items"].([]any)
	if len(items) != 1 || items[0].(map[string]any)["reason"] != "purchase" || items[0].(map[string]any)["balanceAfter"] != float64(300) {
		t.Fatalf("history = %v", h)
	}
}

func TestPlusGrantAndMonthlyCoinsOncePerPeriod(t *testing.T) {
	a := coretest.App()
	s := &service{app: a, store: unconfiguredStore{}}
	u := coretest.NewUser(t, "Arjun")

	info := coretest.Must(t, coretest.Do(t, "GET", "/v1/plus", u.Token, nil), 200).Map(t)
	plans := info["plans"].([]any)
	last := plans[len(plans)-1].(map[string]any)
	if len(plans) != 3 || last["best"] != true || last["perMonthInr"] != float64(83) || info["plan"].(map[string]any)["tier"] != "free" || len(info["benefits"].([]any)) < 10 {
		t.Fatalf("plus = %v", info)
	}

	body := map[string]any{"platform": "dev", "productId": "plus_1m", "receipt": "plus-r1"}
	got := coretest.Must(t, coretest.Do(t, "POST", "/v1/plus/verify", u.Token, body), 200).Map(t)
	p := got["plan"].(map[string]any)
	if p["tier"] != "plus" || p["status"] != "active" || p["productId"] != "plus_1m" || p["renewsAt"] == nil {
		t.Fatalf("plan = %v", p)
	}
	if b := balanceOf(t, u); b != 100 {
		t.Fatalf("monthly coins = %d, want 100", b)
	}
	// Replaying the receipt neither extends the plan nor grants coins again.
	again := coretest.Must(t, coretest.Do(t, "POST", "/v1/plus/verify", u.Token, body), 200).Map(t)["plan"].(map[string]any)
	if again["renewsAt"] != p["renewsAt"] || balanceOf(t, u) != 100 {
		t.Fatalf("replay changed the plan: %v", again)
	}
	// The job grants nothing more inside the same period…
	if err := s.runPlanJob(bg); err != nil {
		t.Fatal(err)
	}
	if b := balanceOf(t, u); b != 100 {
		t.Fatalf("second grant in one period: %d", b)
	}
	// …and exactly once when the next period starts.
	exec(t, `update users set plan_coins_granted_at = now() - interval '32 days', plan_renews_at = now() + interval '60 days' where id=$1`, u.ID)
	for i := 0; i < 2; i++ {
		if err := s.runPlanJob(bg); err != nil {
			t.Fatal(err)
		}
	}
	if b := balanceOf(t, u); b != 200 {
		t.Fatalf("next period: %d, want 200", b)
	}

	// A lapsed plan gets a grace period first, then drops to free.
	exec(t, `update users set plan_renews_at = now() - interval '1 day' where id=$1`, u.ID)
	if err := s.runPlanJob(bg); err != nil {
		t.Fatal(err)
	}
	if n := intOf(t, `select count(*) from users where id=$1 and plan_tier='plus' and plan_status='grace'`, u.ID); n != 1 {
		t.Fatal("want grace after the renewal date")
	}
	exec(t, `update users set plan_renews_at = now() - interval '4 days' where id=$1`, u.ID)
	if err := s.runPlanJob(bg); err != nil {
		t.Fatal(err)
	}
	if n := intOf(t, `select count(*) from users where id=$1 and plan_tier='free' and plan_status='none'`, u.ID); n != 1 {
		t.Fatal("want free after the grace period")
	}
	// Restore brings nothing back for a receipt that is already recorded.
	r := coretest.Must(t, coretest.Do(t, "POST", "/v1/plus/restore", u.Token, map[string]any{"platform": "dev", "receipts": []string{"plus_3m:new"}}), 200).Map(t)
	if r["restored"] != float64(1) || r["plan"].(map[string]any)["tier"] != "plus" {
		t.Fatalf("restore = %v", r)
	}
	if b := balanceOf(t, u); b != 200 {
		t.Fatalf("resubscribing inside the period must not grant again: %d", b)
	}
}

func TestGiftSend(t *testing.T) {
	a := coretest.App()
	from := coretest.NewUser(t, "Riya", "coins=1000")
	to := coretest.NewUser(t, "Dev")

	picker := coretest.Must(t, coretest.Do(t, "GET", "/v1/gifts?for="+to.ID, from.Token, nil), 200).Map(t)
	gifts := picker["gifts"].([]any)
	cats := map[any]bool{}
	for _, g := range gifts {
		g := g.(map[string]any)
		cats[g["category"]] = true
		if c := g["coins"].(float64); c < 5 || c > 1000 {
			t.Fatalf("gift price out of range: %v", g)
		}
	}
	if len(gifts) < 16 || len(cats) < 4 || picker["balance"] != float64(1000) || picker["receiverAccepts"] != true {
		t.Fatalf("picker: %d gifts, %d categories, %v", len(gifts), len(cats), picker["receiverAccepts"])
	}

	// A spend without an Idempotency-Key is refused before anything moves (issue 089).
	if r := gift(t, from, to, "chai", nil, "X-None", "1"); r.Status != 422 || r.ErrCode() != "validation" {
		t.Fatalf("gift without a key: %d %s", r.Status, r.Body)
	}
	// Happy path, and a retry with the same Idempotency-Key charges once.
	for i := 0; i < 2; i++ {
		got := coretest.Must(t, gift(t, from, to, "chai", map[string]any{"note": "Thanks for the chat"}, "Idempotency-Key", "g1"), 200).Map(t)
		if got["balance"] != float64(995) {
			t.Fatalf("balance after chai: %v", got)
		}
	}
	a.Wait()
	if n := intOf(t, `select count(*) from user_gifts where to_id=$1 and from_id=$2 and gift_id='chai' and note='Thanks for the chat'`, to.ID, from.ID); n != 1 {
		t.Fatalf("gift rows = %d", n)
	}
	if n := intOf(t, `select count(*) from activity where user_id=$1 and kind='gift'`, to.ID); n != 1 {
		t.Fatalf("receiver activity = %d", n)
	}
	// A gift with a note opens the gift, where only the receiver can read the note again and report it (issue 064).
	var sentID string
	if err := a.DB.QueryRow(bg, `select target_id from activity where user_id=$1 and kind='gift' and target_type='gift'`, to.ID).Scan(&sentID); err != nil {
		t.Fatalf("gift notice target: %v", err)
	}
	one := coretest.Must(t, coretest.Do(t, "GET", "/v1/gifts/received/"+sentID, to.Token, nil), 200).Map(t)
	if one["note"] != "Thanks for the chat" || one["giftId"] != "chai" || one["from"].(map[string]any)["id"] != from.ID {
		t.Fatalf("received gift = %v", one)
	}
	if r := coretest.Do(t, "GET", "/v1/gifts/received/"+sentID, from.Token, nil); r.Status != 404 {
		t.Fatalf("the sender must not read it back: %d", r.Status)
	}

	cases := []struct {
		name   string
		setup  func()
		giftID string
		extra  map[string]any
		status int
		code   string
	}{
		{"note too long", nil, "chai", map[string]any{"note": "This note is far too long to fit inside the eighty characters that a gift note may have."}, 422, "validation"},
		{"note with a phone number", nil, "chai", map[string]any{"note": "call me 98765 43210"}, 422, "content_rejected"},
		{"unknown gift", nil, "mystery_box", nil, 422, "validation"},
		{"club gift between people who are not both members", nil, "chai", map[string]any{"context": map[string]any{"type": "club", "id": "00000000-0000-4000-8000-000000000000"}}, 422, "validation"},
		{"over 500 coins needs confirming", nil, "shooting_star", nil, 409, "confirm_required"},
		{"insufficient coins", nil, "palace", map[string]any{"confirmLarge": true}, 402, "insufficient_coins"},
		{"monthly limit", func() {
			coretest.Must(t, coretest.Do(t, "PUT", "/v1/coins/limit", from.Token, `{"monthlyLimit":30}`), 200)
		}, "heart", nil, 429, "limit_reached"},
		{"gifts off", func() {
			coretest.Must(t, coretest.Do(t, "PUT", "/v1/coins/limit", from.Token, `{"monthlyLimit":null}`), 200)
			exec(t, `update user_settings set privacy='{"acceptGifts":false}' where user_id=$1`, to.ID)
		}, "chai", nil, 409, "gifts_off"},
		{"blocked", func() {
			exec(t, `update user_settings set privacy='{}' where user_id=$1`, to.ID)
			exec(t, `insert into blocks(user_id, blocked_id) values($1,$2)`, to.ID, from.ID)
		}, "chai", nil, 403, "blocked"},
	}
	for _, c := range cases {
		if c.setup != nil {
			c.setup()
		}
		if r := gift(t, from, to, c.giftID, c.extra); r.Status != c.status || r.ErrCode() != c.code {
			t.Errorf("%s: got %d %s, want %d %s", c.name, r.Status, r.Body, c.status, c.code)
		}
	}
	if b := balanceOf(t, from); b != 995 {
		t.Fatalf("failed sends must not move coins: %d", b)
	}
	if got := coretest.Must(t, coretest.Do(t, "GET", "/v1/gifts?for="+to.ID, from.Token, nil), 200).Map(t); got["receiverAccepts"] != false {
		t.Fatalf("blocked receiver must not accept: %v", got["receiverAccepts"])
	}
	exec(t, `delete from blocks where user_id=$1`, to.ID)
	got := coretest.Must(t, gift(t, from, to, "shooting_star", map[string]any{"confirmLarge": true}), 200).Map(t)
	if got["balance"] != float64(245) {
		t.Fatalf("confirmed large gift: %v", got)
	}
	// The receiver can hide a gift type.
	coretest.Must(t, coretest.Do(t, "DELETE", "/v1/me/gifts/chai", to.Token, nil), 204)
	if n := intOf(t, `select count(*) from user_gifts where to_id=$1 and hidden`, to.ID); n != 1 {
		t.Fatalf("hidden gifts = %d", n)
	}
}

func TestGiftScamGuardPausesAndAlertsModerators(t *testing.T) {
	a := coretest.App()
	from := coretest.NewUser(t, "Ishaan", "coins=5000")
	to := coretest.NewUser(t, "Tara")
	for i := 0; i < 2; i++ {
		coretest.Must(t, gift(t, from, to, "palace", map[string]any{"confirmLarge": true}), 200)
	}
	for i := 0; i < 2; i++ {
		if r := gift(t, from, to, "chai", nil); r.Status != 409 || r.ErrCode() != "gifts_paused" {
			t.Fatalf("want gifts_paused, got %d %s", r.Status, r.Body)
		}
	}
	a.Wait()
	if n := intOf(t, `select count(*) from reports where reporter_id is null and reason='scam' and priority=2 and status='open' and target_user_id=$1`, to.ID); n != 1 {
		t.Fatalf("system reports = %d, want 1", n)
	}
	if b := balanceOf(t, from); b != 3000 {
		t.Fatalf("balance = %d", b)
	}
	// Gifts to someone else still work.
	coretest.Must(t, gift(t, from, coretest.NewUser(t, "Neel"), "chai", nil), 200)
}

func TestRefundPausesSpending(t *testing.T) {
	u := coretest.NewUser(t, "Sana")
	friend := coretest.NewUser(t, "Omar")
	mod := moderator(t)
	coretest.Must(t, buy(t, u, "coins_100", "refund-r1"), 200)
	coretest.Must(t, gift(t, u, friend, "heart", nil), 200) // 50 coins spent
	var purchaseID string
	if err := coretest.App().DB.QueryRow(bg, `select id from purchases where user_id=$1`, u.ID).Scan(&purchaseID); err != nil {
		t.Fatal(err)
	}
	body := map[string]any{"purchaseId": purchaseID}
	if r := coretest.Do(t, "POST", "/v1/admin/refunds", u.Token, body); r.Status != 403 {
		t.Fatalf("non-moderator: %d %s", r.Status, r.Body)
	}
	for i := 0; i < 2; i++ { // a repeat does not remove the coins twice
		got := coretest.Must(t, coretest.Do(t, "POST", "/v1/admin/refunds", mod.Token, body), 200).Map(t)
		if got["balance"] != float64(-50) || got["paused"] != true {
			t.Fatalf("refund = %v", got)
		}
	}
	if v := coretest.Must(t, coretest.Do(t, "GET", "/v1/coins", u.Token, nil), 200).Map(t); v["balance"] != float64(-50) || v["paused"] != true {
		t.Fatalf("coins after refund = %v", v)
	}
	if r := gift(t, u, friend, "chai", nil); r.Status != 402 || r.ErrCode() != "spending_paused" {
		t.Fatalf("want spending_paused, got %d %s", r.Status, r.Body)
	}
	// Back above zero, spending works again.
	coretest.Must(t, buy(t, u, "coins_100", "refund-r2"), 200)
	coretest.Must(t, gift(t, u, friend, "chai", nil), 200)
	if b := balanceOf(t, u); b != 45 {
		t.Fatalf("balance = %d, want 45", b)
	}
}

// A refund notice from the store takes the coins back once, like a manual refund (S2).
func TestStoreRefundNoticeReversesPurchaseOnce(t *testing.T) {
	u := coretest.NewUser(t, "StoreRefunded")
	coretest.Must(t, buy(t, u, "coins_100", "notice-r1"), 200)
	notice := map[string]any{"receipt": "notice-r1"}
	for range 2 { // the store may send the same notice again
		coretest.Must(t, coretest.Do(t, "POST", "/v1/store/notifications/dev", "", notice), 204)
	}
	if b := balanceOf(t, u); b != 0 {
		t.Fatalf("balance after the store refund = %d, want 0", b)
	}
	var refunds int
	if err := coretest.App().DB.QueryRow(bg, `select count(*) from coin_ledger where user_id=$1 and reason='refund'`, u.ID).Scan(&refunds); err != nil || refunds != 1 {
		t.Fatalf("refund ledger entries = %d (%v)", refunds, err)
	}
	// A notice about a purchase we do not know is acknowledged, and changes nothing.
	coretest.Must(t, coretest.Do(t, "POST", "/v1/store/notifications/dev", "", map[string]any{"receipt": "never-bought"}), 204)
	// Real stores are refused until a verifier that can check their notices is installed.
	if r := coretest.Do(t, "POST", "/v1/store/notifications/ios", "", map[string]any{"signedPayload": "x"}); r.Status != 503 || r.ErrCode() != "store_not_configured" {
		t.Fatalf("ios notice without a verifier: %d %s", r.Status, r.Body)
	}
}
