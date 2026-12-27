package account

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"errors"
	"fmt"
	"log/slog"
	"math/big"
	"net/http"
	"net/mail"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// Sender delivers a sign-in code by SMS ("phone") or email.
type Sender interface {
	SendCode(ctx context.Context, channel, target, code string) error
}

// logSender is the default Sender, used until a real SMS or email provider is
// wired in. It delivers nothing, so it reports a failure: the person is told
// the code could not be sent instead of waiting for one that never comes.
// (Dev mode never reaches a Sender; it uses the fixed dev code.) It never logs
// the code itself.
type logSender struct{}

var errNoSender = errors.New("no SMS/email sender configured")

func (logSender) SendCode(_ context.Context, channel, target, _ string) error {
	slog.Warn("sign-in code not delivered", "channel", channel, "target", maskTarget(channel, target))
	return errNoSender
}

// canSend says whether a sign-in code can reach this channel: always in dev
// (the fixed dev code), otherwise only when the configured Sender supports it.
// A Sender without a Supports method is taken to support both channels.
func (s *svc) canSend(channel string) bool {
	if s.app.Cfg.DevOTPCode != "" {
		return true
	}
	switch d := Deliver.(type) {
	case logSender:
		return false
	case interface{ Supports(string) bool }:
		return d.Supports(channel)
	}
	return true
}

// signInMethods is what the Welcome screen may offer (O2). The server decides,
// so a method that cannot work here is never shown: phone codes need an SMS
// provider, email codes an SMTP server, Google and Apple their client ids.
func (s *svc) signInMethods() map[string]bool {
	dev := s.app.Cfg.Dev()
	return map[string]bool{
		"phone":  s.canSend("phone"),
		"email":  s.canSend("email"),
		"google": dev || len(splitEnv("GOOGLE_CLIENT_IDS")) > 0,
		"apple":  dev || len(splitEnv("APPLE_CLIENT_IDS")) > 0,
	}
}

// refreshIdle is how long an unused refresh token stays valid.
const refreshIdle = 90 * 24 * time.Hour

var (
	rePhoneIN   = regexp.MustCompile(`^\+91[6-9]\d{9}$`)
	rePhoneIntl = regexp.MustCompile(`^\+\d{7,15}$`)
	reDigits10  = regexp.MustCompile(`^\d{10}$`)
	phoneStrip  = strings.NewReplacer(" ", "", "-", "", "(", "", ")", "", ".", "")
)

// normalizePhone returns an E.164 Indian mobile number. A bare 10-digit number
// is read as +91 (the launch market); other countries are not supported yet.
func normalizePhone(raw string) (string, error) {
	p := phoneStrip.Replace(strings.TrimSpace(raw))
	if strings.HasPrefix(p, "00") {
		p = "+" + p[2:]
	}
	if reDigits10.MatchString(p) {
		p = "+91" + p
	}
	if !rePhoneIntl.MatchString(p) {
		return "", httpx.Validation("phone", "Enter a valid phone number.")
	}
	if !strings.HasPrefix(p, "+91") {
		return "", httpx.Err(http.StatusUnprocessableEntity, "unsupported_country", "ShyPy is only available in India right now.")
	}
	if !rePhoneIN.MatchString(p) {
		return "", httpx.Validation("phone", "Enter a valid phone number.")
	}
	return p, nil
}

func normalizeEmail(raw string) (string, error) {
	e := strings.ToLower(strings.TrimSpace(raw))
	addr, err := mail.ParseAddress(e)
	if err != nil || addr.Address != e || len(e) > 254 || !strings.Contains(e[strings.LastIndex(e, "@")+1:], ".") {
		return "", httpx.Validation("email", "Enter a valid email address.")
	}
	return e, nil
}

func maskPhone(p string) string {
	if len(p) < 6 {
		return "•••"
	}
	return p[:3] + " ••••• ••" + p[len(p)-3:]
}

func maskEmail(e string) string {
	at := strings.LastIndex(e, "@")
	if at < 1 {
		return "•••"
	}
	return e[:1] + "•••" + e[at:]
}

func maskTarget(channel, target string) string {
	if channel == "phone" {
		return maskPhone(target)
	}
	return maskEmail(target)
}

func tooManyAttempts(retryAt time.Time, message string) *httpx.Error {
	return httpx.ErrD(http.StatusTooManyRequests, "too_many_attempts", message, map[string]any{"retryAt": retryAt.UTC()})
}

var errExpiredCode = httpx.Err(http.StatusGone, "expired_code", "That code has expired. Ask for a new one.")

func newCode() string {
	n, err := rand.Int(rand.Reader, big.NewInt(1_000_000))
	if err != nil {
		panic(err)
	}
	return fmt.Sprintf("%06d", n.Int64())
}

func codeHash(target, code string) string { return core.Hash(target + ":" + code) }

func (s *svc) otpStart(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Channel string `json:"channel"`
		Phone   string `json:"phone"`
		Email   string `json:"email"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	var target string
	var err error
	switch in.Channel {
	case "phone":
		target, err = normalizePhone(in.Phone)
	case "email":
		target, err = normalizeEmail(in.Email)
	default:
		err = httpx.Validation("channel", "Choose phone or email.")
	}
	if err != nil {
		return err
	}
	ctx := r.Context()
	lim := s.app.Limits()

	var until time.Time
	err = s.app.DB.QueryRow(ctx, `select locked_until from otp_locks where target=$1 and locked_until > now()`, target).Scan(&until)
	if err == nil {
		return tooManyAttempts(until, "Too many wrong codes. Try again later.")
	}
	if !core.IsNoRows(err) {
		return err
	}
	err = s.app.DB.QueryRow(ctx, `select created_at + make_interval(secs => $2) from otp_requests
		where target=$1 and created_at > now() - make_interval(secs => $2) order by created_at desc limit 1`, target, lim.OTPResendSec).Scan(&until)
	if err == nil {
		// Not a lock: the person only has to wait out the resend timer (PRD O3).
		return httpx.ErrD(http.StatusTooManyRequests, "resend_too_soon", "Wait a moment before asking for another code.", map[string]any{"retryAt": until.UTC()})
	}
	if !core.IsNoRows(err) {
		return err
	}

	code := s.app.Cfg.DevOTPCode
	if code == "" {
		code = newCode()
	}
	var id string
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		// Only the newest code for a target works.
		if _, err := tx.Exec(ctx, `update otp_requests set consumed_at = now() where target=$1 and consumed_at is null`, target); err != nil {
			return err
		}
		return tx.QueryRow(ctx, `insert into otp_requests(channel, target, code_hash, expires_at)
			values($1,$2,$3, now() + make_interval(secs => $4)) returning id`, in.Channel, target, codeHash(target, code), lim.OTPTTLSec).Scan(&id)
	})
	if err != nil {
		return err
	}
	if s.app.Cfg.DevOTPCode == "" {
		if err := Deliver.SendCode(ctx, in.Channel, target, code); err != nil {
			slog.Error("send sign-in code", "channel", in.Channel, "err", err)
			return httpx.Err(http.StatusBadGateway, "send_failed", "Couldn't send the code. Try again.")
		}
	}
	out := map[string]any{"requestId": id, "resendAfter": lim.OTPResendSec, "expiresIn": lim.OTPTTLSec}
	if s.app.Cfg.DevOTPCode != "" {
		out["devCode"] = s.app.Cfg.DevOTPCode
	}
	return httpx.OK(w, out)
}

type authResult struct {
	AccessToken    string `json:"accessToken"`
	RefreshToken   string `json:"refreshToken"`
	IsNew          bool   `json:"isNew"`
	OnboardingStep string `json:"onboardingStep"`
}

func (s *svc) otpVerify(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		RequestID string `json:"requestId"`
		Code      string `json:"code"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if !core.IsUUID(in.RequestID) {
		return httpx.Validation("requestId", "Unknown request.")
	}
	code := strings.TrimSpace(in.Code)
	ctx := r.Context()
	var out authResult
	// fail carries an expected error out of the transaction while still
	// committing what led to it (the wrong-attempt counters).
	var fail error
	err := s.app.Tx(ctx, func(tx pgx.Tx) error {
		channel, target, bad, err := s.consumeCode(ctx, tx, in.RequestID, code)
		if err != nil || bad != nil {
			fail = bad
			return err
		}
		out, fail, err = s.signIn(ctx, tx, channel, target)
		return err
	})
	if err != nil {
		return err
	}
	if fail != nil {
		return fail
	}
	return httpx.OK(w, out)
}

// consumeCode checks a one-time code inside tx and uses it up. fail is an
// expected error (wrong or expired code, lock-out) that must still commit the
// wrong-attempt counters that led to it.
func (s *svc) consumeCode(ctx context.Context, tx pgx.Tx, requestID, code string) (channel, target string, fail, err error) {
	lim := s.app.Limits()
	var hash string
	var expired, consumed bool
	err = tx.QueryRow(ctx, `select channel, target, code_hash, expires_at <= now(), consumed_at is not null
		from otp_requests where id=$1 for update`, requestID).Scan(&channel, &target, &hash, &expired, &consumed)
	if core.IsNoRows(err) {
		return "", "", errExpiredCode, nil
	}
	if err != nil {
		return "", "", nil, err
	}
	var until time.Time
	err = tx.QueryRow(ctx, `select locked_until from otp_locks where target=$1 and locked_until > now()`, target).Scan(&until)
	if err == nil {
		return "", "", tooManyAttempts(until, "Too many wrong codes. Try again later."), nil
	}
	if !core.IsNoRows(err) {
		return "", "", nil, err
	}
	if expired || consumed {
		return "", "", errExpiredCode, nil
	}
	if subtle.ConstantTimeCompare([]byte(codeHash(target, code)), []byte(hash)) != 1 {
		if _, err := tx.Exec(ctx, `update otp_requests set attempts = attempts + 1 where id=$1`, requestID); err != nil {
			return "", "", nil, err
		}
		var wrong int
		if err := tx.QueryRow(ctx, `insert into otp_locks(target, wrong_attempts) values($1, 1)
			on conflict (target) do update set wrong_attempts = otp_locks.wrong_attempts + 1 returning wrong_attempts`, target).Scan(&wrong); err != nil {
			return "", "", nil, err
		}
		if wrong >= lim.OTPMaxWrong {
			if err := tx.QueryRow(ctx, `update otp_locks set wrong_attempts = 0, locked_until = now() + make_interval(mins => $2)
				where target=$1 returning locked_until`, target, lim.OTPLockMin).Scan(&until); err != nil {
				return "", "", nil, err
			}
			if _, err := tx.Exec(ctx, `update otp_requests set consumed_at = now() where id=$1`, requestID); err != nil {
				return "", "", nil, err
			}
			return "", "", tooManyAttempts(until, "Too many wrong codes. Try again later."), nil
		}
		return "", "", httpx.ErrD(http.StatusUnprocessableEntity, "wrong_code", "That code isn't right.", map[string]any{"attemptsLeft": lim.OTPMaxWrong - wrong}), nil
	}
	if _, err := tx.Exec(ctx, `update otp_requests set consumed_at = now() where id=$1`, requestID); err != nil {
		return "", "", nil, err
	}
	if _, err := tx.Exec(ctx, `delete from otp_locks where target=$1`, target); err != nil {
		return "", "", nil, err
	}
	return channel, target, nil, nil
}

func (s *svc) oauth(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Provider string `json:"provider"`
		IDToken  string `json:"idToken"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if in.Provider != "google" && in.Provider != "apple" {
		return httpx.Validation("provider", "Choose Google or Apple.")
	}
	if in.IDToken == "" {
		return httpx.Validation("idToken", "Missing token.")
	}
	ctx := r.Context()
	subject, err := s.providerSubject(ctx, in.Provider, in.IDToken)
	if err != nil {
		return err
	}
	var out authResult
	var fail error
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		var err error
		out, fail, err = s.signIn(ctx, tx, in.Provider, subject)
		return err
	})
	if err != nil {
		return err
	}
	if fail != nil {
		return fail
	}
	return httpx.OK(w, out)
}

// providerSubject checks a Google or Apple token and returns the account id
// the provider vouches for.
func (s *svc) providerSubject(ctx context.Context, provider, idToken string) (string, error) {
	if sub, ok := strings.CutPrefix(idToken, "dev:"); ok && s.app.Cfg.Dev() && sub != "" && len(sub) <= 200 {
		return sub, nil
	}
	subject, err := Tokens.Verify(ctx, provider, idToken)
	if err != nil || subject == "" {
		slog.Info("oauth sign-in rejected", "provider", provider, "err", err)
		return "", httpx.Err(http.StatusUnauthorized, "invalid_token", "Couldn't sign you in. Try again.")
	}
	return subject, nil
}

// signIn finds or creates the account behind a verified identity and opens a
// session. fail is an expected refusal (under-age or erased accounts).
func (s *svc) signIn(ctx context.Context, tx pgx.Tx, kind, value string) (out authResult, fail, err error) {
	var userID, role, status string
	var deleting bool
	find := func() error {
		return tx.QueryRow(ctx, `select u.id, u.role, u.status, u.delete_scheduled_for is not null
			from identities i join users u on u.id = i.user_id where i.kind=$1 and i.value=$2 for update of u`, kind, value).
			Scan(&userID, &role, &status, &deleting)
	}
	err = find()
	if core.IsNoRows(err) {
		if userID, err = s.createUser(ctx, tx); err != nil {
			return out, nil, err
		}
		tag, err := tx.Exec(ctx, `insert into identities(user_id, kind, value) values($1,$2,$3) on conflict (kind, value) do nothing`, userID, kind, value)
		if err != nil {
			return out, nil, err
		}
		if tag.RowsAffected() == 0 {
			// Someone signed in with the same identity at the same moment; use their account.
			if _, err := tx.Exec(ctx, `delete from users where id=$1`, userID); err != nil {
				return out, nil, err
			}
			if err := find(); err != nil {
				return out, nil, err
			}
		} else {
			role, status, out.IsNew = "user", "active", true
		}
	} else if err != nil {
		return out, nil, err
	}
	switch status {
	case "underage":
		return out, errUnderage, nil
	case "deleted":
		return out, httpx.Err(http.StatusForbidden, "account_deleted", "This account was deleted."), nil
	case "break":
		// Signing in ends a break. A pending deletion keeps the profile hidden until it is cancelled.
		if !deleting {
			if _, err := tx.Exec(ctx, `update users set status='active', updated_at=now() where id=$1`, userID); err != nil {
				return out, nil, err
			}
		}
	}
	if out.AccessToken, out.RefreshToken, err = s.newSession(ctx, tx, userID, role); err != nil {
		return out, nil, err
	}
	s.app.Track(userID, core.EventSignIn, nil)
	if out.OnboardingStep, err = s.effectiveStep(ctx, tx, userID); err != nil {
		return out, nil, err
	}
	return out, nil, nil
}

// createUser inserts an empty account with a unique 8-digit short ID and default settings.
func (s *svc) createUser(ctx context.Context, tx pgx.Tx) (string, error) {
	for range 20 {
		n, err := rand.Int(rand.Reader, big.NewInt(90_000_000))
		if err != nil {
			return "", err
		}
		var id string
		err = tx.QueryRow(ctx, `insert into users(short_id) values($1) on conflict (short_id) do nothing returning id`,
			fmt.Sprintf("%08d", n.Int64()+10_000_000)).Scan(&id)
		if core.IsNoRows(err) {
			continue
		}
		if err != nil {
			return "", err
		}
		_, err = tx.Exec(ctx, `insert into user_settings(user_id) values($1) on conflict do nothing`, id)
		return id, err
	}
	return "", fmt.Errorf("could not allocate a short id")
}

func (s *svc) newSession(ctx context.Context, q core.Querier, userID, role string) (access, refresh string, err error) {
	refresh, hash := core.NewSecret()
	var sid string
	if err = q.QueryRow(ctx, `insert into sessions(user_id, refresh_hash) values($1,$2) returning id`, userID, hash).Scan(&sid); err != nil {
		return "", "", err
	}
	access, err = s.app.IssueAccess(userID, sid, role)
	return access, refresh, err
}

var onboardingSteps = []string{"age", "rules", "profile", "interests", "permissions", "done"}

func stepIndex(step string) int {
	for i, s := range onboardingSteps {
		if s == step {
			return i
		}
	}
	return 0
}

// effectiveStep is the step the app should show: the saved step, or "rules"
// again when the rules changed or a required consent was withdrawn (O5).
func (s *svc) effectiveStep(ctx context.Context, q core.Querier, userID string) (string, error) {
	var step string
	var version *string
	var withdrawn bool
	err := q.QueryRow(ctx, `select onboarding_step, rules_version,
		exists(select 1 from consents c where c.user_id = u.id and c.key in ('privacy_notice','community_rules') and not c.granted)
		from users u where id=$1`, userID).Scan(&step, &version, &withdrawn)
	if err != nil {
		return "", err
	}
	if stepIndex(step) > stepIndex("rules") && (withdrawn || (version != nil && *version != RulesVersion)) {
		return "rules", nil
	}
	return step, nil
}

func (s *svc) refresh(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		RefreshToken string `json:"refreshToken"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if in.RefreshToken == "" {
		return httpx.ErrUnauthorized
	}
	ctx := r.Context()
	var access, next string
	err := s.app.Tx(ctx, func(tx pgx.Tx) error {
		var sid, userID, role, status string
		err := tx.QueryRow(ctx, `select x.id, x.user_id, u.role, u.status from sessions x join users u on u.id = x.user_id
			where x.refresh_hash=$1 and x.revoked_at is null and x.last_used_at > now() - make_interval(secs => $2) for update of x`,
			core.Hash(in.RefreshToken), int(refreshIdle.Seconds())).Scan(&sid, &userID, &role, &status)
		if core.IsNoRows(err) || (err == nil && (status == "underage" || status == "deleted")) {
			return httpx.ErrUnauthorized
		}
		if err != nil {
			return err
		}
		// Rotate: the old refresh token stops working as soon as the new one is issued.
		var hash string
		next, hash = core.NewSecret()
		if _, err := tx.Exec(ctx, `update sessions set refresh_hash=$2, last_used_at=now() where id=$1`, sid, hash); err != nil {
			return err
		}
		access, err = s.app.IssueAccess(userID, sid, role)
		return err
	})
	if err != nil {
		return err
	}
	return httpx.OK(w, map[string]string{"accessToken": access, "refreshToken": next})
}

func (s *svc) logout(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	if sid := httpx.SessionID(ctx); core.IsUUID(sid) {
		if err := s.revokeSessions(ctx, s.app.DB, `id = $2`, uid(r), sid); err != nil {
			return err
		}
	}
	return httpx.NoContent(w)
}

// revokeSessions revokes the user's sessions matching cond ($1 is the user ID)
// and drops the push tokens of their devices so a signed-out phone stays quiet.
func (s *svc) revokeSessions(ctx context.Context, q core.Querier, cond string, args ...any) error {
	_, err := q.Exec(ctx, `with gone as (
			update sessions set revoked_at = now() where user_id = $1 and revoked_at is null and `+cond+` returning device_id)
		update devices set push_token = null where id in (select device_id from gone where device_id is not null)`, args...)
	return err
}
