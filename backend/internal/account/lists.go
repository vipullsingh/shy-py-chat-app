package account

import (
	"context"
	"fmt"
	"net/http"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// ---------- people lists: Faves, fans, visitors, blocked ----------

type personRow struct {
	ID    string
	At    time.Time
	Count int
}

// people runs a query returning (user id, time, count) and loads the briefs.
// Rows whose user is no longer available are dropped by the caller.
func (s *svc) people(ctx context.Context, sql string, args ...any) ([]personRow, map[string]core.UserBrief, error) {
	rows, err := s.app.DB.Query(ctx, sql, args...)
	if err != nil {
		return nil, nil, err
	}
	list, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (personRow, error) {
		var p personRow
		err := row.Scan(&p.ID, &p.At, &p.Count)
		return p, err
	})
	if err != nil {
		return nil, nil, err
	}
	ids := make([]string, len(list))
	for i, p := range list {
		ids[i] = p.ID
	}
	briefs, err := s.app.Briefs(ctx, s.app.DB, ids)
	return list, briefs, err
}

type personSince struct {
	User  core.UserBrief `json:"user"`
	Since time.Time      `json:"since"`
}

func (s *svc) sinceList(w http.ResponseWriter, r *http.Request, sql string) error {
	offset, limit := httpx.Page(r)
	list, briefs, err := s.people(r.Context(), sql, uid(r), limit+1, offset)
	if err != nil {
		return err
	}
	next := httpx.NextOffset(offset, limit, min(len(list), limit+1)-1)
	if len(list) > limit {
		list = list[:limit]
	}
	items := []personSince{}
	for _, p := range list {
		if b, ok := briefs[p.ID]; ok {
			items = append(items, personSince{User: b, Since: p.At.UTC()})
		}
	}
	return httpx.OK(w, httpx.NewList(items, next))
}

func (s *svc) listFaves(w http.ResponseWriter, r *http.Request) error {
	// Available people come first (P4).
	const order = ` order by coalesce(u.available_until > now(), false) desc, f.created_at desc, u.id limit $2 offset $3`
	switch r.URL.Query().Get("tab") {
	case "", "mine":
		return s.sinceList(w, r, `select f.fave_id::text, f.created_at, 0 from faves f join users u on u.id = f.fave_id
			where f.user_id = $1 and u.status = 'active' and `+core.NotBlockedSQL("f.fave_id", "$1")+order)
	case "fans":
		return s.sinceList(w, r, `select f.user_id::text, f.created_at, 0 from faves f join users u on u.id = f.user_id
			where f.fave_id = $1 and u.status = 'active' and `+core.NotBlockedSQL("f.user_id", "$1")+order)
	}
	return httpx.Validation("tab", "Use mine or fans.")
}

func (s *svc) listBlocks(w http.ResponseWriter, r *http.Request) error {
	return s.sinceList(w, r, `select b.blocked_id::text, b.created_at, 0 from blocks b join users u on u.id = b.blocked_id
		where b.user_id = $1 and u.status = 'active' order by b.created_at desc, u.id limit $2 offset $3`)
}

func (s *svc) addFave(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	me := uid(r)
	target, err := core.PathID(r, "userId")
	if err != nil {
		return err
	}
	if target == me {
		return httpx.Validation("userId", "You can't add yourself.")
	}
	limit := s.app.Limits().FavesMax
	added := false
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		// Lock my row so two taps cannot both pass the limit check.
		if _, err := tx.Exec(ctx, `select 1 from users where id=$1 for update`, me); err != nil {
			return err
		}
		var ok bool
		if err := tx.QueryRow(ctx, `select exists(select 1 from users u where u.id=$2 and u.status='active' and u.onboarding_step='done' and `+
			core.NotBlockedSQL("u.id", "$1")+`)`, me, target).Scan(&ok); err != nil {
			return err
		}
		if !ok {
			return httpx.ErrNotFound
		}
		var n int
		var already bool
		if err := tx.QueryRow(ctx, `select count(*)::int, coalesce(bool_or(fave_id = $2), false) from faves where user_id=$1`, me, target).Scan(&n, &already); err != nil {
			return err
		}
		if already {
			return nil
		}
		if n >= limit {
			return httpx.ErrD(http.StatusTooManyRequests, "limit_reached", fmt.Sprintf("You can have up to %d Faves.", limit), map[string]any{"limit": limit, "plusRemoves": false})
		}
		_, err := tx.Exec(ctx, `insert into faves(user_id, fave_id) values($1,$2)`, me, target)
		added = err == nil
		return err
	})
	if err != nil {
		return err
	}
	if added {
		// Faving someone tells them; removing never does (P4).
		s.app.Go(func(ctx context.Context) {
			text, textHI := "Someone added you to their Faves.", "किसी ने आपको अपने Faves में जोड़ा।"
			if b, ok, _ := s.app.Brief(ctx, s.app.DB, me); ok {
				text, textHI = b.Nickname+" added you to their Faves.", b.Nickname+" ने आपको अपने Faves में जोड़ा।"
			}
			s.app.Notify(ctx, core.Notice{UserID: target, Kind: "fave", ActorID: me, Text: text, TextHI: textHI, Target: &core.Target{Type: "user", ID: me}})
			s.app.SendBadges(ctx, target)
		})
	}
	return httpx.NoContent(w)
}

func (s *svc) removeFave(w http.ResponseWriter, r *http.Request) error {
	target, err := core.PathID(r, "userId")
	if err != nil {
		return err
	}
	if _, err := s.app.DB.Exec(r.Context(), `delete from faves where user_id=$1 and fave_id=$2`, uid(r), target); err != nil {
		return err
	}
	return httpx.NoContent(w)
}

// removeFan takes the caller off someone else's Faves list.
func (s *svc) removeFan(w http.ResponseWriter, r *http.Request) error {
	owner, err := core.PathID(r, "userId")
	if err != nil {
		return err
	}
	if _, err := s.app.DB.Exec(r.Context(), `delete from faves where user_id=$1 and fave_id=$2`, owner, uid(r)); err != nil {
		return err
	}
	return httpx.NoContent(w)
}

type visitor struct {
	User        core.UserBrief `json:"user"`
	LastVisitAt time.Time      `json:"lastVisitAt"`
	Count       int            `json:"count"`
}

func (s *svc) visitors(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	me := uid(r)
	days := s.app.Limits().VisitorsDays
	var total int
	var plus bool
	err := s.app.DB.QueryRow(ctx, `select (select count(*) from visits v join users u on u.id = v.visitor_id where `+visibleVisitSQL+`)::int,
		(select plan_tier = 'plus' from users where id = $1)`, me, days).Scan(&total, &plus)
	if err != nil {
		return err
	}
	if !plus {
		// Free members see only the number (P5).
		return httpx.OK(w, map[string]any{"total": total, "items": []visitor{}, "nextCursor": nil, "locked": true})
	}
	offset, limit := httpx.Page(r)
	list, briefs, err := s.people(ctx, `select v.visitor_id::text, v.last_at, v.count from visits v join users u on u.id = v.visitor_id
		where `+visibleVisitSQL+` order by v.last_at desc, v.visitor_id limit $3 offset $4`, me, days, limit+1, offset)
	if err != nil {
		return err
	}
	next := httpx.NextOffset(offset, limit, min(len(list), limit+1)-1)
	if len(list) > limit {
		list = list[:limit]
	}
	items := []visitor{}
	for _, p := range list {
		if b, ok := briefs[p.ID]; ok {
			items = append(items, visitor{User: b, LastVisitAt: p.At.UTC(), Count: p.Count})
		}
	}
	out := httpx.NewList(items, next)
	return httpx.OK(w, map[string]any{"total": total, "items": out.Items, "nextCursor": out.NextCursor, "locked": false})
}

// ---------- a person's topics ----------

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
}

// topicsBy lists one author's topics, newest first. where filters on t; $1 is
// the viewer, $2 the author, then limit and offset, then extra.
func (s *svc) topicsBy(w http.ResponseWriter, r *http.Request, author, where string, extra ...any) error {
	ctx := r.Context()
	me := uid(r)
	offset, limit := httpx.Page(r)
	rows, err := s.app.DB.Query(ctx, `select t.id, t.body, t.language, t.category, t.audience, t.club_id::text, t.calls_allowed, t.comments_allowed,
			coalesce(t.promoted_until > now(), false), t.promo_design, t.promoted_until,
			case when t.status = 'active' and t.expires_at <= now() then 'closed' else t.status end, t.reject_reason,
			t.comment_count, t.like_count, exists(select 1 from topic_likes l where l.topic_id = t.id and l.user_id = $1),
			t.wake_at, t.created_at, t.expires_at
		from topics t where t.author_id = $2 and `+where+` order by t.created_at desc, t.id limit $3 offset $4`,
		append([]any{me, author, limit + 1, offset}, extra...)...)
	if err != nil {
		return err
	}
	list, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (Topic, error) {
		var t Topic
		err := row.Scan(&t.ID, &t.Text, &t.Language, &t.Category, &t.Audience, &t.ClubID, &t.CallsAllowed, &t.CommentsAllowed,
			&t.Promoted, &t.PromoDesign, &t.PromotedUntil, &t.Status, &t.RejectReason,
			&t.CommentCount, &t.LikeCount, &t.LikedByMe, &t.WakeAt, &t.CreatedAt, &t.ExpiresAt)
		return t, err
	})
	if err != nil {
		return err
	}
	next := httpx.NextOffset(offset, limit, min(len(list), limit+1)-1)
	if len(list) > limit {
		list = list[:limit]
	}
	brief, ok, err := s.app.Brief(ctx, s.app.DB, author)
	if err != nil {
		return err
	}
	if !ok {
		list = nil
	}
	for i := range list {
		list[i].Author, list[i].Mine = brief, author == me
		if author != me {
			list[i].RejectReason = nil
		}
	}
	return httpx.OK(w, httpx.NewList(list, next))
}

// myTopics lists everything the user posted, including closed, held and rejected topics.
func (s *svc) myTopics(w http.ResponseWriter, r *http.Request) error {
	return s.topicsBy(w, r, uid(r), `t.status <> 'deleted'`)
}

// userTopics lists the open topics of another person that the viewer may see:
// public ones (unless the author limits them by state), Faves-only ones when
// the author faved the viewer, and club ones in clubs the viewer belongs to.
func (s *svc) userTopics(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	u, err := s.visibleUser(r)
	if err != nil {
		return err
	}
	me := uid(r)
	if u.ID == me {
		return s.myTopics(w, r)
	}
	if private, err := s.privateTo(ctx, u, me); err != nil {
		return err
	} else if private {
		return httpx.OK(w, httpx.NewList([]any{}, ""))
	}
	priv, err := s.app.Privacy(ctx, s.app.DB, u.ID)
	if err != nil {
		return err
	}
	public := true
	if priv.TopicStates.Mode == "include" || priv.TopicStates.Mode == "exclude" {
		var state *string
		if err := s.app.DB.QueryRow(ctx, `select state from users where id=$1`, me).Scan(&state); err != nil {
			return err
		}
		listed := state != nil && slices.Contains(priv.TopicStates.States, *state)
		public = listed == (priv.TopicStates.Mode == "include")
	}
	return s.topicsBy(w, r, u.ID, `t.status = 'active' and t.expires_at > now() and (
		(t.audience = 'everyone' and $5::boolean)
		or (t.audience = 'faves' and exists(select 1 from faves f where f.user_id = $2 and f.fave_id = $1))
		or (t.audience = 'club' and exists(select 1 from club_members cm where cm.club_id = t.club_id and cm.user_id = $1 and cm.status = 'member')))`, public)
}

// ---------- clubs ----------

type ClubLive struct {
	RoomID    string `json:"roomId"`
	Title     string `json:"title"`
	Listeners int    `json:"listeners"`
}

// ClubBrief matches the ClubBrief object in docs/api.md.
type ClubBrief struct {
	ID          string    `json:"id"`
	Name        string    `json:"name"`
	Description string    `json:"description"`
	CoverURL    *string   `json:"coverUrl"`
	Language    string    `json:"language"`
	Category    string    `json:"category"`
	Access      string    `json:"access"`
	MemberCount int       `json:"memberCount"`
	Live        *ClubLive `json:"live"`
	MyRole      *string   `json:"myRole"`
	MyStatus    *string   `json:"myStatus"`
	Muted       bool      `json:"muted"`
	Full        bool      `json:"full"`
}

// clubs lists clubs as the viewer ($1) sees them. where filters on c (the
// club) and m (the viewer's membership, possibly null) and may use $2….
func (s *svc) clubs(ctx context.Context, viewer, where string, args ...any) ([]ClubBrief, error) {
	rows, err := s.app.DB.Query(ctx, `select c.id, c.name, c.description, c.cover_url, c.language, c.category, c.access, c.member_count,
			live.id::text, live.title,
			(select count(*) from room_people p where p.room_id = live.id and p.present and not p.removed)::int,
			m.role, m.status, coalesce(m.notif_muted, false)
		from clubs c
		left join lateral (select r.id, r.title from rooms r where r.club_id = c.id and r.status in ('live','ending')
			order by r.started_at desc limit 1) live on true
		left join club_members m on m.club_id = c.id and m.user_id = $1
		where `+where, append([]any{viewer}, args...)...)
	if err != nil {
		return nil, err
	}
	list, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (ClubBrief, error) {
		var c ClubBrief
		var roomID, title, role, status *string
		var listeners int
		if err := row.Scan(&c.ID, &c.Name, &c.Description, &c.CoverURL, &c.Language, &c.Category, &c.Access, &c.MemberCount,
			&roomID, &title, &listeners, &role, &status, &c.Muted); err != nil {
			return c, err
		}
		if roomID != nil && title != nil {
			c.Live = &ClubLive{RoomID: *roomID, Title: *title, Listeners: listeners}
		}
		c.Full = c.MemberCount >= s.app.Limits().ClubMembersMax
		if status != nil && slices.Contains([]string{"member", "requested", "invited", "banned"}, *status) {
			c.MyStatus = status
			if *status == "member" {
				c.MyRole = role
			}
		}
		return c, nil
	})
	if list == nil {
		list = []ClubBrief{}
	}
	return list, err
}

// userClubs lists the clubs a person belongs to. Private clubs show only to fellow members.
func (s *svc) userClubs(w http.ResponseWriter, r *http.Request) error {
	u, err := s.visibleUser(r)
	if err != nil {
		return err
	}
	if private, err := s.privateTo(r.Context(), u, uid(r)); err != nil {
		return err
	} else if private {
		return httpx.OK(w, httpx.NewList([]ClubBrief{}, ""))
	}
	offset, limit := httpx.Page(r)
	list, err := s.clubs(r.Context(), uid(r), `c.status = 'active'
		and exists(select 1 from club_members x where x.club_id = c.id and x.user_id = $2 and x.status = 'member')
		and (c.access <> 'private' or m.status = 'member') order by c.member_count desc, c.id limit $3 offset $4`, u.ID, limit+1, offset)
	if err != nil {
		return err
	}
	next := httpx.NextOffset(offset, limit, min(len(list), limit+1)-1)
	if len(list) > limit {
		list = list[:limit]
	}
	return httpx.OK(w, httpx.NewList(list, next))
}
