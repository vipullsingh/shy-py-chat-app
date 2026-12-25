package talk

import (
	"context"
	"encoding/json"
	"net/http"
	"time"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// card is a Carousel card: UserProfile (docs/api.md) plus the person's current topic.
type card struct {
	core.UserBrief
	Bio             string       `json:"bio"`
	Age             *int         `json:"age"`
	Gender          *string      `json:"gender"`
	Languages       []core.Lang  `json:"languages"`
	Interests       []string     `json:"interests"`
	CallCount       *int         `json:"callCount"`
	RatingCount     int          `json:"ratingCount"`
	Photos          []cardPhoto  `json:"photos"`
	Compliments     []compliment `json:"compliments"`
	Gifts           []struct{}   `json:"gifts"`
	SharedInterests []string     `json:"sharedInterests"`
	SharedClubs     []struct{}   `json:"sharedClubs"`
	Relation        relation     `json:"relation"`
	Accepting       bool         `json:"acceptingRequests"`
	PrivateProfile  bool         `json:"privateProfile"`
	Topic           *topicRef    `json:"topic"`
}
type cardPhoto struct {
	ID     string `json:"id"`
	URL    string `json:"url"`
	Status string `json:"status"`
}
type compliment struct {
	Tag   string `json:"tag"`
	Count int    `json:"count"`
}
type relation struct {
	IsFave         bool    `json:"isFave"`
	FavedMe        bool    `json:"favedMe"`
	BlockedByMe    bool    `json:"blockedByMe"`
	CanTalk        bool    `json:"canTalk"`
	CanMessage     bool    `json:"canMessage"`
	ConversationID *string `json:"conversationId"`
}

// cards builds Carousel cards for ids, in that order. People who are unavailable are left out.
func (s *service) cards(ctx context.Context, v viewer, ids []string) ([]card, error) {
	out := []card{}
	if len(ids) == 0 {
		return out, nil
	}
	briefs, err := s.app.Briefs(ctx, s.app.DB, ids)
	if err != nil {
		return nil, err
	}
	rows, err := s.app.DB.Query(ctx, `select u.id, u.bio, extract(year from age(u.birth_date))::int, u.gender, u.languages, u.interests,
			u.call_count, u.rating_count, coalesce(st.privacy, '{}'::jsonb),
			exists(select 1 from faves f where f.user_id = $1 and f.fave_id = u.id),
			exists(select 1 from faves f where f.user_id = u.id and f.fave_id = $1),
			(select cv.id::text from conversations cv where cv.status = 'active'
				and ((cv.user_a = $1 and cv.user_b = u.id) or (cv.user_a = u.id and cv.user_b = $1)) limit 1)
		from users u left join user_settings st on st.user_id = u.id where u.id = any($2::uuid[])`, v.ID, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	mine := map[string]bool{}
	for _, i := range v.Interests {
		mine[i] = true
	}
	byID := map[string]*card{}
	for rows.Next() {
		var c card
		var id, gender string
		var age *int
		var langs, rawPrivacy []byte
		var callCount int
		if err := rows.Scan(&id, &c.Bio, &age, &gender, &langs, &c.Interests, &callCount, &c.RatingCount, &rawPrivacy,
			&c.Relation.IsFave, &c.Relation.FavedMe, &c.Relation.ConversationID); err != nil {
			return nil, err
		}
		b, ok := briefs[id]
		if !ok {
			continue
		}
		c.UserBrief = b
		p := core.DefaultPrivacy()
		_ = json.Unmarshal(rawPrivacy, &p)
		if p.ShowAge {
			c.Age = age
		}
		if p.ShowGender && gender != "na" {
			c.Gender = &gender
		}
		if p.ShowCallCount {
			c.CallCount = &callCount
		}
		c.Languages = []core.Lang{}
		_ = json.Unmarshal(langs, &c.Languages)
		if c.Interests == nil {
			c.Interests = []string{}
		}
		c.SharedInterests = []string{}
		for _, i := range c.Interests {
			if mine[i] {
				c.SharedInterests = append(c.SharedInterests, i)
			}
		}
		c.Photos, c.Compliments, c.Gifts, c.SharedClubs = []cardPhoto{}, []compliment{}, []struct{}{}, []struct{}{}
		c.Accepting = p.WhoCanTalk == "everyone" || (p.WhoCanTalk == "faves" && c.Relation.FavedMe)
		c.Relation.CanTalk = c.Accepting
		c.Relation.CanMessage = c.Relation.ConversationID != nil || p.WhoCanMessage == "everyone"
		byID[id] = &c
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	rows.Close()

	// Photos, top compliments and the current topic, each in one query for all cards.
	prow, err := s.app.DB.Query(ctx, `select user_id::text, id::text, url, status from photos
		where user_id = any($1::uuid[]) and status = 'ok' order by position, created_at`, ids)
	if err != nil {
		return nil, err
	}
	for prow.Next() {
		var uid string
		var p cardPhoto
		if err := prow.Scan(&uid, &p.ID, &p.URL, &p.Status); err != nil {
			prow.Close()
			return nil, err
		}
		if c := byID[uid]; c != nil {
			c.Photos = append(c.Photos, p)
		}
	}
	prow.Close()
	if err := prow.Err(); err != nil {
		return nil, err
	}
	crow, err := s.app.DB.Query(ctx, `select r.to_id::text, tag, count(*)::int from ratings r, unnest(r.tags) tag
		where r.to_id = any($1::uuid[]) group by r.to_id, tag order by count(*) desc, tag`, ids)
	if err != nil {
		return nil, err
	}
	for crow.Next() {
		var uid string
		var cp compliment
		if err := crow.Scan(&uid, &cp.Tag, &cp.Count); err != nil {
			crow.Close()
			return nil, err
		}
		if c := byID[uid]; c != nil && len(c.Compliments) < maxRatingTags {
			c.Compliments = append(c.Compliments, cp)
		}
	}
	crow.Close()
	if err := crow.Err(); err != nil {
		return nil, err
	}
	topics, err := s.queryTopics(ctx, s.app.DB, `where t.author_id = any($2::uuid[]) and `+liveSQL+` and `+audienceSQL+`
		order by t.calls_allowed, t.created_at`, v.ID, ids)
	if err != nil {
		return nil, err
	}
	for _, t := range topics { // later rows win: newest topic that takes calls
		if c := byID[t.authorID]; c != nil {
			c.Topic = &topicRef{ID: t.ID, Text: t.Text}
		}
	}
	for _, id := range ids {
		if c := byID[id]; c != nil {
			out = append(out, *c)
		}
	}
	return out, nil
}

// carouselLimits reports what is left of the free daily Carousel limits (nil = unlimited).
func (s *service) carouselLimits(ctx context.Context, me string) (cardsLeft, requestsLeft *int, err error) {
	lim := s.app.Cfg.Limits
	if cardsLeft, err = s.app.Remaining(ctx, s.app.DB, me, usageCarouselCards, lim.FreeCarouselCards); err != nil {
		return nil, nil, err
	}
	if requestsLeft, err = s.app.Remaining(ctx, s.app.DB, me, usageCarouselRequests, lim.FreeCarouselRequests); err != nil {
		return nil, nil, err
	}
	// Carousel requests also count towards the overall daily request limit.
	overall, err := s.app.Remaining(ctx, s.app.DB, me, usageRequests, lim.FreeRequestsPerDay)
	if err != nil {
		return nil, nil, err
	}
	if requestsLeft != nil && overall != nil && *overall < *requestsLeft {
		requestsLeft = overall
	}
	return cardsLeft, requestsLeft, nil
}

// countCard uses up one of the free daily Carousel cards (a card counts once it is skipped or asked).
func (s *service) countCard(ctx context.Context, q core.Querier, me string) error {
	return s.app.Use(ctx, q, me, usageCarouselCards, s.app.Cfg.Limits.FreeCarouselCards, true, "You've seen today's Carousel cards.")
}

var errSwitchOff = httpx.Conflict("switch_off", "Turn on Available to talk to use the Carousel.")

func (s *service) carousel(w http.ResponseWriter, r *http.Request) error {
	ctx, me := r.Context(), uid(r)
	v, err := s.viewer(ctx, s.app.DB, me)
	if err != nil {
		return err
	}
	if !v.Available {
		return errSwitchOff
	}
	lim := s.app.Cfg.Limits
	cardsLeft, requestsLeft, err := s.carouselLimits(ctx, me)
	if err != nil {
		return err
	}
	n := carouselBatch
	if cardsLeft != nil {
		n = min(n, *cardsLeft)
	}
	var ids []string
	if n > 0 {
		langs, interests := v.Langs, v.Interests
		if langs == nil {
			langs = []string{}
		}
		if interests == nil {
			interests = []string{}
		}
		// Who appears (PRD H7): switch on, active in the last 5 minutes, shares a language,
		// not blocked, not in a call, not skipped in the last 24 hours, and open to requests.
		ids, err = collect(ctx, s.app.DB, `select u.id::text from users u left join user_settings st on st.user_id = u.id
			where u.id <> $1 and u.status = 'active' and u.onboarding_step = 'done'
			  and u.available_until > now()
			  and u.last_seen_at > now() - make_interval(secs => $2)
			  and exists(select 1 from jsonb_array_elements(u.languages) l where l->>'code' = any($3::text[]))
			  and `+core.NotBlockedSQL("u.id", "$1")+`
			  and not exists(select 1 from calls c where c.status <> 'ended' and (c.user_a = u.id or c.user_b = u.id))
			  and not exists(select 1 from carousel_skips k where k.user_id = $1 and k.skipped_id = u.id and k.at > now() - make_interval(hours => $4))
			  and not exists(select 1 from restrictions r where r.user_id = u.id and r.active and (r.ends_at is null or r.ends_at > now())
			      and (r.level in ('suspension','ban') or (r.level = 'limit' and 'calls' = any(r.features))))
			  and (coalesce(st.privacy->>'whoCanTalk', 'everyone') = 'everyone'
			      or (st.privacy->>'whoCanTalk' = 'faves' and exists(select 1 from faves f where f.user_id = u.id and f.fave_id = $1)))
			  and not exists(select 1 from talk_requests q where q.from_id = $1 and q.to_id = u.id
			      and (q.status = 'waiting' or (q.status in ('declined','expired') and q.closed_at > now() - make_interval(secs => $5))))
			order by cardinality(array(select unnest(u.interests) intersect select unnest($6::text[]))) desc, u.last_seen_at desc, u.id
			limit $7`, me, lim.CarouselActiveSec, langs, lim.SkipReturnHours, lim.ReaskAfterSec, interests, n)
		if err != nil {
			return err
		}
	}
	cards, err := s.cards(ctx, v, ids)
	if err != nil {
		return err
	}
	return httpx.OK(w, map[string]any{"cards": cards, "remainingCards": cardsLeft, "remainingRequests": requestsLeft, "resetsAt": s.app.DayReset().UTC()})
}

func (s *service) carouselSkip(w http.ResponseWriter, r *http.Request) error {
	ctx, me := r.Context(), uid(r)
	var in struct {
		UserID string `json:"userId"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if !core.IsUUID(in.UserID) || in.UserID == me {
		return httpx.Validation("userId", "Choose a card to skip.")
	}
	var exists bool
	if err := s.app.DB.QueryRow(ctx, `select exists(select 1 from users where id = $1)`, in.UserID).Scan(&exists); err != nil {
		return err
	}
	if !exists {
		return httpx.ErrNotFound
	}
	if err := s.countCard(ctx, s.app.DB, me); err != nil {
		return err
	}
	if _, err := s.app.DB.Exec(ctx, `insert into carousel_skips(user_id, skipped_id) values($1,$2)
		on conflict (user_id, skipped_id) do update set at = now()`, me, in.UserID); err != nil {
		return err
	}
	return httpx.NoContent(w)
}

// carouselUndo brings back the last skipped card (ShyPy Plus).
func (s *service) carouselUndo(w http.ResponseWriter, r *http.Request) error {
	ctx, me := r.Context(), uid(r)
	v, err := s.viewer(ctx, s.app.DB, me)
	if err != nil {
		return err
	}
	if !v.Plus {
		return httpx.ErrPlusRequired
	}
	nothing := httpx.Conflict("nothing_to_undo", "There's no skipped card to bring back.")
	var id string
	var at time.Time
	err = s.app.DB.QueryRow(ctx, `select skipped_id, at from carousel_skips k
		where k.user_id = $1 and k.at > now() - make_interval(hours => $2) and `+core.NotBlockedSQL("k.skipped_id", "$1")+`
		order by k.at desc limit 1`, me, s.app.Cfg.Limits.SkipReturnHours).Scan(&id, &at)
	if core.IsNoRows(err) {
		return nothing
	}
	if err != nil {
		return err
	}
	cards, err := s.cards(ctx, v, []string{id})
	if err != nil {
		return err
	}
	if _, err := s.app.DB.Exec(ctx, `delete from carousel_skips where user_id = $1 and skipped_id = $2 and at = $3`, me, id, at); err != nil {
		return err
	}
	if len(cards) == 0 {
		return nothing
	}
	return httpx.OK(w, map[string]any{"card": cards[0]})
}
