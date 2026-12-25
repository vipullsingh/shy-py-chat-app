package safety

import (
	"context"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// Restriction matches Restriction in docs/api.md.
type Restriction struct {
	ID       string     `json:"id"`
	Level    string     `json:"level"`
	Features []string   `json:"features"`
	Rule     string     `json:"rule"`
	Reason   string     `json:"reason"`
	Content  *string    `json:"content"`
	StartsAt time.Time  `json:"startsAt"`
	EndsAt   *time.Time `json:"endsAt"`
	Appeal   appealView `json:"appeal"`
}

type appealView struct {
	Status    string     `json:"status"`
	Text      string     `json:"text,omitempty"`
	Reply     string     `json:"reply,omitempty"`
	DecidedAt *time.Time `json:"decidedAt,omitempty"`
}

const restrictionCols = `r.id, r.level, r.features, r.rule, r.reason, r.content, r.starts_at, r.ends_at,
	coalesce(ap.status, 'none'), coalesce(ap.body, ''), coalesce(ap.reply, ''), ap.decided_at`

const restrictionFrom = ` from restrictions r left join appeals ap on ap.restriction_id = r.id `

// severity orders levels so the most severe active restriction wins.
const severity = `case r.level when 'ban' then 4 when 'suspension' then 3 when 'limit' then 2 else 1 end`

func utcPtr(t *time.Time) *time.Time {
	if t == nil {
		return nil
	}
	u := t.UTC()
	return &u
}

// scanRestriction reads restrictionCols from row, followed by any extra columns.
func scanRestriction(row pgx.Row, extra ...any) (Restriction, error) {
	var x Restriction
	err := row.Scan(append([]any{&x.ID, &x.Level, &x.Features, &x.Rule, &x.Reason, &x.Content, &x.StartsAt, &x.EndsAt,
		&x.Appeal.Status, &x.Appeal.Text, &x.Appeal.Reply, &x.Appeal.DecidedAt}, extra...)...)
	if x.Features == nil {
		x.Features = []string{}
	}
	x.StartsAt, x.EndsAt, x.Appeal.DecidedAt = x.StartsAt.UTC(), utcPtr(x.EndsAt), utcPtr(x.Appeal.DecidedAt)
	return x, err
}

func (s *service) restrictionByID(ctx context.Context, q core.Querier, id string) (Restriction, error) {
	return scanRestriction(q.QueryRow(ctx, `select `+restrictionCols+restrictionFrom+`where r.id=$1`, id))
}

// getRestriction returns the most severe active restriction, or null.
func (s *service) getRestriction(w http.ResponseWriter, r *http.Request) error {
	x, err := scanRestriction(s.app.DB.QueryRow(r.Context(), `select `+restrictionCols+restrictionFrom+`
		where r.user_id=$1 and r.active and (r.ends_at is null or r.ends_at > now())
		order by `+severity+` desc, r.created_at desc limit 1`, httpx.UserID(r.Context())))
	if core.IsNoRows(err) {
		return httpx.OK(w, (*Restriction)(nil)) // JSON null
	}
	if err != nil {
		return err
	}
	return httpx.OK(w, x)
}

// getRestrictionByID opens one of my restrictions, including ended ones (the
// sticky moderation Activity links here).
func (s *service) getRestrictionByID(w http.ResponseWriter, r *http.Request) error {
	id, err := core.PathID(r, "id")
	if err != nil {
		return err
	}
	x, err := scanRestriction(s.app.DB.QueryRow(r.Context(), `select `+restrictionCols+restrictionFrom+`where r.id=$1 and r.user_id=$2`, id, httpx.UserID(r.Context())))
	if core.IsNoRows(err) {
		return httpx.ErrNotFound
	}
	if err != nil {
		return err
	}
	return httpx.OK(w, x)
}

// postAppeal files the one appeal allowed per action (R3).
func (s *service) postAppeal(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	uid := httpx.UserID(ctx)
	id, err := core.PathID(r, "id")
	if err != nil {
		return err
	}
	var in struct {
		Text string `json:"text"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	text := strings.TrimSpace(in.Text)
	if text == "" {
		return httpx.Validation("text", "Tell us why you're appealing.")
	}
	if utf8.RuneCountInString(text) > s.app.Cfg.Limits.AppealMax {
		return httpx.Validation("text", "Too long.")
	}
	var owner string
	err = s.app.DB.QueryRow(ctx, `select user_id from restrictions where id=$1`, id).Scan(&owner)
	if core.IsNoRows(err) || (err == nil && owner != uid) {
		return httpx.ErrNotFound
	}
	if err != nil {
		return err
	}
	tag, err := s.app.DB.Exec(ctx, `insert into appeals(restriction_id, user_id, body) values($1,$2,$3) on conflict (restriction_id) do nothing`, id, uid, text)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return httpx.Conflict("already_appealed", "You've already appealed this decision.")
	}
	x, err := s.restrictionByID(ctx, s.app.DB, id)
	if err != nil {
		return err
	}
	return httpx.OK(w, x)
}

// expireRestrictions deactivates restrictions whose end date has passed.
func (s *service) expireRestrictions(ctx context.Context) error {
	_, err := s.app.DB.Exec(ctx, `update restrictions set active=false where active and ends_at is not null and ends_at <= now()`)
	return err
}

// detectBanEvasion files a priority-1 system report when an active account
// uses a device (same model and push token) that belongs to a banned account
// (PRD §10 "Ban evasion"). A person decides; nothing is restricted automatically.
func (s *service) detectBanEvasion(ctx context.Context) error {
	_, err := s.app.DB.Exec(ctx, `insert into reports(reporter_id, target_type, target_id, target_user_id, reason, details, evidence, priority)
		select distinct on (d.user_id) null::uuid, 'profile', d.user_id::text, d.user_id, 'other',
			'Possible ban evasion: this account uses a device that belongs to a banned account.',
			jsonb_build_object('kind', 'ban_evasion', 'bannedUserId', b.user_id, 'model', d.model, 'platform', d.platform), 1
		from devices d
		join devices b on b.push_token = d.push_token and b.model = d.model and b.user_id <> d.user_id
		join users bu on bu.id = b.user_id and bu.status = 'banned'
		join users nu on nu.id = d.user_id and nu.status = 'active'
		where d.push_token is not null and d.push_token <> '' and d.model <> ''
		  and not exists(select 1 from reports r where r.target_user_id = d.user_id
		      and r.evidence->>'kind' = 'ban_evasion' and r.evidence->>'bannedUserId' = b.user_id::text)
		order by d.user_id, d.last_seen_at desc`)
	return err
}
