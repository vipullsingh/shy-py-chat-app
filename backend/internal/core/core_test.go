package core_test

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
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
		a.Route("GET /v1/topics/{id}", func(w http.ResponseWriter, r *http.Request) error {
			if r.PathValue("id") != "ok" {
				return httpx.ErrNotFound
			}
			return httpx.NoContent(w)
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

// The word lists match whole words in English, Hindi and Hindi typed in Latin
// letters, see through simple letter swaps, and leave look-alike words alone.
func TestWordListsMatchWholeWords(t *testing.T) {
	rule := core.TextRule{Min: 1, Max: 280}
	for _, bad := range []string{"send nudes tonight", "looking for p0rn", "you are a chutiya", "tu ch00tiya hai", "वह चूतिया है", "sex chat karogi?", "KYS loser", "sluuuut"} {
		if core.CheckText(bad, rule) == nil {
			t.Errorf("should reject %q", bad)
		}
	}
	for _, good := range []string{"Grapes or mangoes? Pick one", "The drapes in Scunthorpe are lovely", "I love skyscrapers", "Chutney recipes from my nani", "Randomly thinking about old songs", "Kaminey was a great film"} {
		if err := core.CheckText(good, rule); err != nil {
			t.Errorf("should accept %q: %v", good, err)
		}
	}
	for _, held := range []string{"anyone up for a hookup", "paise bhejo yaar", "मुझे पैसे चाहिए", "selling weed here"} {
		if core.CheckText(held, rule) != nil || !core.NeedsReview(held) {
			t.Errorf("should be held for review: %q", held)
		}
	}
	for _, fine := range []string{"I wore a tweed jacket", "Seaweed soup is underrated", "Minority report was a good movie"} {
		if core.NeedsReview(fine) {
			t.Errorf("should not be held: %q", fine)
		}
	}
}

// Signed-in routes are limited per user and public routes per IP address, so
// one account or one address cannot flood the API.
func TestRequestLimits(t *testing.T) {
	cfg := coretest.App().Cfg
	cfg.Limits.RateUserPerMin, cfg.Limits.RatePublicPerMin = 3, 2
	a := core.New(cfg, coretest.App().DB)
	ok := func(w http.ResponseWriter, _ *http.Request) error { return httpx.NoContent(w) }
	a.Route("GET /v1/private", ok)
	a.Public("GET /v1/public", ok)
	get := func(path, token, addr string) int {
		req := httptest.NewRequest("GET", path, nil)
		req.RemoteAddr = addr
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		rec := httptest.NewRecorder()
		a.Mux.ServeHTTP(rec, req)
		return rec.Code
	}
	one, two := coretest.NewUser(t, "Busy"), coretest.NewUser(t, "Calm")
	for i := 1; i <= 3; i++ {
		if code := get("/v1/private", one.Token, "198.51.100.1:1"); code != 204 {
			t.Fatalf("request %d = %d", i, code)
		}
	}
	if code := get("/v1/private", one.Token, "198.51.100.2:1"); code != 429 {
		t.Fatalf("over the user limit = %d, want 429 from any address", code)
	}
	if code := get("/v1/private", two.Token, "198.51.100.1:1"); code != 204 {
		t.Fatalf("another user on the same address = %d", code)
	}
	get("/v1/public", "", "198.51.100.3:1")
	get("/v1/public", "", "198.51.100.3:2")
	if code := get("/v1/public", "", "198.51.100.3:3"); code != 429 {
		t.Fatalf("over the address limit = %d, want 429", code)
	}
	if code := get("/v1/public", "", "198.51.100.4:1"); code != 204 {
		t.Fatalf("another address = %d", code)
	}
}

// Analytics (PRD §11): a successful request records its event, with context
// and no free text, only for someone who has given the analytics consent.
func TestAnalyticsNeedsConsentAndSuccess(t *testing.T) {
	a := coretest.App()
	ctx := context.Background()
	yes, no := coretest.NewUser(t, "Counted", "plan_tier='plus'"), coretest.NewUser(t, "Private")
	if _, err := a.DB.Exec(ctx, `insert into consents(user_id, key, granted) values($1,'analytics',true), ($2,'analytics',false)`, yes.ID, no.ID); err != nil {
		t.Fatal(err)
	}
	events := func(user string) (n int) {
		a.Wait()
		if err := a.DB.QueryRow(ctx, `select count(*) from analytics_events where user_id=$1`, user).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	// GET /v1/topics/{id} is registered by TestMain to answer 204 for "ok" and 404 otherwise.
	coretest.Must(t, coretest.Do(t, "GET", "/v1/topics/ok", yes.Token, nil, "X-App-Version", "1.4.0", "X-Platform", "android"), 204)
	coretest.Must(t, coretest.Do(t, "GET", "/v1/topics/missing", yes.Token, nil), 404)
	coretest.Must(t, coretest.Do(t, "GET", "/v1/topics/ok", no.Token, nil), 204)
	coretest.Must(t, coretest.Do(t, "GET", "/v1/whoami", yes.Token, nil), 200) // a route with no event
	if n := events(yes.ID); n != 1 {
		t.Fatalf("%d events for one successful tracked request", n)
	}
	if n := events(no.ID); n != 0 {
		t.Fatalf("%d events without consent", n)
	}
	var got string
	if err := a.DB.QueryRow(ctx, `select name || '/' || screen || '/' || app_version || '/' || platform || '/' || country || '/' || plan
		from analytics_events where user_id=$1`, yes.ID).Scan(&got); err != nil {
		t.Fatal(err)
	}
	if got != "topic_view/H4/1.4.0/android/IN/plus" {
		t.Fatalf("event = %s", got)
	}
	// A header that is not a short plain token is dropped, so no free text gets in.
	coretest.Must(t, coretest.Do(t, "GET", "/v1/topics/ok", yes.Token, nil, "X-App-Version", "hello there, this is my topic"), 204)
	a.Wait()
	if err := a.DB.QueryRow(ctx, `select app_version from analytics_events where user_id=$1 order by id desc limit 1`, yes.ID).Scan(&got); err != nil || got != "" {
		t.Fatalf("free text stored as app version: %q %v", got, err)
	}
}

// P8: quiet hours hold back ordinary pushes, but a ringing call (which is how a
// "Wake me up" call arrives) is sent with no preference key and always gets through.
func TestQuietHoursNeverSilenceARingingCall(t *testing.T) {
	a := coretest.App()
	ctx := context.Background()
	u := coretest.NewUser(t, "Sleeper")
	if _, err := a.DB.Exec(ctx, `update user_settings set notifications = '{"quietHours":{"enabled":true,"start":"00:00","end":"23:59"}}' where user_id=$1`, u.ID); err != nil {
		t.Fatal(err)
	}
	var got []string
	old := a.Push
	a.Push = func(_ context.Context, userID, _, _ string, data map[string]string) {
		if userID == u.ID {
			got = append(got, data["kind"])
		}
	}
	defer func() { a.Push = old }()
	a.PushIfAllowed(ctx, u.ID, "comments", "ShyPy", "x", map[string]string{"kind": "comment"})
	a.PushIfAllowed(ctx, u.ID, "talkRequests", "ShyPy", "x", map[string]string{"kind": "talk_request"})
	a.PushIfAllowed(ctx, u.ID, "", "ShyPy", "x", map[string]string{"kind": "call"})
	if len(got) != 1 || got[0] != "call" {
		t.Fatalf("pushes during quiet hours = %v, want only the call", got)
	}
}

// LiveKit's webhook is accepted only with LiveKit's signature over the exact
// body, and it records who has media in a room.
func TestLiveKitWebhookRecordsMediaPresence(t *testing.T) {
	a := coretest.App()
	send := func(body, secret string, tamper bool) int {
		sum := sha256.Sum256([]byte(body))
		tok, err := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{
			"iss": a.Cfg.LiveKitKey, "exp": time.Now().Add(time.Minute).Unix(), "sha256": base64.StdEncoding.EncodeToString(sum[:]),
		}).SignedString([]byte(secret))
		if err != nil {
			t.Fatal(err)
		}
		if tamper {
			body += " "
		}
		req := httptest.NewRequest("POST", "/v1/livekit/webhook", strings.NewReader(body))
		req.Header.Set("Authorization", tok)
		req.Header.Set("Content-Type", "application/webhook+json")
		rec := httptest.NewRecorder()
		a.Mux.ServeHTTP(rec, req)
		return rec.Code
	}
	joined := `{"event":"participant_joined","room":{"name":"call_hook"},"participant":{"identity":"user-1"},"id":"x","createdAt":"1"}`
	if code := send(joined, "the-wrong-secret-the-wrong-secret-12", false); code != 401 {
		t.Fatalf("wrong secret = %d", code)
	}
	if code := send(joined, a.Cfg.LiveKitSec, true); code != 401 {
		t.Fatalf("changed body = %d", code)
	}
	if a.MediaPresent("call_hook", "user-1") {
		t.Fatal("a refused webhook changed presence")
	}
	if code := send(joined, a.Cfg.LiveKitSec, false); code != 204 || !a.MediaPresent("call_hook", "user-1") {
		t.Fatalf("joined = %d, present %v", code, a.MediaPresent("call_hook", "user-1"))
	}
	left := `{"event":"participant_left","room":{"name":"call_hook"},"participant":{"identity":"user-1"}}`
	if code := send(left, a.Cfg.LiveKitSec, false); code != 204 || a.MediaPresent("call_hook", "user-1") {
		t.Fatalf("left = %d, present %v", code, a.MediaPresent("call_hook", "user-1"))
	}
}

// A room closes as inactive on what LiveKit says about microphones, so the
// answer is read from the shape LiveKit 1.14 really sends (ListParticipants).
// "Unknown" must stay an error: it is never read as "nobody is there".
func TestListMediaReadsLiveKit(t *testing.T) {
	track := func(kind string, muted bool) string {
		m := "false"
		if muted {
			m = "true"
		}
		return `{"sid":"TR_x","type":"` + kind + `","name":"","muted":` + m + `,"width":0,"height":0,"simulcast":false,"source":"MICROPHONE","mime_type":"audio/red"}`
	}
	person := func(identity, state, tracks string) string {
		return `{"sid":"PA_x","identity":"` + identity + `","state":"` + state + `","tracks":[` + tracks + `],"metadata":"","joined_at":"1798686720","name":"",` +
			`"permission":{"can_subscribe":true,"can_publish":true,"can_publish_data":true},"is_publisher":true,"kind":"STANDARD"}`
	}
	status, answer := http.StatusOK, ""
	var asked, auth string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		asked, auth = r.URL.Path, r.Header.Get("Authorization")
		w.WriteHeader(status)
		_, _ = w.Write([]byte(answer))
	}))
	defer srv.Close()
	base := coretest.App()
	cfg := base.Cfg
	cfg.LiveKitURL = "ws" + strings.TrimPrefix(srv.URL, "http")
	a := core.New(cfg, base.DB) // a fresh App has the real ListMedia (coretest replaces it)
	ctx := context.Background()

	answer = `{"participants":[` + strings.Join([]string{
		person("talking", "ACTIVE", track("AUDIO", false)),
		person("muted", "ACTIVE", track("AUDIO", true)),
		person("listener", "ACTIVE", ""),
		person("camera-only", "ACTIVE", track("VIDEO", false)),
		person("joining", "JOINED", ""),
		person("gone", "DISCONNECTED", track("AUDIO", false)),
	}, ",") + `]}`
	got, err := a.ListMedia(ctx, "room-1")
	if err != nil {
		t.Fatal(err)
	}
	if asked != "/twirp/livekit.RoomService/ListParticipants" || !strings.HasPrefix(auth, "Bearer ") {
		t.Fatalf("asked %q with %q", asked, auth)
	}
	want := map[string]bool{"talking": true, "muted": false, "listener": false, "camera-only": false, "joining": false}
	if len(got) != len(want) {
		t.Fatalf("people = %+v", got)
	}
	for _, p := range got {
		if mic, ok := want[p.UserID]; !ok || mic != p.MicOn {
			t.Fatalf("%s: listed %v, microphone on %v", p.UserID, ok, p.MicOn)
		}
	}

	// A room LiveKit does not have is a room with nobody in it.
	answer = `{"participants":[]}`
	if got, err := a.ListMedia(ctx, "room-1"); err != nil || len(got) != 0 {
		t.Fatalf("empty room = %+v, %v", got, err)
	}
	// Anything else is "unknown", not "nobody".
	for _, bad := range []struct {
		status int
		answer string
	}{{http.StatusInternalServerError, `{}`}, {http.StatusUnauthorized, `{}`}, {http.StatusNotFound, `{}`}, {http.StatusOK, `<html>proxy error</html>`}} {
		status, answer = bad.status, bad.answer
		if got, err := a.ListMedia(ctx, "room-1"); err == nil {
			t.Fatalf("status %d %q was read as %+v", bad.status, bad.answer, got)
		}
	}
	srv.Close()
	if _, err := a.ListMedia(ctx, "room-1"); err == nil {
		t.Fatal("an unreachable media server was read as an answer")
	}
}
