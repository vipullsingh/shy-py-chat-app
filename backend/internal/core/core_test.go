package core_test

import (
	"context"
	"net/http"
	"os"
	"testing"

	"github.com/jackc/pgx/v5"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/coretest"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

func TestMain(m *testing.M) {
	os.Exit(coretest.Main(m, func(_ context.Context, a *core.App) {
		a.Route("GET /v1/whoami", func(w http.ResponseWriter, r *http.Request) error {
			return httpx.OK(w, map[string]string{"id": httpx.UserID(r.Context())})
		})
	}))
}

func TestAuthAndBrief(t *testing.T) {
	a := coretest.App()
	u := coretest.NewUser(t, "Meera")
	if r := coretest.Do(t, "GET", "/v1/whoami", "", nil); r.Status != 401 || r.ErrCode() != "unauthorized" {
		t.Fatalf("want 401 unauthorized, got %d %s", r.Status, r.Body)
	}
	got := coretest.Must(t, coretest.Do(t, "GET", "/v1/whoami", u.Token, nil), 200).Map(t)
	if got["id"] != u.ID {
		t.Fatalf("whoami = %v", got)
	}
	b, ok, err := a.Brief(context.Background(), a.DB, u.ID)
	if err != nil || !ok || b.Nickname != "Meera" || b.Rating != nil || b.State != nil {
		t.Fatalf("brief = %+v ok=%v err=%v", b, ok, err)
	}
}

func TestCoinLedgerIsIdempotentAndNeverOverspends(t *testing.T) {
	a := coretest.App()
	ctx := context.Background()
	u := coretest.NewUser(t, "Kabir")
	move := func(m core.CoinMove) (int, bool, error) {
		var bal int
		var replay bool
		err := a.Tx(ctx, func(tx pgx.Tx) error {
			var e error
			bal, replay, e = a.MoveCoins(ctx, tx, m)
			return e
		})
		return bal, replay, err
	}
	if bal, _, err := move(core.CoinMove{UserID: u.ID, Amount: 100, Reason: "purchase", IdemKey: "p1"}); err != nil || bal != 100 {
		t.Fatalf("grant: %d %v", bal, err)
	}
	if bal, replay, err := move(core.CoinMove{UserID: u.ID, Amount: 100, Reason: "purchase", IdemKey: "p1"}); err != nil || bal != 100 || !replay {
		t.Fatalf("retry must not grant twice: %d %v %v", bal, replay, err)
	}
	if _, _, err := move(core.CoinMove{UserID: u.ID, Amount: -150, Reason: "gift_sent"}); err != core.ErrInsufficientCoins {
		t.Fatalf("overspend: %v", err)
	}
	if bal, _, err := move(core.CoinMove{UserID: u.ID, Amount: -30, Reason: "gift_sent"}); err != nil || bal != 70 {
		t.Fatalf("spend: %d %v", bal, err)
	}
}

func TestDailyLimit(t *testing.T) {
	a := coretest.App()
	ctx := context.Background()
	u := coretest.NewUser(t, "Arjun")
	for i := 0; i < 2; i++ {
		if err := a.Use(ctx, a.DB, u.ID, "k", 2, true, "limit"); err != nil {
			t.Fatal(err)
		}
	}
	if err := a.Use(ctx, a.DB, u.ID, "k", 2, true, "limit"); err == nil {
		t.Fatal("third use should hit the limit")
	}
	plus := coretest.NewUser(t, "Zoya", "plan_tier='plus'")
	for i := 0; i < 5; i++ {
		if err := a.Use(ctx, a.DB, plus.ID, "k", 2, true, "limit"); err != nil {
			t.Fatalf("plus is unlimited: %v", err)
		}
	}
}

func TestCheckText(t *testing.T) {
	rule := core.TextRule{Min: 5, Max: 280}
	for _, bad := range []string{"hey", "call me on 98765 43210 ok", "visit www.example.com now", "my insta id cool_guy99", "mail me a@b.com please"} {
		if core.CheckText(bad, rule) == nil {
			t.Errorf("should reject %q", bad)
		}
	}
	for _, good := range []string{"Anyone up for chai and old Hindi songs at 11?", "Please don't ignore me, I just want to talk", "Snap out of it and tell me a story"} {
		if err := core.CheckText(good, rule); err != nil {
			t.Errorf("should accept %q: %v", good, err)
		}
	}
}
