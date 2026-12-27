package talk

import (
	"encoding/base64"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// Weights of the "For you" ranking (PRD H1): shared language first, then the
// author being available now, shared interests, recency and the author's
// rating. Reported or restricted authors rank lower. A due "Wake me up" topic
// goes to the top for people who are available to talk.
const (
	rankWake        = 1000
	rankLanguage    = 100
	rankAvailable   = 30
	rankPerInterest = 4
	rankMaxInterest = 5
	rankRecency     = 25
	rankPerStar     = 2
	rankNewAuthor   = 7 // authors without a visible rating sit at 3.5 stars
	rankFlagged     = 60
	promotedSlot    = 1 // position of the promoted card inside each block of PromotedEvery cards
)

// feedQuery is the filtered feed: a WHERE clause and its arguments ($1 = viewer).
type feedQuery struct {
	where  []string
	args   sqlArgs
	order  string
	nWhere int // how many of args the WHERE clause uses; the rest belong to ORDER BY
}

// whereArgs are the arguments for queries that count instead of ordering.
func (f *feedQuery) whereArgs() []any { return f.args.list[:f.nWhere] }

func (f *feedQuery) sql(extra string, limit, offset int) string {
	w := strings.Join(f.where, " and ")
	if extra != "" {
		w += " and " + extra
	}
	return "where " + w + " order by " + f.order + " limit " + strconv.Itoa(limit) + " offset " + strconv.Itoa(offset)
}

func (s *service) feedQuery(r *http.Request, v viewer) (*feedQuery, string, error) {
	q := r.URL.Query()
	lim := s.app.Cfg.Limits
	f := &feedQuery{where: []string{liveSQL, audienceSQL}}
	f.args.add(v.ID)

	tab := q.Get("tab")
	if tab == "" {
		tab = "foryou"
	}
	if tab != "foryou" && tab != "new" && tab != "faves" {
		return nil, "", httpx.Validation("tab", "Unknown tab.")
	}
	if tab == "faves" {
		f.where = append(f.where, `exists(select 1 from faves mf where mf.user_id = $1 and mf.fave_id = t.author_id)`)
	}
	if lang := q.Get("language"); lang != "" {
		f.where = append(f.where, `t.language = `+f.args.add(lang))
	}
	if cat := q.Get("category"); cat != "" {
		f.where = append(f.where, `t.category = `+f.args.add(cat))
	}
	if truthy(q.Get("availableNow")) {
		f.where = append(f.where, `u.available_until > now()`)
	}
	// State and age range are ShyPy Plus filters (PRD H2).
	state, ageMin, ageMax := q.Get("state"), q.Get("ageMin"), q.Get("ageMax")
	if (state != "" || ageMin != "" || ageMax != "") && !v.Plus && s.app.Cfg.Features.Limits {
		return nil, "", httpx.ErrPlusRequired
	}
	if state != "" {
		f.where = append(f.where, `(u.state = `+f.args.add(state)+` and coalesce((s.privacy->>'showState')::boolean, false))`)
	}
	for _, b := range []struct{ name, val, op string }{{"ageMin", ageMin, ">="}, {"ageMax", ageMax, "<="}} {
		if b.val == "" {
			continue
		}
		n, err := strconv.Atoi(b.val)
		if err != nil || n < 18 || n > 120 {
			return nil, "", httpx.Validation(b.name, "Enter an age of 18 or more.")
		}
		f.where = append(f.where, `(coalesce((s.privacy->>'showAge')::boolean, true) and u.birth_date is not null
			and extract(year from age(u.birth_date)) `+b.op+` `+f.args.add(n)+`)`)
	}

	f.nWhere = len(f.args.list)
	f.order = `t.created_at desc, t.id`
	if tab == "foryou" {
		langs, interests := v.Langs, v.Interests
		if langs == nil {
			langs = []string{}
		}
		if interests == nil {
			interests = []string{}
		}
		f.order = `(
			(case when ` + f.args.add(v.Available) + `::boolean and ` + wakeOpenSQL + ` then ` + strconv.Itoa(rankWake) + ` else 0 end)
			+ (case when t.language = any(` + f.args.add(langs) + `::text[]) then ` + strconv.Itoa(rankLanguage) + ` else 0 end)
			+ (case when u.available_until > now() then ` + strconv.Itoa(rankAvailable) + ` else 0 end)
			+ ` + strconv.Itoa(rankPerInterest) + ` * least(` + strconv.Itoa(rankMaxInterest) + `, cardinality(array(
				select unnest(u.interests) intersect select unnest(` + f.args.add(interests) + `::text[]))))
			+ ` + strconv.Itoa(rankRecency) + ` * greatest(0, 1 - extract(epoch from now() - t.created_at)::float8 / ` + f.args.add(lim.TopicTTLHours*3600) + `::float8)
			+ (case when u.rating_count >= ` + f.args.add(lim.RatingMinCount) + `::int then coalesce(u.rating_avg, 0)::float8 * ` + strconv.Itoa(rankPerStar) + ` else ` + strconv.Itoa(rankNewAuthor) + ` end)
			- (case when exists(select 1 from restrictions rr where rr.user_id = t.author_id and rr.active and (rr.ends_at is null or rr.ends_at > now()))
				or exists(select 1 from reports rp where rp.target_user_id = t.author_id and rp.status = 'open') then ` + strconv.Itoa(rankFlagged) + ` else 0 end)
		) desc, t.created_at desc, t.id`
	}
	return f, tab, nil
}

// feedPage reads ?cursor and ?limit; the cursor is the number of feed positions already served.
func (s *service) feedPage(r *http.Request) (pos, limit int) {
	limit = s.app.Cfg.Limits.FeedPage
	if v, err := strconv.Atoi(r.URL.Query().Get("limit")); err == nil && v > 0 {
		limit = min(v, 50)
	}
	if c := r.URL.Query().Get("cursor"); c != "" {
		if b, err := base64.RawURLEncoding.DecodeString(c); err == nil {
			pos, _ = strconv.Atoi(string(b))
		}
	}
	return max(pos, 0), limit
}

func feedCursor(pos int) string {
	return base64.RawURLEncoding.EncodeToString([]byte(strconv.Itoa(pos)))
}

func (s *service) feed(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	v, err := s.viewer(ctx, s.app.DB, uid(r))
	if err != nil {
		return err
	}
	f, tab, err := s.feedQuery(r, v)
	if err != nil {
		return err
	}
	if truthy(r.URL.Query().Get("countOnly")) {
		var n int
		if err := s.app.DB.QueryRow(ctx, `select count(*)`+topicFrom+`where `+strings.Join(f.where, " and "), f.whereArgs()...).Scan(&n); err != nil {
			return err
		}
		return httpx.OK(w, map[string]int{"count": n})
	}
	pos, limit := s.feedPage(r)

	// The Faves tab is a plain list. For you and New mix promoted topics in at fixed slots.
	if tab == "faves" {
		items, err := s.queryTopics(ctx, s.app.DB, f.sql("", limit+1, pos), f.args.list...)
		if err != nil {
			return err
		}
		next := ""
		if len(items) > limit {
			items, next = items[:limit], feedCursor(pos+limit)
		}
		return httpx.OK(w, httpx.NewList(items, next))
	}

	const isPromoted = `(t.promoted_until is not null and t.promoted_until > now())`
	every := max(s.app.Cfg.Limits.PromotedEvery, 2)
	var total int // promoted topics this viewer could see
	if err := s.app.DB.QueryRow(ctx, `select count(*)`+topicFrom+`where `+strings.Join(f.where, " and ")+` and `+isPromoted, f.whereArgs()...).Scan(&total); err != nil {
		return err
	}
	// Position i holds a promoted topic when i % every == promotedSlot and one is left,
	// so the number already served before pos is a pure function of pos.
	before := min((pos+every-1-promotedSlot)/every, total)
	slots := 0
	for i := pos; i < pos+limit; i++ {
		if i%every == promotedSlot {
			slots++
		}
	}
	var promoted []Topic
	if total > before {
		if promoted, err = s.queryTopics(ctx, s.app.DB, f.sql(isPromoted, slots+1, before), f.args.list...); err != nil {
			return err
		}
	}
	organic, err := s.queryTopics(ctx, s.app.DB, f.sql("not "+isPromoted, limit+1, pos-before), f.args.list...)
	if err != nil {
		return err
	}

	items := make([]Topic, 0, limit)
	var shown []string // promoted topics served in this page (H5 delivery)
	oi, pi := 0, 0
	lastPromoted := -every
	if before > 0 {
		lastPromoted = (before-1)*every + promotedSlot
	}
fill:
	for i := pos; len(items) < limit; i++ {
		switch {
		case i%every == promotedSlot && pi < len(promoted):
			items = append(items, promoted[pi])
			shown = append(shown, promoted[pi].ID)
			pi, lastPromoted = pi+1, i
		case oi < len(organic):
			items = append(items, organic[oi])
			oi++
		case pi < len(promoted) && i-lastPromoted >= every:
			// Nothing else left: one more promoted topic may close the list,
			// still keeping to one in every block.
			items = append(items, promoted[pi])
			shown = append(shown, promoted[pi].ID)
			break fill
		default:
			break fill
		}
	}
	s.promoShown(shown)
	next := ""
	if oi < len(organic) {
		next = feedCursor(pos + len(items))
	}
	return httpx.OK(w, httpx.NewList(items, next))
}

func (s *service) feedNewCount(w http.ResponseWriter, r *http.Request) error {
	ctx, me := r.Context(), uid(r)
	since, err := time.Parse(time.RFC3339, r.URL.Query().Get("since"))
	if err != nil {
		return httpx.Validation("since", "Use an RFC 3339 time.")
	}
	// The pill promises what a refresh will show, so it counts with the same tab and filters as the feed.
	v, err := s.viewer(ctx, s.app.DB, me)
	if err != nil {
		return err
	}
	f, _, err := s.feedQuery(r, v)
	if err != nil {
		return err
	}
	args := append(slices.Clone(f.whereArgs()), since)
	var n int
	err = s.app.DB.QueryRow(ctx, `select count(*)`+topicFrom+`where `+strings.Join(f.where, " and ")+`
		and t.author_id <> $1 and greatest(t.created_at, coalesce(t.wake_at, t.created_at)) > $`+strconv.Itoa(len(args)), args...).Scan(&n)
	if err != nil {
		return err
	}
	return httpx.OK(w, map[string]int{"count": n})
}
