package core

import (
	"context"
	"encoding/json"
	"log/slog"
	"time"
)

// Activity matches the Activity object in docs/api.md.
type Activity struct {
	ID         string      `json:"id"`
	Kind       string      `json:"kind"`
	Actors     []UserBrief `json:"actors"`
	ActorCount int         `json:"actorCount"`
	Text       string      `json:"text"`
	Target     *Target     `json:"target"`
	Read       bool        `json:"read"`
	Sticky     bool        `json:"sticky"`
	CreatedAt  time.Time   `json:"createdAt"`
}
type Target struct {
	Type string `json:"type"`
	ID   string `json:"id"`
}

// Notice describes something to tell a user about.
type Notice struct {
	UserID  string
	Kind    string // comment | reply | like | fave | gift | club_invite | club_role | room_live | moderation | report_update
	ActorID string // optional
	Text    string // shown in the Activity list and as the push body
	TextHI  string // the same line in Hindi, used when the person's app language is Hindi
	// Many, when set, words a grouped notice once more than one person is in it
	// ("Asha and 2 others liked your topic"); it returns English and Hindi.
	Many   func(others int) (en, hi string)
	Target *Target // what tapping opens
	// GroupKey merges repeated notices (e.g. likes on one topic) into one Activity row.
	GroupKey string
	Sticky   bool   // moderation notices cannot be dismissed until opened
	PrefKey  string // P8 switch that gates the push: comments | favesTopic | favesAvailable | clubRooms | clubMentions | gifts | offers
	NoPush   bool
}

// Notify stores an Activity item, sends it over the WebSocket, and pushes it
// when the user's notification settings allow. It never fails the caller:
// errors are logged, because notifying is a side effect of the main action.
func (a *App) Notify(ctx context.Context, n Notice) {
	if n.ActorID != "" && n.ActorID == n.UserID {
		return
	}
	if n.ActorID != "" {
		if blocked, err := a.Blocked(ctx, a.DB, n.UserID, n.ActorID); err != nil || blocked {
			return
		}
	}
	hindi := (n.TextHI != "" || n.Many != nil) && a.UserLanguage(ctx, n.UserID) == "hi"
	if hindi && n.TextHI != "" {
		n.Text = n.TextHI
	}
	var id string
	var created time.Time
	var actorIDs []string
	var count int
	var targetType, targetID *string
	if n.Target != nil {
		targetType, targetID = &n.Target.Type, &n.Target.ID
	}
	actors := []string{}
	if n.ActorID != "" {
		actors = append(actors, n.ActorID)
	}
	var err error
	grouped := n.GroupKey != "" && n.ActorID != ""
	if grouped {
		// Merge into an unread row with the same group key from the last day.
		err = a.DB.QueryRow(ctx, `update activity set
				actor_ids = (case when $3::uuid = any(actor_ids) then actor_ids else array_prepend($3::uuid, actor_ids[1:2]) end),
				actor_count = actor_count + (case when $3::uuid = any(actor_ids) then 0 else 1 end),
				body = $4, created_at = now()
			where id = (select id from activity where user_id=$1 and group_key=$2 and not read and created_at > now() - interval '1 day' order by created_at desc limit 1)
			returning id, created_at, actor_ids::text[], actor_count`, n.UserID, n.GroupKey, n.ActorID, n.Text).Scan(&id, &created, &actorIDs, &count)
	}
	if !grouped || IsNoRows(err) {
		var gk *string
		if n.GroupKey != "" {
			gk = &n.GroupKey
		}
		err = a.DB.QueryRow(ctx, `insert into activity(user_id, kind, actor_ids, actor_count, body, target_type, target_id, group_key, sticky)
			values($1,$2,$3::uuid[],$4,$5,$6,$7,$8,$9) returning id, created_at, actor_ids::text[], actor_count`,
			n.UserID, n.Kind, actors, len(actors), n.Text, targetType, targetID, gk, n.Sticky).Scan(&id, &created, &actorIDs, &count)
	}
	if err != nil {
		slog.Error("notify", "kind", n.Kind, "err", err)
		return
	}
	if n.Many != nil && count > 1 {
		en, hi := n.Many(count - 1)
		if n.Text = en; hindi {
			n.Text = hi
		}
		if _, err := a.DB.Exec(ctx, `update activity set body=$2 where id=$1`, id, n.Text); err != nil {
			slog.Error("notify", "kind", n.Kind, "err", err)
		}
	}
	briefs, _ := a.Briefs(ctx, a.DB, actorIDs)
	item := Activity{ID: id, Kind: n.Kind, Actors: []UserBrief{}, ActorCount: count, Text: n.Text, Target: n.Target, Sticky: n.Sticky, CreatedAt: created}
	for _, aid := range actorIDs {
		if b, ok := briefs[aid]; ok {
			item.Actors = append(item.Actors, b)
		}
	}
	a.Hub.Send(n.UserID, "activity.new", item)
	if !n.NoPush {
		a.PushIfAllowed(ctx, n.UserID, n.PrefKey, "ShyPy", n.Text, map[string]string{"kind": n.Kind})
	}
}

// PushIfAllowed sends a push when the user is not connected, the P8 switch
// prefKey is on ("" = always, for safety and account notices), and quiet hours
// allow it. Offers are off until the user opts in.
func (a *App) PushIfAllowed(ctx context.Context, userID, prefKey, title, body string, data map[string]string) {
	if a.Hub.Online(userID) {
		return
	}
	if prefKey != "" {
		var raw []byte
		if err := a.DB.QueryRow(ctx, `select notifications from user_settings where user_id=$1`, userID).Scan(&raw); err != nil && !IsNoRows(err) {
			return
		}
		prefs := map[string]any{}
		_ = json.Unmarshal(raw, &prefs)
		on, set := prefs[prefKey].(bool)
		if (set && !on) || (!set && prefKey == "offers") {
			return
		}
		if qh, ok := prefs["quietHours"].(map[string]any); ok && inQuietHours(qh, a.Now()) {
			return
		}
		// At most N pushes a day, not counting talk requests and messages.
		if prefKey != "talkRequests" && prefKey != "messages" && prefKey != "messageRequests" {
			if err := a.Use(ctx, a.DB, userID, "push", a.Cfg.Limits.PushPerDay, false, ""); err != nil {
				return
			}
		}
	}
	a.Push(ctx, userID, title, body, data)
}

func inQuietHours(qh map[string]any, now time.Time) bool {
	if on, _ := qh["enabled"].(bool); !on {
		return false
	}
	loc := ist
	if tz, _ := qh["tz"].(string); tz != "" {
		if l, err := time.LoadLocation(tz); err == nil {
			loc = l
		}
	}
	start, _ := qh["start"].(string)
	end, _ := qh["end"].(string)
	cur := now.In(loc).Format("15:04")
	if start == "" || end == "" || start == end {
		return false
	}
	if start < end {
		return cur >= start && cur < end
	}
	return cur >= start || cur < end // window crosses midnight
}

// Badges is the tab-bar badge state (PRD §2 "Tab bar").
type Badges struct {
	Home    bool `json:"home"`
	Clubs   bool `json:"clubs"`
	Chats   int  `json:"chats"`
	Profile bool `json:"profile"`
}

// Badges computes the tab badges for a user.
func (a *App) Badges(ctx context.Context, userID string) (Badges, error) {
	var b Badges
	err := a.DB.QueryRow(ctx, `select
		exists(select 1 from rooms r join club_members m on m.club_id = r.club_id and m.user_id = $1 and m.status = 'member' where r.status = 'live'),
		coalesce((select sum(unread) from conversation_state where user_id = $1 and deleted_at is null), 0)::int
		  + (select count(*) from talk_requests where to_id = $1 and status = 'waiting' and expires_at > now())::int,
		exists(select 1 from activity where user_id = $1 and not read and kind in ('fave','gift'))
		  or exists(select 1 from visits v where v.user_id = $1 and v.last_at > now() - interval '1 day')`, userID).Scan(&b.Clubs, &b.Chats, &b.Profile)
	return b, err
}

// SendBadges pushes fresh badges to the user's open connections.
func (a *App) SendBadges(ctx context.Context, userID string) {
	if !a.Hub.Online(userID) {
		return
	}
	if b, err := a.Badges(ctx, userID); err == nil {
		a.Hub.Send(userID, "badges", b)
	}
}
