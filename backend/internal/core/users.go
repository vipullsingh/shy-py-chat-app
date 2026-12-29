package core

import (
	"context"
	"encoding/json"
	"net/http"
	"time"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// Avatar matches UserBrief.avatar in docs/api.md.
type Avatar struct {
	Kind   string  `json:"kind"`
	URL    *string `json:"url"`
	Key    *string `json:"key"`
	Status string  `json:"status"`
}

// UserBrief is the summary of a person shown on cards, rows and requests.
type UserBrief struct {
	ID        string   `json:"id"`
	Nickname  string   `json:"nickname"`
	Avatar    Avatar   `json:"avatar"`
	Rating    *float64 `json:"rating"`
	Plus      bool     `json:"plus"`
	Online    bool     `json:"online"`
	Available bool     `json:"available"`
	InCall    bool     `json:"inCall"`
	State     *string  `json:"state"`
}

// Lang is a spoken language with a level.
type Lang struct {
	Code  string `json:"code"`
	Level string `json:"level"`
}

// Privacy is the P7 settings document stored in user_settings.privacy.
type Privacy struct {
	WhoCanTalk      string      `json:"whoCanTalk"`    // everyone | faves | none
	WhoCanMessage   string      `json:"whoCanMessage"` // everyone | called | none
	WhoCanRing      string      `json:"whoCanRing"`    // faves | none
	TopicStates     TopicStates `json:"topicStates"`
	ShowOnline      bool        `json:"showOnline"`
	ShowAge         bool        `json:"showAge"`
	ShowGender      bool        `json:"showGender"`
	ShowState       bool        `json:"showState"`
	ShowCallCount   bool        `json:"showCallCount"`
	ReadReceipts    bool        `json:"readReceipts"`
	AppearInSearch  bool        `json:"appearInSearch"`
	PrivateBrowsing bool        `json:"privateBrowsing"`
	AcceptGifts     bool        `json:"acceptGifts"`
}
type TopicStates struct {
	Mode   string   `json:"mode"` // all | include | exclude
	States []string `json:"states"`
}

// DefaultPrivacy returns the PRD defaults (P7 table). Location sharing is off by default.
func DefaultPrivacy() Privacy {
	return Privacy{WhoCanTalk: "everyone", WhoCanMessage: "everyone", WhoCanRing: "none",
		TopicStates: TopicStates{Mode: "all", States: []string{}},
		ShowOnline:  true, ShowAge: true, ShowGender: false, ShowState: false, ShowCallCount: true,
		ReadReceipts: true, AppearInSearch: true, PrivateBrowsing: false, AcceptGifts: true}
}

// Privacy loads a user's privacy settings merged over the defaults.
func (a *App) Privacy(ctx context.Context, q Querier, userID string) (Privacy, error) {
	p := DefaultPrivacy()
	var raw []byte
	err := q.QueryRow(ctx, `select privacy from user_settings where user_id=$1`, userID).Scan(&raw)
	if err != nil && !IsNoRows(err) {
		return p, err
	}
	if len(raw) > 0 {
		_ = json.Unmarshal(raw, &p)
	}
	if p.TopicStates.States == nil {
		p.TopicStates.States = []string{}
	}
	return p, nil
}

const briefSQL = `
select u.id, u.nickname, u.avatar_kind, u.avatar_url, u.avatar_key, u.avatar_status,
       case when u.rating_count >= $2 then u.rating_avg::float8 end,
       u.plan_tier = 'plus',
       coalesce(u.available_until > now(), false),
       exists(select 1 from calls c where c.status <> 'ended' and (c.user_a = u.id or c.user_b = u.id)),
       case when coalesce((s.privacy->>'showState')::boolean, false) then u.state end,
       coalesce((s.privacy->>'showOnline')::boolean, true),
       u.status
from users u left join user_settings s on s.user_id = u.id
where u.id = any($1::uuid[])`

// Briefs loads summaries for the given user IDs. Users who are deleted, banned,
// on a break or under age are left out, so callers render "Unavailable user".
func (a *App) Briefs(ctx context.Context, q Querier, ids []string) (map[string]UserBrief, error) {
	out := make(map[string]UserBrief, len(ids))
	if len(ids) == 0 {
		return out, nil
	}
	rows, err := q.Query(ctx, briefSQL, ids, a.Limits().RatingMinCount)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var b UserBrief
		var showOnline bool
		var status string
		if err := rows.Scan(&b.ID, &b.Nickname, &b.Avatar.Kind, &b.Avatar.URL, &b.Avatar.Key, &b.Avatar.Status,
			&b.Rating, &b.Plus, &b.Available, &b.InCall, &b.State, &showOnline, &status); err != nil {
			return nil, err
		}
		if status != "active" {
			continue
		}
		if b.Avatar.Kind == "photo" && b.Avatar.Status != "ok" {
			// A photo that is in review or rejected is shown to nobody but its owner (who sees it in Me).
			b.Avatar = Avatar{Kind: "illustration", Key: b.Avatar.Key, Status: "ok"}
		}
		b.Online = showOnline && a.Hub.Online(b.ID)
		out[b.ID] = b
	}
	return out, rows.Err()
}

// Brief loads one summary; ok is false when the user is unavailable.
func (a *App) Brief(ctx context.Context, q Querier, id string) (UserBrief, bool, error) {
	m, err := a.Briefs(ctx, q, []string{id})
	if err != nil {
		return UserBrief{}, false, err
	}
	b, ok := m[id]
	return b, ok, nil
}

// BriefPtr returns a pointer from a Briefs map, or nil ("Unavailable user").
func BriefPtr(m map[string]UserBrief, id string) *UserBrief {
	if b, ok := m[id]; ok {
		return &b
	}
	return nil
}

// Blocked reports whether either user has blocked the other.
func (a *App) Blocked(ctx context.Context, q Querier, x, y string) (bool, error) {
	var b bool
	err := q.QueryRow(ctx, `select exists(select 1 from blocks where (user_id=$1 and blocked_id=$2) or (user_id=$2 and blocked_id=$1))`, x, y).Scan(&b)
	return b, err
}

// NotBlockedSQL is a reusable SQL fragment that is true when the viewer and the
// user in userCol have not blocked each other, e.g.
// NotBlockedSQL("t.author_id", "$1").
func NotBlockedSQL(userCol, viewerParam string) string {
	return `not exists(select 1 from blocks bl where (bl.user_id=` + viewerParam + ` and bl.blocked_id=` + userCol + `) or (bl.user_id=` + userCol + ` and bl.blocked_id=` + viewerParam + `))`
}

// IsFave reports whether owner has target in their Faves.
func (a *App) IsFave(ctx context.Context, q Querier, owner, target string) (bool, error) {
	var b bool
	err := q.QueryRow(ctx, `select exists(select 1 from faves where user_id=$1 and fave_id=$2)`, owner, target).Scan(&b)
	return b, err
}

// IsPlus reports whether the user has an active ShyPy Plus plan.
func (a *App) IsPlus(ctx context.Context, q Querier, userID string) (bool, error) {
	var b bool
	err := q.QueryRow(ctx, `select plan_tier='plus' from users where id=$1`, userID).Scan(&b)
	return b, err
}

// HaveCalled reports whether two users ever had a connected call.
func (a *App) HaveCalled(ctx context.Context, q Querier, x, y string) (bool, error) {
	var b bool
	err := q.QueryRow(ctx, `select exists(select 1 from calls where connected_at is not null and ((user_a=$1 and user_b=$2) or (user_a=$2 and user_b=$1)))`, x, y).Scan(&b)
	return b, err
}

// ---------- restrictions ----------

// Require returns a `restricted` error when the user has an active restriction
// covering feature ("calls" | "posting" | "messages"), or is suspended or banned.
func (a *App) Require(ctx context.Context, q Querier, userID, feature string) error {
	var id, level, rule string
	var endsAt *time.Time
	err := q.QueryRow(ctx, `select id, level, rule, ends_at from restrictions
		where user_id=$1 and active and (ends_at is null or ends_at > now())
		  and (level in ('suspension','ban') or (level='limit' and $2 = any(features)))
		order by created_at desc limit 1`, userID, feature).Scan(&id, &level, &rule, &endsAt)
	if IsNoRows(err) {
		return nil
	}
	if err != nil {
		return err
	}
	return httpx.ErrD(http.StatusForbidden, "restricted", "Your account is restricted.", map[string]any{"id": id, "level": level, "rule": rule, "endsAt": endsAt, "feature": feature})
}

// ---------- daily limits ----------

// DayReset returns the next midnight in India (limits reset on the IST day).
func (a *App) DayReset() time.Time {
	now := a.Now().In(ist)
	return time.Date(now.Year(), now.Month(), now.Day()+1, 0, 0, 0, 0, ist)
}

var ist = time.FixedZone("IST", 5*3600+1800)

// Today is the current IST date (the key for usage counters).
func (a *App) Today() string { return a.Now().In(ist).Format("2006-01-02") }

// Used returns today's count for a usage key.
func (a *App) Used(ctx context.Context, q Querier, userID, key string) (int, error) {
	var n int
	err := q.QueryRow(ctx, `select count from usage_counters where user_id=$1 and key=$2 and day=$3`, userID, key, a.Today()).Scan(&n)
	if IsNoRows(err) {
		return 0, nil
	}
	return n, err
}

// Use atomically increments today's counter for key when it is below limit.
// It returns a limit_reached error otherwise. Plus members and limit <= 0 skip
// the check when free is true (free = "this is a free-tier limit that Plus removes").
// When Features.Limits is off, free-tier limits are not enforced at all.
func (a *App) Use(ctx context.Context, q Querier, userID, key string, limit int, free bool, message string) error {
	if free {
		if !a.Cfg.Features.Limits {
			return nil
		}
		plus, err := a.IsPlus(ctx, q, userID)
		if err != nil {
			return err
		}
		if plus {
			return nil
		}
	}
	tag, err := q.Exec(ctx, `insert into usage_counters(user_id, key, day, count) values($1,$2,$3,1)
		on conflict (user_id, key, day) do update set count = usage_counters.count + 1 where usage_counters.count < $4`, userID, key, a.Today(), limit)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 || limit <= 0 {
		return httpx.LimitReached(message, limit, a.DayReset(), free)
	}
	return nil
}

// Remaining returns how many uses of a free-tier limit are left today, or nil when unlimited.
func (a *App) Remaining(ctx context.Context, q Querier, userID, key string, limit int) (*int, error) {
	if !a.Cfg.Features.Limits {
		return nil, nil
	}
	plus, err := a.IsPlus(ctx, q, userID)
	if err != nil || plus {
		return nil, err
	}
	used, err := a.Used(ctx, q, userID, key)
	if err != nil {
		return nil, err
	}
	left := max(limit-used, 0)
	return &left, nil
}

// UserLanguage is the person's app language ("en" or "hi"), for text the server writes for them.
func (a *App) UserLanguage(ctx context.Context, userID string) string {
	lang := "en"
	_ = a.DB.QueryRow(ctx, `select coalesce(app->>'language', 'en') from user_settings where user_id=$1`, userID).Scan(&lang)
	return lang
}
