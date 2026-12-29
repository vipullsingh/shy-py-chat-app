package talk

import (
	"context"
	"net/http"
	"sort"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// clubBrief matches ClubBrief in docs/api.md (the search result form of a club).
type clubBrief struct {
	ID          string    `json:"id"`
	Name        string    `json:"name"`
	Description string    `json:"description"`
	CoverURL    *string   `json:"coverUrl"`
	Language    string    `json:"language"`
	Category    string    `json:"category"`
	Access      string    `json:"access"`
	MemberCount int       `json:"memberCount"`
	Live        *clubLive `json:"live"`
	MyRole      *string   `json:"myRole"`
	MyStatus    *string   `json:"myStatus"`
	Muted       bool      `json:"muted"`
	Full        bool      `json:"full"`
}
type clubLive struct {
	RoomID    string `json:"roomId"`
	Title     string `json:"title"`
	Listeners int    `json:"listeners"`
}

func (s *service) search(w http.ResponseWriter, r *http.Request) error {
	ctx, me := r.Context(), uid(r)
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	kind := r.URL.Query().Get("type")
	if kind == "" {
		kind = "topics"
	}
	if kind != "topics" && kind != "people" && kind != "clubs" {
		return httpx.Validation("type", "Search topics, people or clubs.")
	}
	if utf8.RuneCountInString(q) > s.app.Limits().SearchMaxChars {
		return httpx.Validation("q", "Too long.")
	}
	offset, limit := httpx.Page(r)
	// Search starts at two characters (PRD H6).
	if utf8.RuneCountInString(q) < s.app.Limits().SearchMinChars {
		return httpx.OK(w, httpx.NewList([]any{}, ""))
	}
	if offset == 0 {
		s.recordSearch(me, q)
	}
	pat := likePattern(q)

	switch kind {
	case "topics":
		items, err := s.queryTopics(ctx, s.app.DB, `where `+liveSQL+` and `+audienceSQL+` and t.body ilike $2
			order by t.created_at desc, t.id limit $3 offset $4`, me, pat, limit+1, offset)
		if err != nil {
			return err
		}
		next := ""
		if len(items) > limit {
			items, next = items[:limit], httpx.NextOffset(offset, limit, limit)
		}
		return httpx.OK(w, httpx.NewList(items, next))

	case "people":
		// Leaves out blocked users, restricted accounts and people who turned off "Appear in search".
		ids, err := collect(ctx, s.app.DB, `select u.id::text from users u left join user_settings s on s.user_id = u.id
			where u.id <> $1 and u.status = 'active' and u.onboarding_step = 'done'
			  and (u.nickname ilike $2 or u.short_id = $5)
			  and coalesce((s.privacy->>'appearInSearch')::boolean, true)
			  and not exists(select 1 from restrictions r where r.user_id = u.id and r.active
			      and (r.ends_at is null or r.ends_at > now()) and r.level in ('limit','suspension','ban'))
			  and `+core.NotBlockedSQL("u.id", "$1")+`
			order by (lower(u.nickname) = lower($5)) desc, (u.available_until > now()) desc nulls last, u.last_seen_at desc, u.id
			limit $3 offset $4`, me, pat, limit+1, offset, q)
		if err != nil {
			return err
		}
		next := ""
		if len(ids) > limit {
			ids, next = ids[:limit], httpx.NextOffset(offset, limit, limit)
		}
		briefs, err := s.app.Briefs(ctx, s.app.DB, ids)
		if err != nil {
			return err
		}
		items := make([]core.UserBrief, 0, len(ids))
		for _, id := range ids {
			if b, ok := briefs[id]; ok {
				items = append(items, b)
			}
		}
		return httpx.OK(w, httpx.NewList(items, next))

	default:
		rows, err := s.app.DB.Query(ctx, `select c.id, c.name, c.description, c.cover_url, c.language, c.category, c.access, c.member_count,
				rm.id, rm.title, (select count(*) from room_people p where p.room_id = rm.id and p.present and not p.removed and p.role = 'listener')::int,
				case when m.status = 'member' then m.role end, case when m.status in ('member','requested','banned') then m.status end,
				coalesce(m.notif_muted, false)
			from clubs c
			left join club_members m on m.club_id = c.id and m.user_id = $1
			left join lateral (select id, title from rooms where club_id = c.id and status = 'live' order by started_at desc limit 1) rm on true
			where c.status = 'active' and (c.name ilike $2 or c.description ilike $2)
			  and (c.access <> 'private' or m.status = 'member')
			  and coalesce(m.status, '') <> 'banned'
			  and `+core.NotBlockedSQL("c.leader_id", "$1")+`
			order by (c.name ilike $2) desc, c.member_count desc, c.id limit $3 offset $4`, me, pat, limit+1, offset)
		if err != nil {
			return err
		}
		defer rows.Close()
		var items []clubBrief
		for rows.Next() {
			var c clubBrief
			var roomID, roomTitle *string
			var listeners *int
			if err := rows.Scan(&c.ID, &c.Name, &c.Description, &c.CoverURL, &c.Language, &c.Category, &c.Access, &c.MemberCount,
				&roomID, &roomTitle, &listeners, &c.MyRole, &c.MyStatus, &c.Muted); err != nil {
				return err
			}
			if roomID != nil {
				c.Live = &clubLive{RoomID: *roomID, Title: *roomTitle}
				if listeners != nil {
					c.Live.Listeners = *listeners
				}
			}
			c.Full = c.MemberCount >= s.app.Limits().ClubMembersMax
			items = append(items, c)
		}
		if err := rows.Err(); err != nil {
			return err
		}
		next := ""
		if len(items) > limit {
			items, next = items[:limit], httpx.NextOffset(offset, limit, limit)
		}
		return httpx.OK(w, httpx.NewList(items, next))
	}
}

// recordSearch remembers a query. Search runs as the user types, so shorter
// prefixes typed in the last minute are replaced by the longer query.
func (s *service) recordSearch(userID, q string) {
	s.app.Go(func(ctx context.Context) {
		_, _ = s.app.DB.Exec(ctx, `delete from search_recent where user_id = $1 and q <> $2
			and at > now() - interval '1 minute' and left(lower($2), length(q)) = lower(q)`, userID, q)
		_, _ = s.app.DB.Exec(ctx, `insert into search_recent(user_id, q) values($1,$2)
			on conflict (user_id, q) do update set at = now()`, userID, q)
		_, _ = s.app.DB.Exec(ctx, `delete from search_recent where user_id = $1 and q not in
			(select q from search_recent where user_id = $1 order by at desc limit $2)`, userID, s.app.Limits().RecentSearches)
	})
}

func (s *service) searchSuggest(w http.ResponseWriter, r *http.Request) error {
	ctx, me := r.Context(), uid(r)
	recent, err := collect(ctx, s.app.DB, `select q from search_recent where user_id = $1 order by at desc limit $2`, me, s.app.Limits().RecentSearches)
	if err != nil {
		return err
	}
	if recent == nil {
		recent = []string{}
	}
	// Trending: the words most topics posted in the last day have in common, then the busiest categories.
	bodies, err := collect(ctx, s.app.DB, `select t.body from topics t where t.status = 'active' and t.audience = 'everyone'
		and t.created_at > now() - interval '1 day' and t.expires_at > now() and (t.wake_at is null or t.wake_at <= now())
		and `+core.NotBlockedSQL("t.author_id", "$1")+` order by t.created_at desc limit 500`, me)
	if err != nil {
		return err
	}
	trending := trendingWords(bodies, s.app.Limits().TrendingCount)
	if len(trending) < s.app.Limits().TrendingCount {
		cats, err := collect(ctx, s.app.DB, `select category from topics where status = 'active' and audience = 'everyone'
			and created_at > now() - interval '1 day' group by category order by count(*) desc, category limit $1`, s.app.Limits().TrendingCount)
		if err != nil {
			return err
		}
		seen := map[string]bool{}
		for _, t := range trending {
			seen[t] = true
		}
		for _, c := range cats {
			if c = strings.ReplaceAll(c, "_", " "); !seen[c] && len(trending) < s.app.Limits().TrendingCount {
				trending = append(trending, c)
			}
		}
	}
	return httpx.OK(w, map[string][]string{"recent": recent, "trending": trending})
}

var stopWords = map[string]bool{"this": true, "that": true, "with": true, "from": true, "have": true, "what": true, "your": true,
	"about": true, "anyone": true, "someone": true, "want": true, "need": true, "just": true, "like": true, "talk": true,
	"some": true, "will": true, "would": true, "could": true, "should": true, "there": true, "their": true, "they": true,
	"been": true, "were": true, "when": true, "where": true, "which": true, "tell": true, "know": true, "does": true,
	"please": true, "today": true, "tonight": true, "looking": true, "anybody": true, "here": true, "into": true, "more": true}

// trendingWords returns the words that appear in the most topics (at least two), most common first.
func trendingWords(bodies []string, n int) []string {
	counts := map[string]int{}
	for _, b := range bodies {
		seen := map[string]bool{}
		for _, word := range strings.FieldsFunc(strings.ToLower(b), func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsMark(r) }) {
			if utf8.RuneCountInString(word) < 4 || stopWords[word] || seen[word] {
				continue
			}
			seen[word] = true
			counts[word]++
		}
	}
	words := make([]string, 0, len(counts))
	for word, c := range counts {
		if c >= 2 {
			words = append(words, word)
		}
	}
	sort.Slice(words, func(i, j int) bool {
		if counts[words[i]] != counts[words[j]] {
			return counts[words[i]] > counts[words[j]]
		}
		return words[i] < words[j]
	})
	if len(words) > n {
		words = words[:n]
	}
	return words
}
