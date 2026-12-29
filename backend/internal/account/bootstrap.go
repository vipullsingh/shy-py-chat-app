package account

import (
	"context"
	"net/http"
	"time"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// Appeal and Restriction match the Restriction object in docs/api.md.
type Appeal struct {
	Status    string     `json:"status"`
	Text      *string    `json:"text,omitempty"`
	Reply     *string    `json:"reply,omitempty"`
	DecidedAt *time.Time `json:"decidedAt,omitempty"`
}

type Restriction struct {
	ID       string     `json:"id"`
	Level    string     `json:"level"`
	Features []string   `json:"features"`
	Rule     string     `json:"rule"`
	Reason   string     `json:"reason"`
	Content  *string    `json:"content"`
	StartsAt time.Time  `json:"startsAt"`
	EndsAt   *time.Time `json:"endsAt"`
	Appeal   Appeal     `json:"appeal"`
}

// activeRestriction returns the most severe restriction in force, or nil.
func (s *svc) activeRestriction(ctx context.Context, userID string) (*Restriction, error) {
	var r Restriction
	err := s.app.DB.QueryRow(ctx, `select r.id, r.level, r.features, r.rule, r.reason, r.content, r.starts_at, r.ends_at,
			coalesce(ap.status, 'none'), ap.body, ap.reply, ap.decided_at
		from restrictions r left join appeals ap on ap.restriction_id = r.id
		where r.user_id = $1 and r.active and (r.ends_at is null or r.ends_at > now())
		order by array_position(array['warning','limit','suspension','ban'], r.level) desc nulls last, r.created_at desc limit 1`, userID).
		Scan(&r.ID, &r.Level, &r.Features, &r.Rule, &r.Reason, &r.Content, &r.StartsAt, &r.EndsAt,
			&r.Appeal.Status, &r.Appeal.Text, &r.Appeal.Reply, &r.Appeal.DecidedAt)
	if core.IsNoRows(err) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if r.Features == nil {
		r.Features = []string{}
	}
	return &r, nil
}

// bootstrap is the one call the app makes on launch (O1) to decide where to go.
func (s *svc) bootstrap(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	id := uid(r)
	cfg, prices := s.app.Cfg, s.app.Prices()
	step, err := s.effectiveStep(ctx, s.app.DB, id)
	if err != nil {
		return err
	}
	// There is no profile to show until O6 is done.
	var me *Me
	var saved string
	if err := s.app.DB.QueryRow(ctx, `select onboarding_step from users where id=$1`, id).Scan(&saved); err != nil {
		return err
	}
	if stepIndex(saved) > stepIndex("profile") {
		if me, err = s.me(ctx, id); err != nil {
			return err
		}
	}
	restriction, err := s.activeRestriction(ctx, id)
	if err != nil {
		return err
	}
	badges, err := s.app.Badges(ctx, id)
	if err != nil {
		return err
	}
	del, err := s.pendingDeletion(ctx, id)
	if err != nil {
		return err
	}
	return httpx.OK(w, map[string]any{
		"me":             me,
		"onboardingStep": step,
		"config": map[string]any{
			"limits":      s.app.Limits(),
			"promote":     prices.Promote,
			"plusPlans":   prices.Plus,
			"coinPacks":   prices.Coins,
			"spendLimits": prices.SpendLimits,
			"features":    cfg.Features,
		},
		"restriction":  restriction,
		"rulesVersion": RulesVersion,
		"badges":       badges,
		"deletion":     del,
	})
}
