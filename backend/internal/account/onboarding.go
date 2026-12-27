package account

import (
	"context"
	"encoding/json"
	"net/http"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// Onboarding (O4–O8). Steps are saved as they complete and advance in order:
// age → rules → profile → interests → permissions → done. A step that is
// already behind the user may be repeated (it never moves them backwards),
// except the age check, which locks.

const adultAge = 18 // legal floor (PRD O4), not a tunable limit

func wrongStep(current string) *httpx.Error {
	return httpx.ErrD(http.StatusConflict, "wrong_step", "Finish the earlier steps first.", map[string]string{"onboardingStep": current})
}

// advance moves the saved step forward to next when the user is exactly at
// step, and reports the step the app should show now.
func (s *svc) advance(ctx context.Context, q core.Querier, userID, step, next string) (string, error) {
	if _, err := q.Exec(ctx, `update users set onboarding_step=$3, updated_at=now() where id=$1 and onboarding_step=$2`, userID, step, next); err != nil {
		return "", err
	}
	return s.effectiveStep(ctx, q, userID)
}

// lockStep locks the user row and checks the saved step has reached step.
func lockStep(ctx context.Context, tx pgx.Tx, userID, step string) error {
	var current string
	if err := tx.QueryRow(ctx, `select onboarding_step from users where id=$1 for update`, userID).Scan(&current); err != nil {
		return err
	}
	if stepIndex(current) < stepIndex(step) {
		return wrongStep(current)
	}
	return nil
}

func stepResult(w http.ResponseWriter, step string) error {
	return httpx.OK(w, map[string]string{"onboardingStep": step})
}

func (s *svc) onboardingAge(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		BirthDate string `json:"birthDate"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	now := s.app.Now()
	birth, err := time.Parse("2006-01-02", in.BirthDate)
	if err != nil || birth.After(now) || birth.Year() < now.Year()-120 {
		return httpx.Validation("birthDate", "Enter your date of birth.")
	}
	ctx := r.Context()
	id := uid(r)
	underage := ageOn(birth, now) < adultAge
	var step string
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		var current string
		if err := tx.QueryRow(ctx, `select onboarding_step from users where id=$1 for update`, id).Scan(&current); err != nil {
			return err
		}
		if current != "age" {
			// The birth date locks after this step; only support can change it.
			return httpx.Conflict("age_locked", "Your date of birth can't be changed here. Contact support.")
		}
		if underage {
			// The account is closed for good: no retry with another date.
			if _, err := tx.Exec(ctx, `update users set birth_date=$2, status='underage', available_until=null, updated_at=now() where id=$1`, id, birth); err != nil {
				return err
			}
			return s.revokeSessions(ctx, tx, `true`, id)
		}
		if _, err := tx.Exec(ctx, `update users set birth_date=$2 where id=$1`, id, birth); err != nil {
			return err
		}
		step, err = s.advance(ctx, tx, id, "age", "rules")
		return err
	})
	if err != nil {
		return err
	}
	if underage {
		s.app.Hub.Kick(id)
		return errUnderage
	}
	return stepResult(w, step)
}

func (s *svc) onboardingRules(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		RulesVersion   string `json:"rulesVersion"`
		PrivacyConsent bool   `json:"privacyConsent"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if in.RulesVersion != RulesVersion {
		return httpx.Validation("rulesVersion", "The rules have changed. Read the latest version.")
	}
	if !in.PrivacyConsent {
		return httpx.Validation("privacyConsent", "ShyPy needs your consent to the privacy notice.")
	}
	ctx := r.Context()
	id := uid(r)
	var step string
	err := s.app.Tx(ctx, func(tx pgx.Tx) error {
		if err := lockStep(ctx, tx, id, "rules"); err != nil {
			return err
		}
		// Store the version accepted and the time (O5), and the separate privacy consent.
		if _, err := tx.Exec(ctx, `update users set rules_version=$2, rules_accepted_at=now() where id=$1`, id, RulesVersion); err != nil {
			return err
		}
		for _, key := range []string{"community_rules", "privacy_notice"} {
			if err := setConsent(ctx, tx, id, key, true); err != nil {
				return err
			}
		}
		var err error
		step, err = s.advance(ctx, tx, id, "rules", "profile")
		return err
	})
	if err != nil {
		return err
	}
	return stepResult(w, step)
}

func (s *svc) onboardingProfile(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Nickname string   `json:"nickname"`
		Gender   string   `json:"gender"`
		Avatar   avatarIn `json:"avatar"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	nick, err := s.cleanNickname(in.Nickname)
	if err != nil {
		return err
	}
	if !slices.Contains(genders, in.Gender) {
		return httpx.Validation("gender", "Choose one of the options.")
	}
	ctx := r.Context()
	id := uid(r)
	up := &update{}
	up.set("nickname", nick)
	up.set("gender", in.Gender)
	if err := s.applyAvatar(ctx, id, in.Avatar, up); err != nil {
		return err
	}
	var step string
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		if err := lockStep(ctx, tx, id, "profile"); err != nil {
			return err
		}
		if err := up.exec(ctx, tx, id); err != nil {
			return err
		}
		step, err = s.advance(ctx, tx, id, "profile", "interests")
		return err
	})
	if err != nil {
		return err
	}
	return stepResult(w, step)
}

func (s *svc) onboardingInterests(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Languages []core.Lang `json:"languages"`
		State     *string     `json:"state"`
		Interests []string    `json:"interests"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if err := validateLanguages(in.Languages, s.app.Cfg.Limits.LanguagesMax); err != nil {
		return err
	}
	if in.State != nil && *in.State == "" {
		in.State = nil
	}
	if in.State != nil && !validState(*in.State) {
		return httpx.Validation("state", "Unknown state.")
	}
	interests, err := s.cleanInterests(in.Interests)
	if err != nil {
		return err
	}
	langs, _ := json.Marshal(in.Languages)
	ctx := r.Context()
	id := uid(r)
	var step string
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		if err := lockStep(ctx, tx, id, "interests"); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `update users set languages=$2, state=$3, interests=$4 where id=$1`, id, langs, in.State, interests); err != nil {
			return err
		}
		step, err = s.advance(ctx, tx, id, "interests", "permissions")
		return err
	})
	if err != nil {
		return err
	}
	return stepResult(w, step)
}

func (s *svc) onboardingPermissions(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Notifications bool `json:"notifications"`
		Microphone    bool `json:"microphone"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	ctx := r.Context()
	id := uid(r)
	var step string
	err := s.app.Tx(ctx, func(tx pgx.Tx) error {
		if err := lockStep(ctx, tx, id, "permissions"); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `update users set perm_notifications=$2, perm_microphone=$3 where id=$1`, id, in.Notifications, in.Microphone); err != nil {
			return err
		}
		var err error
		step, err = s.advance(ctx, tx, id, "permissions", "done")
		return err
	})
	if err != nil {
		return err
	}
	return stepResult(w, step)
}
