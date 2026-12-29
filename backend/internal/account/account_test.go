package account

import (
	"archive/zip"
	"bytes"
	"context"
	"fmt"
	"io"
	"maps"
	"mime/multipart"
	"os"
	"regexp"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/config"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/coretest"
)

func TestMain(m *testing.M) {
	dir, err := os.MkdirTemp("", "shypy-media-*")
	if err != nil {
		panic(err)
	}
	code := coretest.Main(m, func(ctx context.Context, a *core.App) {
		a.Cfg.DataDir = dir
		Register(ctx, a)
	})
	_ = os.RemoveAll(dir)
	os.Exit(code)
}

// ---------- helpers ----------

var phoneSeq atomic.Int64

func newPhone() string { return fmt.Sprintf("+9198%08d", phoneSeq.Add(1)) }

type session struct {
	ID, Access, Refresh, Step string
	IsNew                     bool
}

func do(t testing.TB, method, path, token string, body any) coretest.Resp {
	t.Helper()
	return coretest.Do(t, method, "/v1"+path, token, body)
}

func ok(t testing.TB, method, path, token string, body any) map[string]any {
	t.Helper()
	return coretest.Must(t, do(t, method, path, token, body), 200).Map(t)
}

func wantErr(t testing.TB, r coretest.Resp, status int, code string) map[string]any {
	t.Helper()
	if r.Status != status || r.ErrCode() != code {
		t.Fatalf("want %d %s, got %d %s", status, code, r.Status, r.Body)
	}
	e, _ := r.Map(t)["error"].(map[string]any)
	d, _ := e["details"].(map[string]any)
	return d
}

func startOTP(t testing.TB, phone string) string {
	t.Helper()
	m := ok(t, "POST", "/auth/otp/start", "", map[string]string{"channel": "phone", "phone": phone})
	if m["devCode"] != "123456" || m["resendAfter"] != float64(30) || m["expiresIn"] != float64(600) {
		t.Fatalf("otp start = %v", m)
	}
	return m["requestId"].(string)
}

func signIn(t testing.TB, phone string) session {
	t.Helper()
	// Let a repeat sign-in for the same number past the resend timer.
	exec(t, `update otp_requests set created_at = created_at - interval '1 minute' where target=$1`, phone)
	m := ok(t, "POST", "/auth/otp/verify", "", map[string]string{"requestId": startOTP(t, phone), "code": "123456"})
	s := session{Access: m["accessToken"].(string), Refresh: m["refreshToken"].(string), Step: m["onboardingStep"].(string), IsNew: m["isNew"].(bool)}
	claims, err := coretest.App().ParseAccess(s.Access)
	if err != nil {
		t.Fatal(err)
	}
	s.ID = claims.Subject
	return s
}

func step(t testing.TB, s session, name string, body any) string {
	t.Helper()
	return ok(t, "POST", "/onboarding/"+name, s.Access, body)["onboardingStep"].(string)
}

// onboard signs a new person in and walks them through O4–O8.
func onboard(t testing.TB, nickname string) (session, string) {
	t.Helper()
	phone := newPhone()
	s := signIn(t, phone)
	step(t, s, "age", map[string]string{"birthDate": "1999-03-21"})
	step(t, s, "rules", map[string]any{"rulesVersion": RulesVersion, "privacyConsent": true})
	step(t, s, "profile", map[string]any{"nickname": nickname, "gender": "woman", "avatar": map[string]string{"kind": "illustration", "key": "mango"}})
	step(t, s, "interests", map[string]any{"languages": []core.Lang{{Code: "hi", Level: "fluent"}}, "state": "Kerala", "interests": []string{"Cricket", "Chai", "Books"}})
	if got := step(t, s, "permissions", map[string]bool{"notifications": true, "microphone": true}); got != "done" {
		t.Fatalf("final step = %s", got)
	}
	return s, phone
}

func exec(t testing.TB, sql string, args ...any) {
	t.Helper()
	if _, err := coretest.App().DB.Exec(context.Background(), sql, args...); err != nil {
		t.Fatalf("%s: %v", sql, err)
	}
}

func scalar[T any](t testing.TB, sql string, args ...any) T {
	t.Helper()
	var v T
	if err := coretest.App().DB.QueryRow(context.Background(), sql, args...).Scan(&v); err != nil {
		t.Fatalf("%s: %v", sql, err)
	}
	return v
}

func items(t testing.TB, m map[string]any) []any {
	t.Helper()
	list, isList := m["items"].([]any)
	if !isList {
		t.Fatalf("items missing or null: %v", m)
	}
	return list
}

func userIDs(list []any) []string {
	var ids []string
	for _, it := range list {
		ids = append(ids, it.(map[string]any)["user"].(map[string]any)["id"].(string))
	}
	return ids
}

// ---------- meta ----------

func TestMetaIsComplete(t *testing.T) {
	m := ok(t, "GET", "/meta", "", nil)
	count := func(key string) int { return len(m[key].([]any)) }
	if count("languages") != 13 || count("states") != 36 || count("reportReasons") != 9 || count("starterPrompts") != 5 {
		t.Fatalf("languages=%d states=%d reasons=%d prompts=%d", count("languages"), count("states"), count("reportReasons"), count("starterPrompts"))
	}
	groups, interests := m["interestGroups"].([]any), map[string]bool{}
	for _, g := range groups {
		for _, i := range g.(map[string]any)["items"].([]any) {
			if interests[i.(string)] {
				t.Errorf("interest %q listed twice", i)
			}
			interests[i.(string)] = true
		}
	}
	if len(groups) < 6 || len(interests) < 60 {
		t.Fatalf("groups=%d interests=%d", len(groups), len(interests))
	}
	for _, key := range []string{"categories", "illustrations", "complimentTags", "clubCategories", "presetClubRules", "supportServices"} {
		if count(key) == 0 {
			t.Errorf("%s is empty", key)
		}
	}
	if m["grievanceOfficer"].(map[string]any)["email"] == "" || m["minVersion"].(map[string]any)["ios"] == "" {
		t.Fatalf("meta = %v", m)
	}
}

// Every name the app shows from /meta has a Hindi form (issue 044).
func TestMetaHindiIsComplete(t *testing.T) {
	m := ok(t, "GET", "/meta", "", nil)
	hi := m["hi"].(map[string]any)
	has := func(kind, name string) {
		t.Helper()
		if v, _ := hi[kind].(map[string]any)[name].(string); v == "" {
			t.Errorf("no Hindi %s name for %q", kind, name)
		}
	}
	for _, s := range m["states"].([]any) {
		has("states", s.(string))
	}
	for _, g := range m["interestGroups"].([]any) {
		has("interestGroups", g.(map[string]any)["name"].(string))
		for _, i := range g.(map[string]any)["items"].([]any) {
			has("interests", i.(string))
		}
	}
	for _, r := range m["presetClubRules"].([]any) {
		has("presetClubRules", r.(string))
	}
	for _, kind := range []string{"categories", "starterPrompts", "clubCategories", "complimentTags"} {
		for _, k := range m[kind].([]any) {
			has(kind, k.(map[string]any)["key"].(string))
		}
	}
}

// ---------- sign-in and onboarding ----------

func TestOTPSignInOnboardingBootstrap(t *testing.T) {
	phone := newPhone()
	s := signIn(t, phone)
	if !s.IsNew || s.Step != "age" {
		t.Fatalf("new account: %+v", s)
	}
	b := ok(t, "GET", "/bootstrap", s.Access, nil)
	if b["me"] != nil || b["onboardingStep"] != "age" || b["rulesVersion"] != RulesVersion {
		t.Fatalf("bootstrap before onboarding = %v", b)
	}
	// Member features stay closed until onboarding is done.
	wantErr(t, do(t, "GET", "/faves", s.Access, nil), 403, "onboarding_required")

	// Steps go in order.
	profile := map[string]any{"nickname": "Meera", "gender": "woman", "avatar": map[string]string{"kind": "illustration", "key": "kite"}}
	wantErr(t, do(t, "POST", "/onboarding/profile", s.Access, profile), 409, "wrong_step")
	if got := step(t, s, "age", map[string]string{"birthDate": "2000-01-15"}); got != "rules" {
		t.Fatalf("after age: %s", got)
	}
	wantErr(t, do(t, "POST", "/onboarding/age", s.Access, map[string]string{"birthDate": "1990-01-15"}), 409, "age_locked")
	wantErr(t, do(t, "POST", "/onboarding/rules", s.Access, map[string]any{"rulesVersion": "old", "privacyConsent": true}), 422, "validation")
	wantErr(t, do(t, "POST", "/onboarding/rules", s.Access, map[string]any{"rulesVersion": RulesVersion, "privacyConsent": false}), 422, "validation")
	if got := step(t, s, "rules", map[string]any{"rulesVersion": RulesVersion, "privacyConsent": true}); got != "profile" {
		t.Fatalf("after rules: %s", got)
	}
	wantErr(t, do(t, "POST", "/onboarding/profile", s.Access, map[string]any{"nickname": "Meera", "gender": "woman", "avatar": map[string]string{"kind": "illustration", "key": "nope"}}), 422, "validation")
	if got := step(t, s, "profile", profile); got != "interests" {
		t.Fatalf("after profile: %s", got)
	}

	// Progress is saved: signing in again resumes at the same step.
	if again := signIn(t, phone); again.IsNew || again.Step != "interests" || again.ID != s.ID {
		t.Fatalf("resume: %+v", again)
	}

	langs := []core.Lang{{Code: "hi", Level: "fluent"}, {Code: "en", Level: "learning"}}
	for name, body := range map[string]map[string]any{
		"no language":      {"languages": []core.Lang{}, "interests": []string{}},
		"unknown language": {"languages": []core.Lang{{Code: "xx", Level: "good"}}, "interests": []string{}},
		"two interests":    {"languages": langs, "interests": []string{"Cricket", "Chai"}},
		"unknown interest": {"languages": langs, "interests": []string{"Cricket", "Chai", "Nope"}},
		"unknown state":    {"languages": langs, "state": "Atlantis", "interests": []string{}},
		"six languages": {"languages": []core.Lang{{Code: "hi", Level: "fluent"}, {Code: "en", Level: "good"}, {Code: "ta", Level: "good"},
			{Code: "te", Level: "good"}, {Code: "bn", Level: "good"}, {Code: "mr", Level: "good"}}, "interests": []string{}},
		"too many interest": {"languages": langs, "interests": []string{"Cricket", "Football", "Badminton", "Kabaddi", "Chess", "Gym", "Yoga", "Running", "Cycling", "Basketball", "Tennis", "Books", "Poetry", "Shayari", "Writing", "Dance"}},
	} {
		if r := do(t, "POST", "/onboarding/interests", s.Access, body); r.Status != 422 {
			t.Errorf("%s: want 422, got %d %s", name, r.Status, r.Body)
		}
	}
	// Skipping interests is allowed.
	if got := step(t, s, "interests", map[string]any{"languages": langs, "state": nil, "interests": []string{}}); got != "permissions" {
		t.Fatalf("after interests: %s", got)
	}
	if got := step(t, s, "permissions", map[string]bool{"notifications": true, "microphone": false}); got != "done" {
		t.Fatalf("after permissions: %s", got)
	}

	b = ok(t, "GET", "/bootstrap", s.Access, nil)
	me, _ := b["me"].(map[string]any)
	if b["onboardingStep"] != "done" || me == nil || b["restriction"] != nil {
		t.Fatalf("bootstrap = %v", b)
	}
	if me["nickname"] != "Meera" || me["genderRaw"] != "woman" || me["gender"] != nil || me["state"] != nil || me["birthYear"] != float64(2000) {
		t.Fatalf("me = %v", me)
	}
	if !regexp.MustCompile(`^[1-9]\d{7}$`).MatchString(me["shortId"].(string)) {
		t.Fatalf("shortId = %v", me["shortId"])
	}
	if masked := me["phoneMasked"].(string); strings.Contains(masked, phone[5:10]) || !strings.HasSuffix(masked, phone[len(phone)-3:]) {
		t.Fatalf("phoneMasked = %q", masked)
	}
	if me["plan"].(map[string]any)["tier"] != "free" || len(me["languages"].([]any)) != 2 || len(me["interests"].([]any)) != 0 || len(me["profileChecklist"].([]any)) == 0 {
		t.Fatalf("me = %v", me)
	}
	cfg := b["config"].(map[string]any)
	if cfg["limits"].(map[string]any)["favesMax"] != float64(500) || len(cfg["plusPlans"].([]any)) == 0 || len(cfg["coinPacks"].([]any)) == 0 ||
		len(cfg["promote"].([]any)) == 0 || cfg["features"].(map[string]any)["clubs"] != true {
		t.Fatalf("config = %v", cfg)
	}
	if _, has := b["badges"].(map[string]any)["chats"]; !has {
		t.Fatalf("badges = %v", b["badges"])
	}

	// The acceptance is stored with its version, and as consents.
	if v := scalar[string](t, `select rules_version from users where id=$1 and rules_accepted_at is not null`, s.ID); v != RulesVersion {
		t.Fatalf("rules version = %s", v)
	}
	var consents []map[string]any
	coretest.Must(t, do(t, "GET", "/consents", s.Access, nil), 200).JSON(t, &consents)
	granted := map[string]bool{}
	for _, c := range consents {
		granted[c["key"].(string)] = c["granted"].(bool)
	}
	if !granted["privacy_notice"] || !granted["community_rules"] || granted["marketing"] {
		t.Fatalf("consents = %v", consents)
	}
	// Consent text follows the app language.
	if consents[0]["title"] != "Privacy notice" {
		t.Fatalf("English title = %v", consents[0]["title"])
	}
	exec(t, `update user_settings set app = app || '{"language":"hi"}' where user_id=$1`, s.ID)
	coretest.Must(t, do(t, "GET", "/consents", s.Access, nil), 200).JSON(t, &consents)
	if consents[0]["title"] != "गोपनीयता सूचना" || consents[3]["description"] == "" {
		t.Fatalf("Hindi consents = %v", consents)
	}
	exec(t, `update user_settings set app = app || '{"language":"en"}' where user_id=$1`, s.ID)
	// Withdrawing the privacy consent is one call, and sends the user back to the notice.
	ok(t, "PUT", "/consents/privacy_notice", s.Access, map[string]bool{"granted": false})
	if got := ok(t, "GET", "/bootstrap", s.Access, nil)["onboardingStep"]; got != "rules" {
		t.Fatalf("after withdrawing consent: %v", got)
	}
	if got := step(t, s, "rules", map[string]any{"rulesVersion": RulesVersion, "privacyConsent": true}); got != "done" {
		t.Fatalf("after consenting again: %s", got)
	}
}

func TestOTPRules(t *testing.T) {
	start := func(body map[string]string) coretest.Resp { return do(t, "POST", "/auth/otp/start", "", body) }
	wantErr(t, start(map[string]string{"channel": "phone", "phone": "+14155550123"}), 422, "unsupported_country")
	wantErr(t, start(map[string]string{"channel": "phone", "phone": "+91 12345"}), 422, "validation")
	wantErr(t, start(map[string]string{"channel": "email", "email": "not-an-email"}), 422, "validation")
	wantErr(t, start(map[string]string{"channel": "pigeon"}), 422, "validation")
	coretest.Must(t, start(map[string]string{"channel": "email", "email": fmt.Sprintf("User%d@Example.com", phoneSeq.Add(1))}), 200)
	coretest.Must(t, start(map[string]string{"channel": "phone", "phone": "98765 43210"}), 200) // bare number = +91

	// Resend unlocks after 30 seconds.
	phone := newPhone()
	req := startOTP(t, phone)
	if d := wantErr(t, start(map[string]string{"channel": "phone", "phone": phone}), 429, "resend_too_soon"); d["retryAt"] == nil {
		t.Fatalf("details = %v", d)
	}

	// Five wrong codes lock the number for 30 minutes.
	verify := func(code string) coretest.Resp {
		return do(t, "POST", "/auth/otp/verify", "", map[string]string{"requestId": req, "code": code})
	}
	for left := 4; left >= 1; left-- {
		if d := wantErr(t, verify("000000"), 422, "wrong_code"); d["attemptsLeft"] != float64(left) {
			t.Fatalf("attemptsLeft = %v, want %d", d["attemptsLeft"], left)
		}
	}
	d := wantErr(t, verify("000000"), 429, "too_many_attempts")
	retryAt, err := time.Parse(time.RFC3339, d["retryAt"].(string))
	if wait := time.Until(retryAt); err != nil || wait < 29*time.Minute || wait > 31*time.Minute {
		t.Fatalf("retryAt = %v (%v)", d["retryAt"], err)
	}
	wantErr(t, verify("123456"), 429, "too_many_attempts") // even the right code
	exec(t, `update otp_requests set created_at = created_at - interval '1 minute' where target=$1`, phone)
	wantErr(t, start(map[string]string{"channel": "phone", "phone": phone}), 429, "too_many_attempts")
	// When the lock ends the number works again.
	exec(t, `update otp_locks set locked_until = now() - interval '1 second' where target=$1`, phone)
	if s := signIn(t, phone); !s.IsNew {
		t.Fatalf("after lock: %+v", s)
	}

	// Codes last 10 minutes, and work once.
	phone = newPhone()
	req = startOTP(t, phone)
	exec(t, `update otp_requests set expires_at = now() - interval '1 second' where id=$1`, req)
	wantErr(t, verify("123456"), 410, "expired_code")
	exec(t, `update otp_requests set created_at = created_at - interval '1 minute' where target=$1`, phone)
	req = startOTP(t, phone)
	coretest.Must(t, verify("123456"), 200)
	wantErr(t, verify("123456"), 410, "expired_code")
}

func TestUnder18IsClosedForGood(t *testing.T) {
	phone := newPhone()
	s := signIn(t, phone)
	birth := time.Now().AddDate(-17, -11, 0).Format("2006-01-02")
	wantErr(t, do(t, "POST", "/onboarding/age", s.Access, map[string]string{"birthDate": birth}), 403, "underage")
	if st := scalar[string](t, `select status from users where id=$1`, s.ID); st != "underage" {
		t.Fatalf("status = %s", st)
	}
	// No way back to change the date, on this session or a new one.
	wantErr(t, do(t, "POST", "/onboarding/age", s.Access, map[string]string{"birthDate": "1990-01-01"}), 403, "underage")
	wantErr(t, do(t, "GET", "/bootstrap", s.Access, nil), 403, "underage")
	wantErr(t, do(t, "POST", "/auth/refresh", "", map[string]string{"refreshToken": s.Refresh}), 401, "unauthorized")
	exec(t, `update otp_requests set created_at = created_at - interval '1 minute' where target=$1`, phone)
	wantErr(t, do(t, "POST", "/auth/otp/verify", "", map[string]string{"requestId": startOTP(t, phone), "code": "123456"}), 403, "underage")

	// Exactly 18 today is an adult.
	adult := signIn(t, newPhone())
	today := time.Now().In(india)
	if got := step(t, adult, "age", map[string]string{"birthDate": today.AddDate(-18, 0, 0).Format("2006-01-02")}); got != "rules" {
		t.Fatalf("18 today: %s", got)
	}
}

func TestOAuthDevToken(t *testing.T) {
	sub := fmt.Sprintf("dev:google-user-%d", phoneSeq.Add(1))
	first := ok(t, "POST", "/auth/oauth", "", map[string]string{"provider": "google", "idToken": sub})
	second := ok(t, "POST", "/auth/oauth", "", map[string]string{"provider": "google", "idToken": sub})
	if first["isNew"] != true || second["isNew"] != false || first["onboardingStep"] != "age" {
		t.Fatalf("first=%v second=%v", first, second)
	}
	// The same subject at another provider is another account; a real-looking token is verified, not trusted.
	if apple := ok(t, "POST", "/auth/oauth", "", map[string]string{"provider": "apple", "idToken": sub}); apple["isNew"] != true {
		t.Fatalf("apple = %v", apple)
	}
	wantErr(t, do(t, "POST", "/auth/oauth", "", map[string]string{"provider": "google", "idToken": "eyJhbGciOiJub25lIn0.e30."}), 401, "invalid_token")
	wantErr(t, do(t, "POST", "/auth/oauth", "", map[string]string{"provider": "facebook", "idToken": sub}), 422, "validation")
}

func TestRefreshRotationAndLogout(t *testing.T) {
	s := signIn(t, newPhone())
	refresh := func(token string) coretest.Resp {
		return do(t, "POST", "/auth/refresh", "", map[string]string{"refreshToken": token})
	}
	next := coretest.Must(t, refresh(s.Refresh), 200).Map(t)
	if next["refreshToken"] == s.Refresh || next["accessToken"] == "" {
		t.Fatalf("refresh = %v", next)
	}
	// The old refresh token is dead after rotation; the new one works.
	wantErr(t, refresh(s.Refresh), 401, "unauthorized")
	latest := coretest.Must(t, refresh(next["refreshToken"].(string)), 200).Map(t)
	if stored := scalar[string](t, `select refresh_hash from sessions where user_id=$1`, s.ID); stored != core.Hash(latest["refreshToken"].(string)) {
		t.Fatal("refresh tokens must be stored hashed")
	}
	access := latest["accessToken"].(string)
	ok(t, "GET", "/bootstrap", access, nil)
	coretest.Must(t, do(t, "POST", "/auth/logout", access, nil), 204)
	wantErr(t, refresh(latest["refreshToken"].(string)), 401, "unauthorized")
	wantErr(t, do(t, "GET", "/bootstrap", access, nil), 401, "unauthorized") // at once, not when the token expires
}

// ---------- profile ----------

func TestNicknameRules(t *testing.T) {
	u := coretest.NewUser(t, "Kabir")
	for _, tc := range []struct {
		name, nick string
		status     int
		code       string
	}{
		{"too short", "K", 422, "validation"},
		{"spaces only", "   ", 422, "validation"},
		{"too long", strings.Repeat("a", 21), 422, "validation"},
		{"phone number", "9876543210", 422, "content_rejected"},
		{"link", "visit shypy.com", 422, "content_rejected"},
		{"banned word", "free nudes", 422, "content_rejected"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			wantErr(t, do(t, "PATCH", "/me", u.Token, map[string]string{"nickname": tc.nick}), tc.status, tc.code)
		})
	}
	// Twenty characters is fine, in any script, and nicknames need not be unique.
	other := coretest.NewUser(t, "Someone")
	for _, tok := range []string{u.Token, other.Token} {
		if me := ok(t, "PATCH", "/me", tok, map[string]string{"nickname": "  मीरा  की  आवाज़ "}); me["nickname"] != "मीरा की आवाज़" {
			t.Fatalf("nickname = %q", me["nickname"])
		}
	}
	// Once every 14 days.
	d := wantErr(t, do(t, "PATCH", "/me", u.Token, map[string]string{"nickname": "Kabir again"}), 429, "limit_reached")
	if d["resetsAt"] == nil {
		t.Fatalf("details = %v", d)
	}
	if me := ok(t, "GET", "/me", u.Token, nil); me["nicknameChangeAt"] == nil {
		t.Fatalf("nicknameChangeAt missing: %v", me)
	}
	ok(t, "PATCH", "/me", u.Token, map[string]string{"nickname": "मीरा की आवाज़"}) // unchanged is not a change
	exec(t, `update users set nickname_changed_at = now() - interval '15 days' where id=$1`, u.ID)
	ok(t, "PATCH", "/me", u.Token, map[string]string{"nickname": "Kabir again"})
}

func TestEditProfile(t *testing.T) {
	u := coretest.NewUser(t, "Asha")
	me := ok(t, "PATCH", "/me", u.Token, map[string]any{
		"bio": " Chai, old songs and long walks. ", "gender": "woman", "state": "Goa",
		"languages": []core.Lang{{Code: "kn", Level: "good"}}, "interests": []string{"Chai", "Poetry", "Trekking"},
		"wishlist": []string{"rose", "kite"}, "avatar": map[string]string{"kind": "illustration", "key": "lotus"},
	})
	if me["bio"] != "Chai, old songs and long walks." || me["stateRaw"] != "Goa" || me["state"] != nil || me["genderRaw"] != "woman" ||
		len(me["wishlist"].([]any)) != 2 || me["avatar"].(map[string]any)["key"] != "lotus" {
		t.Fatalf("me = %v", me)
	}
	for name, body := range map[string]map[string]any{
		"bio too long":   {"bio": strings.Repeat("x", 301)},
		"bio with phone": {"bio": "call me 98765 43210"},
		"bad gender":     {"gender": "robot"},
		"bad state":      {"state": "Atlantis"},
		"no languages":   {"languages": []core.Lang{}},
		"two interests":  {"interests": []string{"Chai", "Poetry"}},
		"wrong type":     {"bio": 5},
	} {
		if r := do(t, "PATCH", "/me", u.Token, body); r.Status != 422 {
			t.Errorf("%s: want 422, got %d %s", name, r.Status, r.Body)
		}
	}
	// Shape and colour are Plus benefits.
	wantErr(t, do(t, "PATCH", "/me", u.Token, map[string]string{"avatarShape": "heart"}), 402, "plus_required")
	wantErr(t, do(t, "PATCH", "/me", u.Token, map[string]string{"profileColor": "#ff8800"}), 402, "plus_required")
	plus := coretest.NewUser(t, "Zoya", "plan_tier='plus'")
	if me := ok(t, "PATCH", "/me", plus.Token, map[string]string{"avatarShape": "heart", "profileColor": "#ff8800"}); me["avatarShape"] != "heart" || me["profileColor"] != "#FF8800" || me["plus"] != true {
		t.Fatalf("plus me = %v", me)
	}
	// Clearing the state with null.
	if me := ok(t, "PATCH", "/me", u.Token, map[string]any{"state": nil}); me["stateRaw"] != nil {
		t.Fatalf("state not cleared: %v", me["stateRaw"])
	}
}

// P2 "private profile": with talk requests and messages both closed, the
// server itself returns only the header, whatever the app chooses to draw.
func TestPrivateProfileIsLockedOnTheServer(t *testing.T) {
	owner := coretest.NewUser(t, "Kavya", "bio='Night owl'", "call_count=7")
	viewer := coretest.NewUser(t, "Dev")
	exec(t, `insert into photos(user_id, url, status) values($1,'http://x/p.jpg','ok')`, owner.ID)
	exec(t, `insert into topics(author_id, body, language, category, audience, expires_at) values($1,'Anyone up?','en','chat','everyone', now() + interval '1 day')`, owner.ID)
	count := func(path string) int { return len(items(t, ok(t, "GET", "/users/"+owner.ID+path, viewer.Token, nil))) }

	p := ok(t, "GET", "/users/"+owner.ID, viewer.Token, nil)
	if p["privateProfile"] != false || p["bio"] != "Night owl" || len(p["photos"].([]any)) != 1 || count("/topics") != 1 {
		t.Fatalf("open profile = %v", p)
	}

	ok(t, "PATCH", "/settings/privacy", owner.Token, map[string]any{"whoCanTalk": "none", "whoCanMessage": "none"})
	p = ok(t, "GET", "/users/"+owner.ID, viewer.Token, nil)
	if p["privateProfile"] != true || p["nickname"] != "Kavya" {
		t.Fatalf("private profile header = %v", p)
	}
	for _, k := range []string{"photos", "interests", "languages", "compliments", "gifts", "sharedInterests", "sharedClubs"} {
		if list, _ := p[k].([]any); len(list) != 0 {
			t.Errorf("private profile leaks %s: %v", k, p[k])
		}
	}
	if p["bio"] != "" || p["callCount"] != nil || p["rating"] != nil {
		t.Errorf("private profile leaks bio or counts: %v", p)
	}
	if count("/topics") != 0 || count("/clubs") != 0 {
		t.Error("private profile lists topics or clubs")
	}
	// The owner still sees everything.
	if me := ok(t, "GET", "/me", owner.Token, nil); me["bio"] != "Night owl" || len(me["photos"].([]any)) != 1 {
		t.Fatalf("owner view = %v", me)
	}
}

func TestOtherProfileHonoursPrivacy(t *testing.T) {
	owner := coretest.NewUser(t, "Priya", "gender='woman'", "state='Kerala'", "call_count=12")
	viewer := coretest.NewUser(t, "Arjun")
	view := func() map[string]any { return ok(t, "GET", "/users/"+owner.ID, viewer.Token, nil) }

	// Defaults (P7): gender and state hidden; age and call count shown.
	p := view()
	if p["gender"] != nil || p["state"] != nil || p["age"] == nil || p["callCount"] != float64(12) || p["rating"] != nil {
		t.Fatalf("default view = %v", p)
	}
	for _, private := range []string{"shortId", "coins", "phoneMasked", "birthYear", "genderRaw", "stateRaw", "visitorsCount"} {
		if _, has := p[private]; has {
			t.Errorf("other profile leaks %s", private)
		}
	}
	if got := fmt.Sprint(p["sharedInterests"]); got != "[Cricket Movies Travel]" {
		t.Fatalf("sharedInterests = %s", got)
	}
	rel := p["relation"].(map[string]any)
	if rel["canTalk"] != true || rel["canMessage"] != true || rel["isFave"] != false || rel["conversationId"] != nil || p["acceptingRequests"] != true {
		t.Fatalf("relation = %v", rel)
	}

	// The owner flips every switch.
	ok(t, "PATCH", "/me", owner.Token, map[string]bool{"showGender": true, "showState": true})
	ok(t, "PATCH", "/settings/privacy", owner.Token, map[string]any{"showAge": false, "showCallCount": false, "whoCanTalk": "faves", "whoCanMessage": "called"})
	p = view()
	if p["gender"] != "woman" || p["state"] != "Kerala" || p["age"] != nil || p["callCount"] != nil {
		t.Fatalf("after changes = %v", p)
	}
	if rel = p["relation"].(map[string]any); rel["canTalk"] != false || rel["canMessage"] != false {
		t.Fatalf("relation = %v", rel)
	}
	// The owner still sees their own age and call count.
	if me := ok(t, "GET", "/me", owner.Token, nil); me["age"] == nil || me["callCount"] != float64(12) || me["gender"] != "woman" {
		t.Fatalf("me = %v", me)
	}
	// "Faves only" opens up once the owner faves the viewer.
	coretest.Must(t, do(t, "PUT", "/faves/"+viewer.ID, owner.Token, nil), 204)
	if rel = view()["relation"].(map[string]any); rel["canTalk"] != true || rel["favedMe"] != true {
		t.Fatalf("relation after fave = %v", rel)
	}

	// Photos in review are for the owner's eyes only.
	exec(t, `insert into photos(user_id, url, status) values($1, 'http://x/ok.jpg', 'ok'), ($1, 'http://x/review.jpg', 'in_review')`, owner.ID)
	exec(t, `update users set avatar_kind='photo', avatar_url='http://x/me.jpg', avatar_status='in_review', avatar_key='moon' where id=$1`, owner.ID)
	p = view()
	if av := p["avatar"].(map[string]any); len(p["photos"].([]any)) != 1 || av["kind"] != "illustration" || av["url"] != nil || av["key"] != "moon" {
		t.Fatalf("viewer sees photos=%v avatar=%v", p["photos"], av)
	}
	if me := ok(t, "GET", "/me", owner.Token, nil); len(me["photos"].([]any)) != 2 || me["avatar"].(map[string]any)["status"] != "in_review" {
		t.Fatalf("owner sees %v", me["photos"])
	}
	// The same holds wherever the person is shown as a row or a card.
	exec(t, `insert into faves(user_id, fave_id) values($1,$2)`, viewer.ID, owner.ID)
	row := items(t, ok(t, "GET", "/faves?tab=mine", viewer.Token, nil))[0].(map[string]any)["user"].(map[string]any)
	if av := row["avatar"].(map[string]any); av["kind"] != "illustration" || av["url"] != nil || av["key"] != "moon" {
		t.Fatalf("a list row shows the unapproved photo: %v", av)
	}
}

func TestBlockedOrUnavailableProfilesAre404(t *testing.T) {
	a := coretest.NewUser(t, "Blocker")
	b := coretest.NewUser(t, "Blocked")
	coretest.Must(t, do(t, "GET", "/users/"+b.ID, a.Token, nil), 200)
	exec(t, `insert into blocks(user_id, blocked_id) values($1,$2)`, a.ID, b.ID)
	for _, path := range []string{"", "/topics", "/clubs"} {
		wantErr(t, do(t, "GET", "/users/"+b.ID+path, a.Token, nil), 404, "not_found")
		wantErr(t, do(t, "GET", "/users/"+a.ID+path, b.Token, nil), 404, "not_found") // either way
	}
	wantErr(t, do(t, "PUT", "/faves/"+b.ID, a.Token, nil), 404, "not_found")
	if list := items(t, ok(t, "GET", "/blocks", a.Token, nil)); len(list) != 1 || userIDs(list)[0] != b.ID {
		t.Fatalf("blocks = %v", list)
	}

	c := coretest.NewUser(t, "Viewer")
	for _, status := range []string{"break", "banned", "deleted", "underage"} {
		gone := coretest.NewUser(t, "Gone", "status='"+status+"'")
		wantErr(t, do(t, "GET", "/users/"+gone.ID, c.Token, nil), 404, "not_found")
	}
	unfinished := coretest.NewUser(t, "Half", "onboarding_step='interests'")
	wantErr(t, do(t, "GET", "/users/"+unfinished.ID, c.Token, nil), 404, "not_found")
	wantErr(t, do(t, "GET", "/users/00000000-0000-4000-8000-000000000000", c.Token, nil), 404, "not_found")
	wantErr(t, do(t, "GET", "/users/not-a-uuid", c.Token, nil), 404, "not_found")
}

func TestUserTopicsAndClubs(t *testing.T) {
	author := coretest.NewUser(t, "Author")
	viewer := coretest.NewUser(t, "Reader", "state='Goa'")
	add := func(body, audience, status, expires string) {
		exec(t, `insert into topics(author_id, body, language, category, audience, status, expires_at)
			values($1,$2,'hi','chat',$3,$4, now() + $5::interval)`, author.ID, body, audience, status, expires)
	}
	add("open to all", "everyone", "active", "1 hour")
	add("faves only", "faves", "active", "1 hour")
	add("ran out", "everyone", "active", "-1 hour")
	add("closed by me", "everyone", "closed", "1 hour")
	add("removed", "everyone", "deleted", "1 hour")

	texts := func(m map[string]any) string {
		var out []string
		for _, it := range items(t, m) {
			out = append(out, it.(map[string]any)["text"].(string))
		}
		return strings.Join(out, "|")
	}
	mine := ok(t, "GET", "/me/topics", author.Token, nil)
	if got := texts(mine); len(items(t, mine)) != 4 || strings.Contains(got, "removed") {
		t.Fatalf("my topics = %s", got)
	}
	first := items(t, mine)[0].(map[string]any)
	if first["mine"] != true || first["author"].(map[string]any)["id"] != author.ID || first["expiresAt"] == nil {
		t.Fatalf("topic = %v", first)
	}
	theirs := "/users/" + author.ID + "/topics"
	if got := texts(ok(t, "GET", theirs, viewer.Token, nil)); got != "open to all" {
		t.Fatalf("their topics = %s", got)
	}
	exec(t, `insert into faves(user_id, fave_id) values($1,$2)`, author.ID, viewer.ID)
	if got := texts(ok(t, "GET", theirs, viewer.Token, nil)); !strings.Contains(got, "faves only") {
		t.Fatalf("faves topics = %s", got)
	}
	// "Limit my topics by state" hides public topics from excluded states.
	ok(t, "PATCH", "/settings/privacy", author.Token, map[string]any{"topicStates": map[string]any{"mode": "exclude", "states": []string{"Goa"}}})
	if got := texts(ok(t, "GET", theirs, viewer.Token, nil)); got != "faves only" {
		t.Fatalf("state-limited topics = %s", got)
	}

	// Clubs: shared ones appear on the profile; private ones show only to fellow members.
	club := func(name, access string, members ...string) {
		id := scalar[string](t, `insert into clubs(name, access, leader_id, member_count) values($1,$2,$3,$4) returning id::text`, name, access, author.ID, len(members)+1)
		exec(t, `insert into club_members(club_id, user_id, role) values($1,$2,'leader')`, id, author.ID)
		for _, m := range members {
			exec(t, `insert into club_members(club_id, user_id) values($1,$2)`, id, m)
		}
	}
	club("Chai Adda", "public", viewer.ID)
	club("Night Owls", "public")
	club("Inner Circle", "private")
	names := func(list []any) string {
		var out []string
		for _, c := range list {
			out = append(out, c.(map[string]any)["name"].(string))
		}
		return strings.Join(out, "|")
	}
	if got := names(items(t, ok(t, "GET", "/users/"+author.ID+"/clubs", viewer.Token, nil))); got != "Chai Adda|Night Owls" {
		t.Fatalf("their clubs = %s", got)
	}
	shared := ok(t, "GET", "/users/"+author.ID, viewer.Token, nil)["sharedClubs"].([]any)
	if names(shared) != "Chai Adda" || shared[0].(map[string]any)["myRole"] != "member" || shared[0].(map[string]any)["live"] != nil {
		t.Fatalf("sharedClubs = %v", shared)
	}
}

// ---------- faves and visitors ----------

func TestFaves(t *testing.T) {
	a := coretest.App()
	me := coretest.NewUser(t, "Me")
	x := coretest.NewUser(t, "Xavier")
	y := coretest.NewUser(t, "Yamini")
	activity := func(user string) int {
		a.Wait()
		return scalar[int](t, `select count(*)::int from activity where user_id=$1 and kind='fave'`, user)
	}

	coretest.Must(t, do(t, "PUT", "/faves/"+x.ID, me.Token, nil), 204)
	coretest.Must(t, do(t, "PUT", "/faves/"+x.ID, me.Token, nil), 204) // adding twice is harmless
	coretest.Must(t, do(t, "PUT", "/faves/"+y.ID, me.Token, nil), 204)
	wantErr(t, do(t, "PUT", "/faves/"+me.ID, me.Token, nil), 422, "validation")
	// Faving notifies, once.
	if n := activity(x.ID); n != 1 {
		t.Fatalf("fave notices for x = %d", n)
	}
	if actor := scalar[string](t, `select actor_ids[1]::text from activity where user_id=$1 and kind='fave'`, x.ID); actor != me.ID {
		t.Fatalf("actor = %s", actor)
	}

	// Available people come first.
	if got := userIDs(items(t, ok(t, "GET", "/faves?tab=mine", me.Token, nil))); len(got) != 2 || got[0] != y.ID {
		t.Fatalf("mine = %v (newest first)", got)
	}
	av := ok(t, "PUT", "/me/availability", x.Token, map[string]bool{"available": true})
	if av["available"] != true || av["expiresAt"] == nil {
		t.Fatalf("availability = %v", av)
	}
	list := items(t, ok(t, "GET", "/faves", me.Token, nil))
	if got := userIDs(list); got[0] != x.ID || list[0].(map[string]any)["user"].(map[string]any)["available"] != true || list[0].(map[string]any)["since"] == nil {
		t.Fatalf("available first: %v", list)
	}
	if off := ok(t, "PUT", "/me/availability", x.Token, map[string]bool{"available": false}); off["available"] != false || off["expiresAt"] != nil {
		t.Fatalf("availability off = %v", off)
	}

	// Faved me, and removing myself from someone's list.
	if got := userIDs(items(t, ok(t, "GET", "/faves?tab=fans", x.Token, nil))); len(got) != 1 || got[0] != me.ID {
		t.Fatalf("fans = %v", got)
	}
	if n := ok(t, "GET", "/me", me.Token, nil)["favesCount"]; n != float64(2) {
		t.Fatalf("favesCount = %v", n)
	}
	coretest.Must(t, do(t, "DELETE", "/fans/"+me.ID, x.Token, nil), 204)
	if got := userIDs(items(t, ok(t, "GET", "/faves", me.Token, nil))); len(got) != 1 || got[0] != y.ID {
		t.Fatalf("after x left = %v", got)
	}
	// Removing does not notify.
	coretest.Must(t, do(t, "DELETE", "/faves/"+y.ID, me.Token, nil), 204)
	if n := activity(y.ID); n != 1 {
		t.Fatalf("fave notices for y = %d (removal must not notify)", n)
	}
	wantErr(t, do(t, "GET", "/faves?tab=nope", me.Token, nil), 422, "validation")

	// The limit (500 by default) is enforced by the server.
	old := a.Limits().FavesMax
	a.EditLimits(func(l *config.Limits) { l.FavesMax = 1 })
	defer a.EditLimits(func(l *config.Limits) { l.FavesMax = old })
	coretest.Must(t, do(t, "PUT", "/faves/"+x.ID, me.Token, nil), 204)
	if d := wantErr(t, do(t, "PUT", "/faves/"+y.ID, me.Token, nil), 429, "limit_reached"); d["limit"] != float64(1) {
		t.Fatalf("details = %v", d)
	}
	coretest.Must(t, do(t, "PUT", "/faves/"+x.ID, me.Token, nil), 204) // already a Fave: still fine at the limit
}

func TestVisitors(t *testing.T) {
	free := coretest.NewUser(t, "FreeOwner")
	plus := coretest.NewUser(t, "PlusOwner", "plan_tier='plus'")
	v1 := coretest.NewUser(t, "Visitor One")
	v2 := coretest.NewUser(t, "Visitor Two")
	blocked := coretest.NewUser(t, "Blocked Visitor")
	restricted := coretest.NewUser(t, "Restricted Visitor")
	ghost := coretest.NewUser(t, "Ghost", "plan_tier='plus'")
	lapsed := coretest.NewUser(t, "Lapsed")

	ok(t, "PATCH", "/settings/privacy", ghost.Token, map[string]bool{"privateBrowsing": true})
	wantErr(t, do(t, "PATCH", "/settings/privacy", lapsed.Token, map[string]bool{"privateBrowsing": true}), 402, "plus_required")
	exec(t, `update user_settings set privacy = '{"privateBrowsing": true}' where user_id=$1`, lapsed.ID) // left over from an expired plan

	for _, owner := range []coretest.User{free, plus} {
		for _, v := range []coretest.User{v1, v1, v2, blocked, restricted, ghost} {
			coretest.Must(t, do(t, "GET", "/users/"+owner.ID, v.Token, nil), 200)
		}
		coretest.Must(t, do(t, "GET", "/users/"+owner.ID, owner.Token, nil), 200) // my own profile is not a visit
		exec(t, `insert into blocks(user_id, blocked_id) values($1,$2)`, owner.ID, blocked.ID)
	}
	coretest.Must(t, do(t, "GET", "/users/"+plus.ID, lapsed.Token, nil), 200) // private browsing is a Plus feature
	exec(t, `insert into restrictions(user_id, level, rule) values($1, 'suspension', 'harassment')`, restricted.ID)

	// Free: the number only.
	f := ok(t, "GET", "/visitors", free.Token, nil)
	if f["total"] != float64(2) || f["locked"] != true || len(items(t, f)) != 0 {
		t.Fatalf("free visitors = %v", f)
	}
	// Plus: the list, without blocked, restricted or private-browsing visitors.
	p := ok(t, "GET", "/visitors", plus.Token, nil)
	list := items(t, p)
	if p["total"] != float64(3) || p["locked"] != false || len(list) != 3 || p["nextCursor"] != nil {
		t.Fatalf("plus visitors = %v", p)
	}
	seen := strings.Join(userIDs(list), ",")
	for _, hidden := range []coretest.User{blocked, restricted, ghost} {
		if strings.Contains(seen, hidden.ID) {
			t.Errorf("%s must not appear", hidden.Nickname)
		}
	}
	if first := list[0].(map[string]any); first["user"].(map[string]any)["id"] != lapsed.ID || first["count"] != float64(1) || first["lastVisitAt"] == nil {
		t.Fatalf("newest first: %v", first)
	}
	if me := ok(t, "GET", "/me", plus.Token, nil); me["visitorsCount"] != float64(3) || me["newVisitors"] != true {
		t.Fatalf("me counts = %v %v", me["visitorsCount"], me["newVisitors"])
	}
	// A second visit after a while counts again; paging works.
	exec(t, `update visits set last_at = now() - interval '2 hours' where user_id=$1 and visitor_id=$2`, plus.ID, v1.ID)
	coretest.Must(t, do(t, "GET", "/users/"+plus.ID, v1.Token, nil), 200)
	page := ok(t, "GET", "/visitors?limit=1", plus.Token, nil)
	if first := items(t, page)[0].(map[string]any); first["user"].(map[string]any)["id"] != v1.ID || first["count"] != float64(2) || page["nextCursor"] == nil {
		t.Fatalf("page = %v", page)
	}
	// Only the last 30 days.
	exec(t, `update visits set last_at = now() - interval '31 days' where user_id=$1`, plus.ID)
	if p := ok(t, "GET", "/visitors", plus.Token, nil); p["total"] != float64(0) {
		t.Fatalf("old visits = %v", p)
	}
}

// ---------- settings ----------

func TestSettingsDefaultsAndMerge(t *testing.T) {
	u := coretest.NewUser(t, "Settings")
	p := ok(t, "GET", "/settings/privacy", u.Token, nil)
	if p["whoCanTalk"] != "everyone" || p["whoCanMessage"] != "everyone" || p["whoCanRing"] != "none" || p["showGender"] != false ||
		p["showAge"] != true || p["privateBrowsing"] != false || p["topicStates"].(map[string]any)["mode"] != "all" {
		t.Fatalf("privacy defaults = %v", p)
	}
	n := ok(t, "GET", "/settings/notifications", u.Token, nil)
	for _, key := range []string{"talkRequests", "messages", "messageRequests", "comments", "favesTopic", "favesAvailable", "clubRooms", "clubMentions", "gifts"} {
		if n[key] != true {
			t.Errorf("%s should default on", key)
		}
	}
	if n["offers"] != false || n["quietHours"].(map[string]any)["enabled"] != false {
		t.Fatalf("notification defaults = %v", n)
	}
	// A partial update keeps everything else.
	n = ok(t, "PATCH", "/settings/notifications", u.Token, map[string]any{"comments": false, "offers": true, "quietHours": map[string]any{"enabled": true, "start": "22:30"}})
	qh := n["quietHours"].(map[string]any)
	if n["comments"] != false || n["messages"] != true || qh["start"] != "22:30" || qh["end"] != "07:00" || qh["tz"] != "Asia/Kolkata" {
		t.Fatalf("merged notifications = %v", n)
	}
	// Opting in to offers is the marketing consent, and withdrawing the consent switches offers off.
	ok(t, "PUT", "/consents/marketing", u.Token, map[string]bool{"granted": false})
	if n = ok(t, "GET", "/settings/notifications", u.Token, nil); n["offers"] != false || n["comments"] != false {
		t.Fatalf("after withdrawing marketing = %v", n)
	}
	wantErr(t, do(t, "PUT", "/consents/unknown", u.Token, map[string]bool{"granted": true}), 404, "not_found")

	for name, body := range map[string]map[string]any{
		"bad time":  {"quietHours": map[string]any{"start": "25:00"}},
		"bad zone":  {"quietHours": map[string]any{"tz": "Mars/Olympus"}},
		"bad types": {"comments": "yes"},
	} {
		if r := do(t, "PATCH", "/settings/notifications", u.Token, body); r.Status != 422 {
			t.Errorf("%s: want 422, got %d %s", name, r.Status, r.Body)
		}
	}
	for name, body := range map[string]map[string]any{
		"bad talk":   {"whoCanTalk": "strangers"},
		"bad ring":   {"whoCanRing": "everyone"},
		"bad state":  {"topicStates": map[string]any{"mode": "include", "states": []string{"Atlantis"}}},
		"no states":  {"topicStates": map[string]any{"mode": "include", "states": []string{}}},
		"wrong type": {"showAge": "no"},
	} {
		if r := do(t, "PATCH", "/settings/privacy", u.Token, body); r.Status != 422 {
			t.Errorf("%s: want 422, got %d %s", name, r.Status, r.Body)
		}
	}
	if p = ok(t, "GET", "/settings/privacy", u.Token, nil); p["whoCanTalk"] != "everyone" || p["showAge"] != true {
		t.Fatalf("a rejected update must change nothing: %v", p)
	}

	a := ok(t, "GET", "/settings/app", u.Token, nil)
	if a["language"] != "en" || a["theme"] != "system" || a["noiseSuppression"] != true || a["useLessData"] != false {
		t.Fatalf("app defaults = %v", a)
	}
	if a = ok(t, "PATCH", "/settings/app", u.Token, map[string]any{"language": "hi", "theme": "dark"}); a["language"] != "hi" || a["noiseSuppression"] != true {
		t.Fatalf("app = %v", a)
	}
	wantErr(t, do(t, "PATCH", "/settings/app", u.Token, map[string]any{"language": "fr"}), 422, "validation")
}

// ---------- uploads ----------

func multipartBody(t testing.TB, purpose, filename string, data []byte) (string, string) {
	t.Helper()
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	_ = mw.WriteField("purpose", purpose)
	fw, err := mw.CreateFormFile("file", filename)
	if err != nil {
		t.Fatal(err)
	}
	_, _ = fw.Write(data)
	_ = mw.Close()
	return buf.String(), mw.FormDataContentType()
}

func TestUploadsAndPhotos(t *testing.T) {
	u := coretest.NewUser(t, "Uploader")
	png := append([]byte("\x89PNG\r\n\x1a\n"), bytes.Repeat([]byte{0}, 64)...)
	post := func(token, purpose, name string, data []byte) coretest.Resp {
		body, contentType := multipartBody(t, purpose, name, data)
		return coretest.Do(t, "POST", "/v1/uploads", token, body, "Content-Type", contentType)
	}
	up := coretest.Must(t, post(u.Token, "avatar", "me.png", png), 200).Map(t)
	if up["status"] != "ok" || up["uploadId"] == "" || !strings.Contains(up["url"].(string), "/v1/media/") {
		t.Fatalf("upload = %v", up)
	}
	// The file is served back byte for byte.
	path := up["url"].(string)[strings.Index(up["url"].(string), "/v1/media/"):]
	if got := coretest.Must(t, coretest.Do(t, "GET", path, "", nil), 200); !bytes.Equal(got.Body, png) {
		t.Fatal("media bytes differ")
	}
	wantErr(t, coretest.Do(t, "GET", "/v1/media/..%2Fsecret.txt", "", nil), 404, "not_found")
	wantErr(t, coretest.Do(t, "GET", "/v1/media/"+strings.Repeat("0", 32)+".png", "", nil), 404, "not_found")

	// The bytes decide the type, not the file name.
	wantErr(t, post(u.Token, "photo", "fake.png", []byte("#!/bin/sh\necho hi")), 422, "validation")
	wantErr(t, post(u.Token, "nonsense", "me.png", png), 422, "validation")
	wantErr(t, post("", "photo", "me.png", png), 401, "unauthorized")

	// Use it as the avatar; someone else's upload is refused.
	if me := ok(t, "PATCH", "/me", u.Token, map[string]any{"avatar": map[string]string{"kind": "photo", "uploadId": up["uploadId"].(string)}}); me["avatar"].(map[string]any)["url"] != up["url"] {
		t.Fatalf("avatar = %v", me["avatar"])
	}
	thief := coretest.NewUser(t, "Thief")
	wantErr(t, do(t, "POST", "/me/photos", thief.Token, map[string]any{"uploadId": up["uploadId"]}), 422, "validation")

	// Up to five extra photos.
	var last map[string]any
	for range 5 {
		id := coretest.Must(t, post(u.Token, "photo", "p.png", png), 200).Map(t)["uploadId"]
		last = ok(t, "POST", "/me/photos", u.Token, map[string]any{"uploadId": id})
	}
	photos := last["photos"].([]any)
	if len(photos) != 5 {
		t.Fatalf("photos = %d", len(photos))
	}
	sixth := coretest.Must(t, post(u.Token, "photo", "p.png", png), 200).Map(t)["uploadId"]
	wantErr(t, do(t, "POST", "/me/photos", u.Token, map[string]any{"uploadId": sixth}), 429, "limit_reached")
	me := ok(t, "DELETE", "/me/photos/"+photos[0].(map[string]any)["id"].(string), u.Token, nil)
	if len(me["photos"].([]any)) != 4 {
		t.Fatalf("after delete = %d", len(me["photos"].([]any)))
	}
	wantErr(t, do(t, "DELETE", "/me/photos/"+photos[0].(map[string]any)["id"].(string), u.Token, nil), 404, "not_found")
}

// ---------- account ----------

func TestDevicesAndAccount(t *testing.T) {
	phone := newPhone()
	first := signIn(t, phone)
	second := signIn(t, phone)
	dev := ok(t, "POST", "/devices", first.Access, map[string]string{"platform": "android", "pushToken": "tok-" + phone, "model": "Pixel 9", "appVersion": "1.0.0"})
	again := ok(t, "POST", "/devices", first.Access, map[string]string{"platform": "android", "pushToken": "tok-" + phone, "model": "Pixel 9", "appVersion": "1.0.1"})
	if dev["deviceId"] == "" || dev["deviceId"] != again["deviceId"] {
		t.Fatalf("device ids %v / %v", dev, again)
	}
	wantErr(t, do(t, "POST", "/devices", first.Access, map[string]string{"platform": "toaster"}), 422, "validation")

	acc := ok(t, "GET", "/account", first.Access, nil)
	methods, devices := acc["methods"].([]any), acc["devices"].([]any)
	if m := methods[0].(map[string]any); len(methods) != 1 || m["kind"] != "phone" || m["verified"] != true || strings.Contains(m["label"].(string), phone[4:9]) {
		t.Fatalf("methods = %v", methods)
	}
	if len(devices) != 2 || acc["deletion"] != nil {
		t.Fatalf("account = %v", acc)
	}
	cur, other := devices[0].(map[string]any), devices[1].(map[string]any)
	if cur["current"] != true || cur["model"] != "Pixel 9" || cur["platform"] != "android" || other["current"] != false {
		t.Fatalf("devices = %v", devices)
	}
	// Logging the other device out kills its session at once.
	coretest.Must(t, do(t, "DELETE", "/account/devices/"+other["id"].(string), first.Access, nil), 204)
	wantErr(t, do(t, "GET", "/me", second.Access, nil), 401, "unauthorized")
	wantErr(t, do(t, "POST", "/auth/refresh", "", map[string]string{"refreshToken": second.Refresh}), 401, "unauthorized")
	wantErr(t, do(t, "DELETE", "/account/devices/"+other["id"].(string), first.Access, nil), 404, "not_found")
	// Nobody can log out someone else's device.
	stranger := signIn(t, newPhone())
	wantErr(t, do(t, "DELETE", "/account/devices/"+cur["id"].(string), stranger.Access, nil), 404, "not_found")
	ok(t, "GET", "/me", first.Access, nil)

	// Export and tickets.
	exportArchive(t, first)
	g := ok(t, "POST", "/grievances", first.Access, map[string]string{"subject": "My report was ignored", "text": "Please look at it again."})
	c := ok(t, "POST", "/support/contact", first.Access, map[string]string{"subject": "Help", "text": "I can't hear calls.", "email": "Me@Example.com"})
	if !strings.HasPrefix(g["ticket"].(string), "GRV-") || !strings.HasPrefix(c["ticket"].(string), "SUP-") {
		t.Fatalf("tickets %v %v", g, c)
	}
	wantErr(t, do(t, "POST", "/grievances", first.Access, map[string]string{"subject": "", "text": "x"}), 422, "validation")
	// A grievance carries its 7-day deadline; the person can see their own tickets, newest first, and nobody else's.
	if days := scalar[float64](t, `select extract(epoch from due_at - created_at) / 86400 from tickets where ticket=$1`, g["ticket"]); days < 6.99 || days > 7.01 {
		t.Fatalf("grievance due in %.2f days, want 7", days)
	}
	if scalar[bool](t, `select due_at is not null from tickets where ticket=$1`, c["ticket"]) {
		t.Fatal("a support request got a legal deadline")
	}
	mine := items(t, ok(t, "GET", "/tickets", first.Access, nil))
	if len(mine) != 2 || mine[0].(map[string]any)["ticket"] != c["ticket"] || mine[1].(map[string]any)["status"] != "open" || mine[1].(map[string]any)["reply"] != nil {
		t.Fatalf("my tickets = %v", mine)
	}
	if n := len(items(t, ok(t, "GET", "/tickets", stranger.Access, nil))); n != 0 {
		t.Fatalf("a stranger sees %d tickets", n)
	}
}

func TestTakeABreak(t *testing.T) {
	s, phone := onboard(t, "Resting")
	viewer := coretest.NewUser(t, "Viewer")
	coretest.Must(t, do(t, "GET", "/users/"+s.ID, viewer.Token, nil), 200)
	coretest.Must(t, do(t, "POST", "/account/break", s.Access, nil), 204)
	// Hidden and signed out until the next sign-in.
	wantErr(t, do(t, "GET", "/users/"+s.ID, viewer.Token, nil), 404, "not_found")
	wantErr(t, do(t, "GET", "/bootstrap", s.Access, nil), 401, "unauthorized")
	wantErr(t, do(t, "POST", "/auth/refresh", "", map[string]string{"refreshToken": s.Refresh}), 401, "unauthorized")
	back := signIn(t, phone)
	if back.IsNew || back.Step != "done" || back.ID != s.ID {
		t.Fatalf("back = %+v", back)
	}
	coretest.Must(t, do(t, "GET", "/users/"+s.ID, viewer.Token, nil), 200)
}

func TestBannedUserReachesRestrictionAndAccount(t *testing.T) {
	s, phone := onboard(t, "Banned")
	exec(t, `update users set status='banned' where id=$1`, s.ID)
	exec(t, `insert into restrictions(user_id, level, rule, reason) values($1,'warning','spam','Earlier warning')`, s.ID)
	ban := scalar[string](t, `insert into restrictions(user_id, level, rule, reason, content) values($1,'ban','harassment','Repeated harassment','a topic') returning id::text`, s.ID)
	exec(t, `insert into restrictions(user_id, level, rule, active) values($1,'ban','old',false)`, s.ID)

	// Banned users can still sign in, see why, appeal, export and delete.
	s = signIn(t, phone)
	b := ok(t, "GET", "/bootstrap", s.Access, nil)
	r, _ := b["restriction"].(map[string]any)
	if r == nil || r["id"] != ban || r["level"] != "ban" || r["rule"] != "harassment" || r["content"] != "a topic" || r["endsAt"] != nil ||
		r["appeal"].(map[string]any)["status"] != "none" || len(r["features"].([]any)) != 0 {
		t.Fatalf("restriction = %v", b["restriction"])
	}
	exec(t, `insert into appeals(restriction_id, user_id, body) values($1,$2,'It was not me')`, ban, s.ID)
	r = ok(t, "GET", "/bootstrap", s.Access, nil)["restriction"].(map[string]any)
	if ap := r["appeal"].(map[string]any); ap["status"] != "pending" || ap["text"] != "It was not me" {
		t.Fatalf("appeal = %v", ap)
	}
	ok(t, "POST", "/account/export", s.Access, nil)
	ok(t, "POST", "/support/contact", s.Access, map[string]string{"subject": "Appeal", "text": "Please review."})
	wantErr(t, do(t, "GET", "/faves", s.Access, nil), 403, "restricted")
	wantErr(t, do(t, "POST", "/account/break", s.Access, nil), 409, "not_allowed")
	// Deleting and cancelling must not lift the ban.
	ok(t, "POST", "/account/delete", s.Access, nil)
	coretest.Must(t, do(t, "POST", "/account/delete/cancel", s.Access, nil), 204)
	if st := scalar[string](t, `select status from users where id=$1`, s.ID); st != "banned" {
		t.Fatalf("status after cancel = %s", st)
	}
	// A deleted banned account cannot come back with the same number.
	ok(t, "POST", "/account/delete", s.Access, nil)
	exec(t, `update users set delete_scheduled_for = now() - interval '1 minute' where id=$1`, s.ID)
	if err := (&svc{app: coretest.App()}).sweep(context.Background()); err != nil {
		t.Fatal(err)
	}
	exec(t, `update otp_requests set created_at = created_at - interval '1 minute' where target=$1`, phone)
	wantErr(t, do(t, "POST", "/auth/otp/verify", "", map[string]string{"requestId": startOTP(t, phone), "code": "123456"}), 403, "account_deleted")
}

func TestDeleteAccountCancelAndErase(t *testing.T) {
	a := coretest.App()
	s, phone := onboard(t, "Leaving")
	other := signIn(t, phone) // a second device
	viewer := coretest.NewUser(t, "Viewer")
	coretest.Must(t, do(t, "PUT", "/faves/"+s.ID, viewer.Token, nil), 204)
	coretest.Must(t, do(t, "PUT", "/me/availability", s.Access, map[string]bool{"available": true}), 200)
	a.Wait()

	// "Sign in again, then confirm": a session older than the re-auth window is refused,
	// and refreshing its token does not make it fresh. So is a token with no session.
	old := signIn(t, phone)
	oldClaims, err := a.ParseAccess(old.Access)
	if err != nil {
		t.Fatal(err)
	}
	exec(t, `update sessions set created_at = now() - interval '11 minutes' where id=$1`, oldClaims.SessionID)
	wantErr(t, do(t, "POST", "/account/delete", old.Access, nil), 403, "reauth_required")
	renewed := ok(t, "POST", "/auth/refresh", "", map[string]string{"refreshToken": old.Refresh})
	wantErr(t, do(t, "POST", "/account/delete", renewed["accessToken"].(string), nil), 403, "reauth_required")
	wantErr(t, do(t, "POST", "/account/delete", viewer.Token, nil), 403, "reauth_required")
	if scalar[bool](t, `select delete_scheduled_for is not null from users where id=$1`, s.ID) {
		t.Fatal("a stale session scheduled the deletion")
	}

	d := ok(t, "POST", "/account/delete", s.Access, map[string]string{"reason": "Taking time off"})
	at, err := time.Parse(time.RFC3339, d["scheduledFor"].(string))
	if days := time.Until(at).Hours() / 24; err != nil || days < 13.9 || days > 14.1 {
		t.Fatalf("scheduledFor = %v", d)
	}
	// Hidden at once, other devices signed out, but this one can still cancel.
	wantErr(t, do(t, "GET", "/users/"+s.ID, viewer.Token, nil), 404, "not_found")
	wantErr(t, do(t, "GET", "/me", other.Access, nil), 401, "unauthorized")
	wantErr(t, do(t, "PUT", "/me/availability", s.Access, map[string]bool{"available": true}), 403, "account_inactive")
	if acc := ok(t, "GET", "/account", s.Access, nil); acc["deletion"].(map[string]any)["scheduledFor"] != d["scheduledFor"] {
		t.Fatalf("account = %v", acc)
	}
	if b := ok(t, "GET", "/bootstrap", s.Access, nil); b["deletion"] == nil {
		t.Fatalf("bootstrap must show the pending deletion: %v", b)
	}
	// Asking twice does not push the date out; signing in again does not cancel by itself.
	if again := ok(t, "POST", "/account/delete", s.Access, nil); again["scheduledFor"] != d["scheduledFor"] {
		t.Fatalf("second request = %v", again)
	}
	if back := signIn(t, phone); back.ID != s.ID || scalar[string](t, `select status from users where id=$1`, s.ID) != "break" {
		t.Fatalf("sign-in during the window: %+v", back)
	}

	// Cancel: everything is back.
	coretest.Must(t, do(t, "POST", "/account/delete/cancel", s.Access, nil), 204)
	coretest.Must(t, do(t, "POST", "/account/delete/cancel", s.Access, nil), 204)
	if acc := ok(t, "GET", "/account", s.Access, nil); acc["deletion"] != nil {
		t.Fatalf("after cancel = %v", acc)
	}
	p := ok(t, "GET", "/users/"+s.ID, viewer.Token, nil)
	if p["nickname"] != "Leaving" || p["relation"].(map[string]any)["isFave"] != true {
		t.Fatalf("after cancel profile = %v", p)
	}

	// Delete again and let the 14 days pass: personal data is erased.
	ok(t, "POST", "/account/delete", s.Access, nil)
	sweeper := &svc{app: a, mediaDir: t.TempDir()}
	if err := sweeper.sweep(context.Background()); err != nil {
		t.Fatal(err)
	}
	if st := scalar[string](t, `select status from users where id=$1`, s.ID); st != "break" {
		t.Fatalf("erased before the window ended: %s", st)
	}
	exec(t, `insert into topics(author_id, body, language, category, expires_at) values($1,'my last topic','hi','chat', now() + interval '1 day')`, s.ID)
	exec(t, `update users set delete_scheduled_for = now() - interval '1 minute' where id=$1`, s.ID)
	stale := coretest.NewUser(t, "Idle", "available_until = now() - interval '1 minute'")
	if err := sweeper.sweep(context.Background()); err != nil {
		t.Fatal(err)
	}
	var nick, status string
	var birth *time.Time
	if err := a.DB.QueryRow(context.Background(), `select nickname, status, birth_date from users where id=$1`, s.ID).Scan(&nick, &status, &birth); err != nil {
		t.Fatal(err)
	}
	if nick != "Deleted user" || status != "deleted" || birth != nil {
		t.Fatalf("erased row = %q %s %v", nick, status, birth)
	}
	for _, table := range []string{"identities", "sessions", "user_settings", "photos"} {
		if n := scalar[int](t, `select count(*)::int from `+table+` where user_id=$1`, s.ID); n != 0 {
			t.Errorf("%s rows left: %d", table, n)
		}
	}
	if n := scalar[int](t, `select count(*)::int from faves where fave_id=$1`, s.ID); n != 0 {
		t.Errorf("faves left: %d", n)
	}
	if body := scalar[string](t, `select status || ':' || body from topics where author_id=$1`, s.ID); body != "deleted:" {
		t.Errorf("topic = %q", body)
	}
	if scalar[bool](t, `select available_until is not null from users where id=$1`, stale.ID) {
		t.Error("stale availability must be switched off")
	}
	// Registration details are kept apart for the retention period, then purged.
	days := a.Limits().RetentionDays
	if got := scalar[int](t, `select round(extract(epoch from purge_after - erased_at) / 86400)::int from retained_records
		where user_id=$1 and identities @> jsonb_build_array(jsonb_build_object('kind','phone','value',$2::text))`, s.ID, phone); got != days {
		t.Errorf("retained for %d days, want %d", got, days)
	}
	exec(t, `update retained_records set purge_after = now() - interval '1 minute' where user_id=$1`, s.ID)
	if err := sweeper.sweep(context.Background()); err != nil {
		t.Fatal(err)
	}
	if n := scalar[int](t, `select count(*)::int from retained_records where user_id=$1`, s.ID); n != 0 {
		t.Errorf("retained rows after the period: %d", n)
	}
	wantErr(t, do(t, "GET", "/me", s.Access, nil), 401, "unauthorized")
	wantErr(t, do(t, "GET", "/users/"+s.ID, viewer.Token, nil), 404, "not_found")
	// The number is free again: signing in starts a brand-new account.
	if fresh := signIn(t, phone); !fresh.IsNew || fresh.ID == s.ID || fresh.Step != "age" {
		t.Fatalf("fresh = %+v", fresh)
	}
}

// Outside dev there is no fixed code. Until a real SMS or email sender is wired
// in, asking for a code must fail, not pretend it was sent (O3).
func TestCodeIsNotPretendSentWithoutASender(t *testing.T) {
	a := coretest.App()
	saved := a.Cfg.DevOTPCode
	a.Cfg.DevOTPCode = ""
	defer func() { a.Cfg.DevOTPCode = saved }()
	wantErr(t, do(t, "POST", "/auth/otp/start", "", map[string]string{"channel": "phone", "phone": newPhone()}), 502, "send_failed")
}

// exportArchive checks "download my data" (P9): the request builds a real
// archive, the link serves it without a sign-in, asking again returns the same
// one, and it holds the person's own data but nobody else's.
func exportArchive(t *testing.T, s session) {
	t.Helper()
	a := coretest.App()
	other := coretest.NewUser(t, "Witness")
	exec(t, `insert into topics(author_id, body, language, category, audience, expires_at) values($1,'Mine to keep','en','chat','everyone', now() + interval '1 day')`, s.ID)
	exec(t, `insert into reports(reporter_id, target_type, target_id, target_user_id, reason) values($1,'profile',$2::text,$2::uuid,'other')`, other.ID, s.ID)

	exp := ok(t, "POST", "/account/export", s.Access, nil)
	if exp["status"] != "queued" || !strings.HasPrefix(exp["ticket"].(string), "EXP-") {
		t.Fatalf("export = %v", exp)
	}
	a.Wait()
	ready := ok(t, "POST", "/account/export", s.Access, nil)
	if ready["status"] != "ready" || ready["ticket"] != exp["ticket"] || ready["expiresAt"] == nil {
		t.Fatalf("second ask = %v", ready)
	}
	if n := scalar[int](t, `select count(*) from exports where user_id=$1`, s.ID); n != 1 {
		t.Fatalf("%d archives for one request", n)
	}
	if n := scalar[int](t, `select count(*) from activity where user_id=$1 and kind='account'`, s.ID); n != 1 {
		t.Fatalf("%d ready notices", n)
	}

	path := strings.TrimPrefix(ready["downloadUrl"].(string), a.Cfg.PublicURL+"/v1")
	res := coretest.Must(t, do(t, "GET", path, "", nil), 200)
	zr, err := zip.NewReader(bytes.NewReader(res.Body), int64(len(res.Body)))
	if err != nil {
		t.Fatal(err)
	}
	files := map[string]string{}
	for _, f := range zr.File {
		rc, err := f.Open()
		if err != nil {
			t.Fatal(err)
		}
		b, _ := io.ReadAll(rc)
		rc.Close()
		files[f.Name] = string(b)
	}
	for _, name := range []string{"README.txt", "profile.json", "topics.json", "messages_sent.json", "coin_ledger.json", "tickets.json"} {
		if _, has := files[name]; !has {
			t.Errorf("archive has no %s", name)
		}
	}
	if !strings.Contains(files["topics.json"], "Mine to keep") || !strings.Contains(files["profile.json"], s.ID) {
		t.Error("archive is missing the person's own profile or topic")
	}
	all := strings.Join(slices.Collect(maps.Values(files)), "\n")
	if strings.Contains(all, other.ID) {
		t.Error("archive names the person who reported them")
	}
	if strings.Contains(all, "refresh_hash") || strings.Contains(all, "code_hash") {
		t.Error("archive holds sign-in secrets")
	}

	wantErr(t, do(t, "GET", "/exports/"+strings.Repeat("0", 48), "", nil), 404, "not_found")
	// Expired: the link dies, the file goes, and a new request builds a new archive.
	exec(t, `update exports set expires_at = now() - interval '1 minute' where user_id=$1`, s.ID)
	wantErr(t, do(t, "GET", path, "", nil), 404, "not_found")
}

// Withdrawing the analytics consent stops collection and removes what was collected.
func TestWithdrawingAnalyticsConsentDeletesEvents(t *testing.T) {
	a := coretest.App()
	s, _ := onboard(t, "Measured")
	ok(t, "PUT", "/consents/analytics", s.Access, map[string]bool{"granted": true})
	ok(t, "POST", "/onboarding/permissions", s.Access, map[string]bool{"notifications": false, "microphone": false})
	a.Wait()
	if n := scalar[int](t, `select count(*) from analytics_events where user_id=$1 and name='onboarding_done'`, s.ID); n != 1 {
		t.Fatalf("%d onboarding_done events with consent", n)
	}
	ok(t, "PUT", "/consents/analytics", s.Access, map[string]bool{"granted": false})
	ok(t, "POST", "/onboarding/permissions", s.Access, map[string]bool{"notifications": false, "microphone": false})
	a.Wait()
	if n := scalar[int](t, `select count(*) from analytics_events where user_id=$1`, s.ID); n != 0 {
		t.Fatalf("%d events left after the consent was withdrawn", n)
	}
}

// Sign-in methods can be added and removed, but never the last one, never one
// that belongs to someone else, and only from a freshly signed-in session (P9).
func TestLinkAndUnlinkSignInMethods(t *testing.T) {
	s, phone := onboard(t, "Linker")
	other, otherPhone := onboard(t, "Neighbour")
	_ = other
	kinds := func(acc map[string]any) string {
		var out []string
		for _, m := range acc["methods"].([]any) {
			out = append(out, m.(map[string]any)["kind"].(string))
		}
		return strings.Join(out, ",")
	}
	emailCode := func(addr string) string {
		return ok(t, "POST", "/auth/otp/start", "", map[string]string{"channel": "email", "email": addr})["requestId"].(string)
	}

	// The only method cannot be removed.
	wantErr(t, do(t, "DELETE", "/account/methods/phone", s.Access, nil), 409, "last_method")
	wantErr(t, do(t, "DELETE", "/account/methods/email", s.Access, nil), 404, "not_found")

	// Add an email with a code sent to it; a wrong code adds nothing.
	req := emailCode("linker@example.com")
	wantErr(t, do(t, "POST", "/account/methods", s.Access, map[string]string{"requestId": req, "code": "000000"}), 422, "wrong_code")
	if acc := ok(t, "POST", "/account/methods", s.Access, map[string]string{"requestId": req, "code": "123456"}); kinds(acc) != "phone,email" {
		t.Fatalf("methods = %v", acc["methods"])
	}
	// Someone else's number cannot be attached.
	exec(t, `update otp_requests set created_at = created_at - interval '1 minute' where target=$1`, otherPhone)
	wantErr(t, do(t, "POST", "/account/methods", s.Access, map[string]string{"requestId": startOTP(t, otherPhone), "code": "123456"}), 409, "method_in_use")

	// A new number replaces the old one, and the old one is free again.
	newNumber := newPhone()
	if acc := ok(t, "POST", "/account/methods", s.Access, map[string]string{"requestId": startOTP(t, newNumber), "code": "123456"}); kinds(acc) != "email,phone" {
		t.Fatalf("methods after new number = %v", acc["methods"])
	}
	if back := signIn(t, newNumber); back.ID != s.ID {
		t.Fatal("the new number does not sign in to the same account")
	}
	if fresh := signIn(t, phone); !fresh.IsNew {
		t.Fatal("the old number still signs in to the account")
	}

	// Remove the email; the phone is now the last one again.
	if acc := ok(t, "DELETE", "/account/methods/email", s.Access, nil); kinds(acc) != "phone" {
		t.Fatalf("methods after unlink = %v", acc["methods"])
	}

	// An old session cannot change sign-in methods.
	claims, err := coretest.App().ParseAccess(s.Access)
	if err != nil {
		t.Fatal(err)
	}
	exec(t, `update sessions set created_at = now() - interval '11 minutes' where id=$1`, claims.SessionID)
	wantErr(t, do(t, "POST", "/account/methods", s.Access, map[string]string{"requestId": emailCode("late@example.com"), "code": "123456"}), 403, "reauth_required")
	wantErr(t, do(t, "DELETE", "/account/methods/phone", s.Access, nil), 403, "reauth_required")
}
