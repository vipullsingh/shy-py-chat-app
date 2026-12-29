package talk

import (
	"context"
	"fmt"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// Topic matches the Topic object in docs/api.md.
type Topic struct {
	ID              string         `json:"id"`
	Author          core.UserBrief `json:"author"`
	Text            string         `json:"text"`
	Language        string         `json:"language"`
	Category        string         `json:"category"`
	Audience        string         `json:"audience"`
	ClubID          *string        `json:"clubId"`
	CallsAllowed    bool           `json:"callsAllowed"`
	CommentsAllowed bool           `json:"commentsAllowed"`
	Promoted        bool           `json:"promoted"`
	PromoDesign     *string        `json:"promoDesign"`
	PromotedUntil   *time.Time     `json:"promotedUntil"`
	Status          string         `json:"status"`
	RejectReason    *string        `json:"rejectReason,omitempty"`
	CommentCount    int            `json:"commentCount"`
	LikeCount       int            `json:"likeCount"`
	LikedByMe       bool           `json:"likedByMe"`
	Mine            bool           `json:"mine"`
	WakeAt          *time.Time     `json:"wakeAt"`
	CreatedAt       time.Time      `json:"createdAt"`
	ExpiresAt       time.Time      `json:"expiresAt"`

	authorID string
}

// Every topic query selects these columns from this join. $1 is always the viewer.
const (
	topicCols = `t.id, t.author_id, t.body, t.language, t.category, t.audience, t.club_id, t.calls_allowed, t.comments_allowed,
		t.promoted_until, t.promo_design, t.status, t.reject_reason, t.comment_count, t.like_count, t.wake_at, t.created_at, t.expires_at,
		exists(select 1 from topic_likes l where l.topic_id = t.id and l.user_id = $1)`
	topicFrom = ` from topics t
		join users u on u.id = t.author_id
		left join user_settings s on s.user_id = t.author_id
		join users me on me.id = $1 `
)

// liveSQL is true for topics that belong in feeds and search right now.
const liveSQL = `(t.status = 'active' and t.expires_at > now()
	and (t.wake_at is null or t.wake_at <= now() or t.author_id = $1)
	and not exists(select 1 from topic_hides h where h.user_id = $1 and h.topic_id = t.id))`

// readableSQL is true for topics that can still be opened directly (closed ones stay readable).
const readableSQL = `(t.status in ('active','closed') or (t.author_id = $1 and t.status <> 'deleted'))`

// wakeOpenSQL is true while a "Wake me up" topic is due and nobody has answered it yet
// (an answer that never connected does not count).
const wakeOpenSQL = `(t.wake_at is not null and t.wake_at <= now() and t.status = 'active' and t.expires_at > now()
	and (t.wake_call_id is null or exists(select 1 from calls wc where wc.id = t.wake_call_id and wc.status = 'ended' and wc.connected_at is null)))`

// audienceSQL enforces who may see a topic: blocks, unavailable or suspended
// authors, the audience setting and the author's "topic states" privacy rule.
var audienceSQL = `(t.author_id = $1 or (
	u.status = 'active'
	and not exists(select 1 from restrictions r where r.user_id = t.author_id and r.active
		and (r.ends_at is null or r.ends_at > now()) and r.level in ('suspension','ban'))
	and ` + core.NotBlockedSQL("t.author_id", "$1") + `
	and (t.audience = 'everyone'
		or (t.audience = 'faves' and exists(select 1 from faves f where f.user_id = t.author_id and f.fave_id = $1))
		or (t.audience = 'club' and exists(select 1 from club_members m where m.club_id = t.club_id and m.user_id = $1 and m.status = 'member')))
	and (coalesce(s.privacy->'topicStates'->>'mode', 'all') = 'all'
		or (s.privacy->'topicStates'->>'mode' = 'include' and me.state is not null
			and jsonb_exists(coalesce(s.privacy->'topicStates'->'states', '[]'::jsonb), me.state))
		or (s.privacy->'topicStates'->>'mode' = 'exclude'
			and (me.state is null or not jsonb_exists(coalesce(s.privacy->'topicStates'->'states', '[]'::jsonb), me.state))))
))`

// queryTopics runs `select <topicCols> <topicFrom> <tail>`; args[0] must be the viewer ID.
// Topics whose author is unavailable are left out.
func (s *service) queryTopics(ctx context.Context, q core.Querier, tail string, args ...any) ([]Topic, error) {
	rows, err := q.Query(ctx, `select `+topicCols+topicFrom+tail, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	viewerID, _ := args[0].(string)
	now := s.app.Now()
	var list []Topic
	var authors []string
	for rows.Next() {
		var t Topic
		if err := rows.Scan(&t.ID, &t.authorID, &t.Text, &t.Language, &t.Category, &t.Audience, &t.ClubID, &t.CallsAllowed, &t.CommentsAllowed,
			&t.PromotedUntil, &t.PromoDesign, &t.Status, &t.RejectReason, &t.CommentCount, &t.LikeCount, &t.WakeAt, &t.CreatedAt, &t.ExpiresAt,
			&t.LikedByMe); err != nil {
			return nil, err
		}
		t.Mine = t.authorID == viewerID
		t.Promoted = t.PromotedUntil != nil && t.PromotedUntil.After(now)
		if t.Status == "active" && !t.ExpiresAt.After(now) {
			t.Status = "closed" // past its 24 hours: readable, but no longer live
		}
		list = append(list, t)
		authors = append(authors, t.authorID)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	rows.Close()
	briefs, err := s.app.Briefs(ctx, q, authors)
	if err != nil {
		return nil, err
	}
	out := list[:0]
	for _, t := range list {
		b, ok := briefs[t.authorID]
		if !ok {
			continue
		}
		t.Author = b
		out = append(out, t)
	}
	return out, nil
}

// topicFor loads one topic the viewer may open, or 404.
func (s *service) topicFor(ctx context.Context, q core.Querier, viewerID, id string) (Topic, error) {
	list, err := s.queryTopics(ctx, q, `where t.id = $2 and `+readableSQL+` and `+audienceSQL, viewerID, id)
	if err != nil {
		return Topic{}, err
	}
	if len(list) == 0 {
		return Topic{}, httpx.ErrNotFound
	}
	return list[0], nil
}

var (
	languageCodes = map[string]bool{"en": true, "hi": true, "ta": true, "te": true, "bn": true, "mr": true, "gu": true,
		"kn": true, "ml": true, "pa": true, "or": true, "ur": true, "as": true}
	reCategory = regexp.MustCompile(`^[a-z0-9_]{2,30}$`)
	reDesign   = regexp.MustCompile(`^[a-z0-9_-]{1,30}$`)
)

// topicQuota tells the composer how many of today's free topics are used, so
// the app never has to count them itself (H3).
func (s *service) topicQuota(w http.ResponseWriter, r *http.Request) error {
	ctx, me := r.Context(), uid(r)
	used, err := s.app.Used(ctx, s.app.DB, me, usageTopics)
	if err != nil {
		return err
	}
	left, err := s.app.Remaining(ctx, s.app.DB, me, usageTopics, s.app.Limits().FreeTopicsPerDay)
	if err != nil {
		return err
	}
	var limit *int
	if left != nil {
		n := s.app.Limits().FreeTopicsPerDay
		limit = &n
	}
	return httpx.OK(w, map[string]any{"used": used, "limit": limit, "remaining": left, "resetsAt": s.app.DayReset().UTC()})
}

func (s *service) createTopic(w http.ResponseWriter, r *http.Request) error {
	ctx, me := r.Context(), uid(r)
	var in struct {
		Text         string     `json:"text"`
		Language     string     `json:"language"`
		Category     string     `json:"category"`
		Audience     string     `json:"audience"`
		ClubID       *string    `json:"clubId"`
		CallsAllowed *bool      `json:"callsAllowed"`
		WakeAt       *time.Time `json:"wakeAt"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	lim := s.app.Limits()
	in.Text = strings.TrimSpace(in.Text)
	if !languageCodes[in.Language] {
		return httpx.Validation("language", "Choose a language.")
	}
	if !reCategory.MatchString(in.Category) {
		return httpx.Validation("category", "Choose a category.")
	}
	if in.Audience == "" {
		in.Audience = "everyone"
	}
	switch in.Audience {
	case "everyone", "faves":
		in.ClubID = nil
	case "club":
		if in.ClubID == nil || !core.IsUUID(*in.ClubID) {
			return httpx.Validation("clubId", "Choose a club.")
		}
	default:
		return httpx.Validation("audience", "Choose who can see this topic.")
	}
	ttl := time.Duration(lim.TopicTTLHours) * time.Hour
	now := s.app.Now()
	expires := now.Add(ttl)
	if in.WakeAt != nil {
		if !in.WakeAt.After(now) || in.WakeAt.After(now.Add(ttl)) {
			return httpx.Validation("wakeAt", "Pick a time in the next 24 hours.")
		}
		expires = in.WakeAt.Add(ttl)
	}
	if err := s.app.Require(ctx, s.app.DB, me, "posting"); err != nil {
		return err
	}
	if err := core.CheckText(in.Text, core.TextRule{Field: "text", Min: lim.TopicMin, Max: lim.TopicMax}); err != nil {
		return err
	}
	calls := in.CallsAllowed == nil || *in.CallsAllowed
	// Borderline text is posted "held": only the author sees it until a moderator releases it (H3).
	status := "active"
	if core.NeedsReview(in.Text) {
		status = "held"
	}

	var id string
	var closed []string
	err := s.app.Tx(ctx, func(tx pgx.Tx) error {
		if in.Audience == "club" {
			var member bool
			if err := tx.QueryRow(ctx, `select exists(select 1 from club_members m join clubs c on c.id = m.club_id
				where m.club_id = $1 and m.user_id = $2 and m.status = 'member' and c.status = 'active')`, *in.ClubID, me).Scan(&member); err != nil {
				return err
			}
			if !member {
				return httpx.Validation("clubId", "You're not a member of this club.")
			}
		}
		if err := s.app.Use(ctx, tx, me, usageTopics, lim.FreeTopicsPerDay, true, "You've posted your topics for today."); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `insert into topics(author_id, body, language, category, audience, club_id, calls_allowed, wake_at, expires_at, status)
			values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id`, me, in.Text, in.Language, in.Category, in.Audience, in.ClubID, calls, in.WakeAt, expires, status).Scan(&id); err != nil {
			return err
		}
		if status == "held" {
			// A system report puts the topic in the moderator queue. Dismissing it releases the topic.
			_, err := tx.Exec(ctx, `insert into reports(reporter_id, target_type, target_id, target_user_id, reason, details, evidence, priority)
				values(null, 'topic', $1::text, $2, 'other', 'Held by the automatic text check.', '{"kind":"held_topic"}', 2)`, id, me)
			return err
		}
		if calls {
			var err error
			closed, err = closeCallsOnOtherTopics(ctx, tx, me, id)
			return err
		}
		return nil
	})
	if err != nil {
		return err
	}
	s.requestsChanged(closed)
	if status == "held" {
		// Nothing is announced or scheduled until a moderator releases it.
	} else if in.WakeAt != nil {
		s.scheduleWake(id, in.WakeAt.Sub(now))
	} else if in.Audience == "everyone" {
		s.announceNewTopic()
	}
	t, err := s.topicFor(ctx, s.app.DB, me, id)
	if err != nil {
		return err
	}
	return httpx.OK(w, t)
}

// closeCallsOnOtherTopics keeps "one active topic with calls at a time": the
// author's other topics stop taking calls and their waiting requests expire.
// It returns the IDs of the requests it closed.
func closeCallsOnOtherTopics(ctx context.Context, tx pgx.Tx, author, keep string) ([]string, error) {
	old, err := collect(ctx, tx, `update topics set calls_allowed = false
		where author_id = $1 and id <> $2 and status = 'active' and calls_allowed returning id`, author, keep)
	if err != nil || len(old) == 0 {
		return nil, err
	}
	return expireTopicRequests(ctx, tx, old)
}

// expireTopicRequests closes the waiting requests attached to the given topics.
func expireTopicRequests(ctx context.Context, q core.Querier, topicIDs []string) ([]string, error) {
	return collect(ctx, q, `update talk_requests set status = 'expired', closed_at = now()
		where topic_id = any($1::uuid[]) and status = 'waiting' returning id`, topicIDs)
}

func (s *service) getTopic(w http.ResponseWriter, r *http.Request) error {
	id, err := core.PathID(r, "id")
	if err != nil {
		return err
	}
	t, err := s.topicFor(r.Context(), s.app.DB, uid(r), id)
	if err != nil {
		return err
	}
	return httpx.OK(w, t)
}

// ownTopic checks the caller is the author of a topic that still exists.
func (s *service) ownTopic(ctx context.Context, q core.Querier, me, id string) error {
	var author, status string
	err := q.QueryRow(ctx, `select author_id, status from topics where id = $1`, id).Scan(&author, &status)
	if core.IsNoRows(err) || (err == nil && status == "deleted") {
		return httpx.ErrNotFound
	}
	if err != nil {
		return err
	}
	if author != me {
		return httpx.ErrForbidden
	}
	return nil
}

func (s *service) patchTopic(w http.ResponseWriter, r *http.Request) error {
	ctx, me := r.Context(), uid(r)
	id, err := core.PathID(r, "id")
	if err != nil {
		return err
	}
	var in struct {
		CallsAllowed    *bool   `json:"callsAllowed"`
		CommentsAllowed *bool   `json:"commentsAllowed"`
		Status          *string `json:"status"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if in.Status != nil && *in.Status != "closed" {
		return httpx.Validation("status", "A topic can only be closed.")
	}
	var closed []string
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		if err := s.ownTopic(ctx, tx, me, id); err != nil {
			return err
		}
		if in.CommentsAllowed != nil {
			if _, err := tx.Exec(ctx, `update topics set comments_allowed = $2 where id = $1`, id, *in.CommentsAllowed); err != nil {
				return err
			}
		}
		closing := in.Status != nil
		if closing {
			if _, err := tx.Exec(ctx, `update topics set status = 'closed', calls_allowed = false where id = $1 and status = 'active'`, id); err != nil {
				return err
			}
		}
		switch {
		case closing || (in.CallsAllowed != nil && !*in.CallsAllowed):
			if _, err := tx.Exec(ctx, `update topics set calls_allowed = false where id = $1`, id); err != nil {
				return err
			}
			var err error
			closed, err = expireTopicRequests(ctx, tx, []string{id})
			return err
		case in.CallsAllowed != nil:
			tag, err := tx.Exec(ctx, `update topics set calls_allowed = true where id = $1 and status = 'active' and expires_at > now()`, id)
			if err != nil {
				return err
			}
			if tag.RowsAffected() == 0 {
				return httpx.Conflict("topic_closed", "This topic is closed.")
			}
			closed, err = closeCallsOnOtherTopics(ctx, tx, me, id)
			return err
		}
		return nil
	})
	if err != nil {
		return err
	}
	s.requestsChanged(closed)
	t, err := s.topicFor(ctx, s.app.DB, me, id)
	if err != nil {
		return err
	}
	return httpx.OK(w, t)
}

func (s *service) deleteTopic(w http.ResponseWriter, r *http.Request) error {
	ctx, me := r.Context(), uid(r)
	id, err := core.PathID(r, "id")
	if err != nil {
		return err
	}
	var closed []string
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		if err := s.ownTopic(ctx, tx, me, id); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `update topics set status = 'deleted', calls_allowed = false where id = $1`, id); err != nil {
			return err
		}
		var err error
		closed, err = expireTopicRequests(ctx, tx, []string{id})
		return err
	})
	if err != nil {
		return err
	}
	s.requestsChanged(closed)
	return httpx.NoContent(w)
}

type likeState struct {
	LikeCount int  `json:"likeCount"`
	LikedByMe bool `json:"likedByMe"`
}

func (s *service) likeTopic(on bool) httpx.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) error {
		ctx, me := r.Context(), uid(r)
		id, err := core.PathID(r, "id")
		if err != nil {
			return err
		}
		t, err := s.topicFor(ctx, s.app.DB, me, id)
		if err != nil {
			return err
		}
		out := likeState{LikedByMe: on}
		changed := false
		err = s.app.Tx(ctx, func(tx pgx.Tx) error {
			var tag interface{ RowsAffected() int64 }
			var err error
			if on {
				tag, err = tx.Exec(ctx, `insert into topic_likes(topic_id, user_id) values($1,$2) on conflict do nothing`, id, me)
			} else {
				tag, err = tx.Exec(ctx, `delete from topic_likes where topic_id = $1 and user_id = $2`, id, me)
			}
			if err != nil {
				return err
			}
			delta := 0
			if tag.RowsAffected() > 0 {
				changed = true
				delta = 1
				if !on {
					delta = -1
				}
			}
			return tx.QueryRow(ctx, `update topics set like_count = greatest(like_count + $2, 0) where id = $1 returning like_count`, id, delta).Scan(&out.LikeCount)
		})
		if err != nil {
			return err
		}
		if on && changed && !t.Mine {
			author := t.Author.ID
			s.app.Go(func(ctx context.Context) {
				nick := s.nickname(ctx, me)
				s.app.Notify(ctx, core.Notice{UserID: author, Kind: "like", ActorID: me, Text: nick + " liked your topic", TextHI: nick + " को आपका टॉपिक पसंद आया",
					Many: func(others int) (string, string) {
						return fmt.Sprintf("%s and %s liked your topic", nick, othersEN(others)), fmt.Sprintf("%s और %d अन्य लोगों को आपका टॉपिक पसंद आया", nick, others)
					},
					Target: &core.Target{Type: "topic", ID: id}, GroupKey: "like:topic:" + id, PrefKey: "comments"})
			})
		}
		return httpx.OK(w, out)
	}
}

func (s *service) nickname(ctx context.Context, id string) string {
	var n string
	if err := s.app.DB.QueryRow(ctx, `select nickname from users where id = $1`, id).Scan(&n); err != nil || n == "" {
		return "Someone"
	}
	return n
}

func (s *service) hideTopic(w http.ResponseWriter, r *http.Request) error {
	ctx, me := r.Context(), uid(r)
	id, err := core.PathID(r, "id")
	if err != nil {
		return err
	}
	if _, err := s.topicFor(ctx, s.app.DB, me, id); err != nil {
		return err
	}
	if _, err := s.app.DB.Exec(ctx, `insert into topic_hides(user_id, topic_id) values($1,$2) on conflict do nothing`, me, id); err != nil {
		return err
	}
	return httpx.NoContent(w)
}

func (s *service) promoteTopic(w http.ResponseWriter, r *http.Request) error {
	ctx, me := r.Context(), uid(r)
	id, err := core.PathID(r, "id")
	if err != nil {
		return err
	}
	var in struct {
		Hours  int    `json:"hours"`
		Design string `json:"design"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if !s.app.Cfg.Features.Money {
		return httpx.Err(http.StatusForbidden, "feature_off", "This isn't available yet.")
	}
	cost := -1
	for _, o := range s.app.Prices().Promote {
		if o.Hours == in.Hours {
			cost = o.Coins
		}
	}
	if cost < 0 {
		return httpx.Validation("hours", "Choose one of the offered durations.")
	}
	if in.Design == "" {
		in.Design = "classic"
	}
	if !reDesign.MatchString(in.Design) {
		return httpx.Validation("design", "Choose a card design.")
	}
	// Spending coins is never done without an idempotency key: a retry must not charge twice.
	idem := strings.TrimSpace(r.Header.Get("Idempotency-Key"))
	if idem == "" || len(idem) > maxIdemKeyLen {
		return httpx.Validation("idempotencyKey", "Send an Idempotency-Key header with this request.")
	}
	idem = "promote:" + id + ":" + idem
	var balance int
	var replayed bool
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		if err := s.ownTopic(ctx, tx, me, id); err != nil {
			return err
		}
		var live bool
		if err := tx.QueryRow(ctx, `select status = 'active' and expires_at > now() from topics where id = $1 for update`, id).Scan(&live); err != nil {
			return err
		}
		// A retry of a promotion that already went through must not trip the spending limit.
		var done bool
		if err := tx.QueryRow(ctx, `select exists(select 1 from coin_ledger where user_id = $1 and idem_key = $2)`, me, idem).Scan(&done); err != nil {
			return err
		}
		if !done {
			if !live {
				return httpx.Conflict("topic_closed", "This topic is closed.")
			}
			if err := s.app.CheckSpend(ctx, tx, me, cost); err != nil {
				return err
			}
		}
		var err error
		balance, replayed, err = s.app.MoveCoins(ctx, tx, core.CoinMove{UserID: me, Amount: -cost, Reason: "promote",
			Note: "Promoted a topic", Reference: id, IdemKey: idem})
		if err != nil || replayed {
			return err
		}
		// A promotion that starts now (not an extension of a running one) starts a new delivery count.
		_, err = tx.Exec(ctx, `update topics set
				promo_shown = case when promoted_until > now() then promo_shown else 0 end,
				promo_started_at = case when promoted_until > now() then coalesce(promo_started_at, now()) else now() end,
				promo_settled_at = null,
				promoted_until = greatest(coalesce(promoted_until, now()), now()) + make_interval(hours => $2),
				promo_design = $3,
				expires_at = greatest(expires_at, greatest(coalesce(promoted_until, now()), now()) + make_interval(hours => $2))
			where id = $1`, id, in.Hours, in.Design)
		return err
	})
	if err != nil {
		return err
	}
	if !replayed {
		s.app.CoinsChanged(me, balance)
	}
	t, err := s.topicFor(ctx, s.app.DB, me, id)
	if err != nil {
		return err
	}
	return httpx.OK(w, map[string]any{"topic": t, "balance": balance})
}
