package community

import (
	"context"
	"fmt"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

type liveInfo struct {
	RoomID    string `json:"roomId"`
	Title     string `json:"title"`
	Listeners int    `json:"listeners"`
}

// clubBrief matches ClubBrief in docs/api.md.
type clubBrief struct {
	ID          string    `json:"id"`
	Name        string    `json:"name"`
	Description string    `json:"description"`
	CoverURL    *string   `json:"coverUrl"`
	Language    string    `json:"language"`
	Category    string    `json:"category"`
	Access      string    `json:"access"`
	MemberCount int       `json:"memberCount"`
	Live        *liveInfo `json:"live"`
	MyRole      *string   `json:"myRole"`
	MyStatus    *string   `json:"myStatus"`
	Muted       bool      `json:"muted"`
	Full        bool      `json:"full"` // no room for another member (K1: shown before a join attempt)
}

// club matches Club in docs/api.md.
type club struct {
	clubBrief
	Rules        []string         `json:"rules"`
	Leaders      []core.UserBrief `json:"leaders"`
	RoomStarters string           `json:"roomStarters"`
	SlowModeSec  int              `json:"slowModeSec"`
	RoomsPaused  bool             `json:"roomsPaused"`
	// BanReason is set only for a viewer who is banned from this club (K6).
	BanReason *string `json:"banReason,omitempty"`
	// LeadershipOffered: the leader has been away and this viewer is asked to lead the club (K5).
	LeadershipOffered bool `json:"leadershipOffered,omitempty"`
}

// clubRow is a club as one viewer sees it, plus what handlers need for checks.
type clubRow struct {
	club
	leaderID  string
	memRole   string
	memStatus string // "" | member | requested | invited | banned
}

// role is the viewer's club role, or "" when they are not a member.
func (c *clubRow) role() string {
	if c.memStatus == "member" {
		return c.memRole
	}
	return ""
}

// canRead: members read everything; visitors read public clubs (K2).
func (c *clubRow) canRead() bool {
	return c.memStatus == "member" || (c.Access == "public" && c.memStatus != "banned")
}

const clubCols = `c.id, c.name, c.description, c.cover_url, c.language, c.category, c.access, c.member_count,
	r.id, r.title,
	(select count(*) from room_people p where p.room_id = r.id and p.present and not p.removed and p.role = 'listener')::int as listeners,
	m.role, m.status, coalesce(m.notif_muted, false), c.rules, c.room_starters, c.slow_mode_sec, c.rooms_paused, c.leader_id, m.ban_reason, coalesce(c.leader_offer_to = $1, false)`

const clubFrom = ` from clubs c
	left join lateral (select id, title from rooms where club_id = c.id and status <> 'ended' order by started_at desc limit 1) r on true
	left join club_members m on m.club_id = c.id and m.user_id = $1 `

// queryClubs runs "select <club columns> … <tail>"; $1 is always the viewer.
func (s *svc) queryClubs(ctx context.Context, q core.Querier, viewer, tail string, args ...any) ([]clubRow, error) {
	rows, err := q.Query(ctx, `select `+clubCols+clubFrom+tail, append([]any{viewer}, args...)...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []clubRow
	for rows.Next() {
		var c clubRow
		var roomID, roomTitle, role, status, banReason *string
		var listeners int
		if err := rows.Scan(&c.ID, &c.Name, &c.Description, &c.CoverURL, &c.Language, &c.Category, &c.Access, &c.MemberCount,
			&roomID, &roomTitle, &listeners, &role, &status, &c.Muted, &c.Rules, &c.RoomStarters, &c.SlowModeSec, &c.RoomsPaused, &c.leaderID, &banReason, &c.LeadershipOffered); err != nil {
			return nil, err
		}
		if roomID != nil && roomTitle != nil {
			c.Live = &liveInfo{RoomID: *roomID, Title: *roomTitle, Listeners: listeners}
		}
		if status != nil {
			c.memStatus = *status
			c.MyStatus = status
			if *status == "banned" && banReason != nil && *banReason != "" {
				c.BanReason = banReason
			}
			if role != nil && *status == "member" {
				c.memRole = *role
				c.MyRole = role
			}
		}
		if c.Rules == nil {
			c.Rules = []string{}
		}
		c.Leaders = []core.UserBrief{}
		c.Full = c.MemberCount >= s.app.Cfg.Limits.ClubMembersMax
		out = append(out, c)
	}
	return out, rows.Err()
}

// loadClub returns an active club as the viewer sees it, or 404.
func (s *svc) loadClub(ctx context.Context, q core.Querier, viewer, id string) (*clubRow, error) {
	list, err := s.queryClubs(ctx, q, viewer, `where c.id = $2 and c.status = 'active'`, id)
	if err != nil {
		return nil, err
	}
	if len(list) == 0 {
		return nil, httpx.ErrNotFound
	}
	return &list[0], nil
}

// clubFor is the common start of a club handler: path id → club as the caller sees it.
func (s *svc) clubFor(r *http.Request) (*clubRow, error) {
	id, err := core.PathID(r, "id")
	if err != nil {
		return nil, err
	}
	return s.loadClub(r.Context(), s.app.DB, me(r), id)
}

// withLeaders fills Club.leaders (the leader first, then admins).
func (s *svc) withLeaders(ctx context.Context, c *clubRow) error {
	ids, err := stringIDs(ctx, s.app.DB, `select user_id from club_members where club_id = $1 and status = 'member' and role in ('leader','admin')
		order by case role when 'leader' then 0 else 1 end, joined_at`, c.ID)
	if err != nil {
		return err
	}
	briefs, err := s.app.Briefs(ctx, s.app.DB, ids)
	if err != nil {
		return err
	}
	for _, id := range ids {
		if b, ok := briefs[id]; ok {
			c.Leaders = append(c.Leaders, b)
		}
	}
	return nil
}

func (s *svc) clubRoutes() {
	a := clubsOnly{s.app}
	a.Route("GET /v1/clubs", s.listClubs)
	a.Route("POST /v1/clubs", s.createClub)
	a.Route("GET /v1/clubs/{id}", s.getClub)
	a.Route("PATCH /v1/clubs/{id}", s.patchClub)
	a.Route("DELETE /v1/clubs/{id}", s.deleteClub)
	a.Route("POST /v1/clubs/{id}/join", s.joinClub)
	a.Route("POST /v1/clubs/{id}/leave", s.leaveClub)
	a.Route("POST /v1/clubs/{id}/mute", s.muteClub)
	a.Route("GET /v1/clubs/{id}/topics", s.clubTopics)

	a.Route("GET /v1/clubs/{id}/messages", s.listClubMessages)
	a.Route("POST /v1/clubs/{id}/messages", s.postClubMessage)
	a.Route("DELETE /v1/clubs/{id}/messages/{mid}", s.deleteClubMessage)
	a.Route("PUT /v1/clubs/{id}/messages/{mid}/reaction", s.reactClubMessage)

	a.Route("GET /v1/clubs/{id}/members", s.listMembers)
	a.Route("GET /v1/clubs/{id}/join-requests", s.listJoinRequests)
	a.Route("POST /v1/clubs/{id}/join-requests/{userId}", s.decideJoinRequest)
	a.Route("PATCH /v1/clubs/{id}/members/{userId}", s.patchMember)
	a.Route("DELETE /v1/clubs/{id}/members/{userId}", s.banMemberH)
	a.Route("GET /v1/clubs/{id}/bans", s.listBans)
	a.Route("DELETE /v1/clubs/{id}/bans/{userId}", s.unban)
	a.Route("POST /v1/clubs/{id}/transfer", s.transferClub)
	a.Route("POST /v1/clubs/{id}/leadership-offer", s.answerLeadershipOffer)
	a.Route("POST /v1/clubs/{id}/invite", s.inviteToClub)

	a.Route("GET /v1/clubs/{id}/reports", s.listClubReports)
	a.Route("POST /v1/clubs/{id}/reports/{rid}", s.actOnClubReport)
}

// ---------- lists ----------

// Ranking terms shared by the sections (K1: language, then live activity, then interests).
const (
	rankLanguage  = `(c.language = any($4::text[])) desc`
	rankLive      = `(r.id is not null) desc`
	rankInterests = `exists(select 1 from unnest($5::text[]) i where c.category ilike i or c.name ilike '%' || i || '%' or c.description ilike '%' || i || '%') desc`
	// K1: a club with recent upheld reports (ShyPy moderators acted on them) ranks below one without.
	rankRecord = `(select count(*) from reports rp where rp.club_id = c.id and rp.status = 'actioned' and rp.closed_at > now() - make_interval(days => $8)) asc`
	rankSize   = `c.member_count desc, c.id`
)

func (s *svc) listClubs(w http.ResponseWriter, r *http.Request) error {
	ctx, uid := r.Context(), me(r)
	qs := r.URL.Query()
	section := qs.Get("section")
	if section == "" {
		section = "discover"
	}
	// Visible to this viewer: not banned from it, and not led by someone blocked either way.
	visible := `c.status = 'active' and coalesce(m.status, '') <> 'banned' and ` + core.NotBlockedSQL("c.leader_id", "$1")
	open := ` and (c.access <> 'private' or coalesce(m.status, '') in ('member','invited'))`
	var where, order string
	offset, limit := httpx.Page(r)
	switch section {
	case "live":
		where = visible + open + ` and r.id is not null`
		order = `listeners desc, ` + rankLanguage + `, ` + rankInterests + `, ` + rankRecord + `, ` + rankSize
	case "mine":
		where = `c.status = 'active' and m.status = 'member'`
		order = rankLive + `, m.joined_at desc, ` + rankLanguage + `, ` + rankInterests + `, c.id, $8::int`
	case "discover":
		where = visible + open
		order = rankLanguage + `, ` + rankLive + `, ` + rankRecord + `, ` + rankInterests + `, ` + rankSize
	case "suggested":
		// K1: three suggestions based on interests for someone with no clubs.
		where = visible + ` and c.access <> 'private' and m.user_id is null`
		order = rankInterests + `, ` + rankLanguage + `, ` + rankRecord + `, ` + rankLive + `, ` + rankSize
		offset, limit = 0, 3
	default:
		return httpx.Validation("section", "Unknown section.")
	}
	var langs, interests []string
	if err := s.app.DB.QueryRow(ctx, `select coalesce(array(select jsonb_array_elements(languages)->>'code'), '{}'), interests from users where id = $1`, uid).Scan(&langs, &interests); err != nil {
		return err
	}
	tail := `where ` + where + ` and ($2 = '' or c.category = $2) and ($3 = '' or c.name ilike $3 or c.description ilike $3)
		order by ` + order + ` limit $6 offset $7`
	list, err := s.queryClubs(ctx, s.app.DB, uid, tail, qs.Get("category"), likePattern(qs.Get("q")), langs, interests, limit, offset, s.app.Cfg.Limits.ClubRecordDays)
	if err != nil {
		return err
	}
	items := make([]clubBrief, 0, len(list))
	for _, c := range list {
		items = append(items, c.clubBrief)
	}
	next := ""
	if section != "suggested" {
		next = httpx.NextOffset(offset, limit, len(items))
	}
	return httpx.OK(w, httpx.NewList(items, next))
}

// ---------- create / edit ----------

// presetClubRules mirrors GET /v1/meta presetClubRules (account package); anything else counts as a custom rule.
var presetClubRules = []string{
	"Be kind and respectful.",
	"No sexual content.",
	"No hate or harassment.",
	"Don't share personal details such as phone numbers or addresses.",
	"No recording of rooms or calls.",
	"No spam or self-promotion.",
	"Stay on topic.",
	"Listen when others are speaking.",
}

var (
	reLanguage = regexp.MustCompile(`^[a-z]{2,3}$`)
	reCategory = regexp.MustCompile(`^[a-z0-9_]{1,30}$`)
)

type clubInput struct {
	Name          *string   `json:"name"`
	Description   *string   `json:"description"`
	CoverUploadID *string   `json:"coverUploadId"`
	Language      *string   `json:"language"`
	Category      *string   `json:"category"`
	Access        *string   `json:"access"`
	RoomStarters  *string   `json:"roomStarters"`
	Rules         *[]string `json:"rules"`
	SlowModeSec   *int      `json:"slowModeSec"`
	RoomsPaused   *bool     `json:"roomsPaused"`
}

// validate checks the fields that are present and normalises them in place.
func (in *clubInput) validate(s *svc) error {
	l := s.app.Cfg.Limits
	if in.Name != nil {
		*in.Name = strings.TrimSpace(*in.Name)
		if err := core.CheckText(*in.Name, core.TextRule{Field: "name", Min: l.ClubNameMin, Max: l.ClubNameMax}); err != nil {
			return err
		}
	}
	if in.Description != nil {
		*in.Description = strings.TrimSpace(*in.Description)
		if err := core.CheckText(*in.Description, core.TextRule{Field: "description", Max: l.ClubDescMax}); err != nil {
			return err
		}
	}
	if in.Language != nil && !reLanguage.MatchString(*in.Language) {
		return httpx.Validation("language", "Choose a language.")
	}
	if in.Category != nil && !reCategory.MatchString(*in.Category) {
		return httpx.Validation("category", "Choose a category.")
	}
	if in.Access != nil && !slices.Contains([]string{"public", "request", "private"}, *in.Access) {
		return httpx.Validation("access", "Choose public, request or private.")
	}
	if in.RoomStarters != nil && !slices.Contains([]string{"members", "admins", "leader"}, *in.RoomStarters) {
		return httpx.Validation("roomStarters", "Choose members, admins or leader.")
	}
	if in.Rules != nil {
		rules, custom := []string{}, 0
		for _, rule := range *in.Rules {
			rule = strings.TrimSpace(rule)
			if rule == "" || slices.Contains(rules, rule) {
				continue
			}
			if !slices.Contains(presetClubRules, rule) {
				custom++
				if err := core.CheckText(rule, core.TextRule{Field: "rules", Min: 1, Max: s.app.Cfg.Limits.ClubRuleMax}); err != nil {
					return err
				}
			}
			rules = append(rules, rule)
		}
		if custom > l.ClubCustomRulesMax {
			return httpx.Validation("rules", fmt.Sprintf("Add up to %d rules of your own.", l.ClubCustomRulesMax))
		}
		*in.Rules = rules
	}
	if in.SlowModeSec != nil && *in.SlowModeSec != 0 && (*in.SlowModeSec < s.app.Cfg.Limits.SlowModeMinSec || *in.SlowModeSec > s.app.Cfg.Limits.SlowModeMaxSec) {
		return httpx.Validation("slowModeSec", fmt.Sprintf("Slow mode is off (0) or %d to %d seconds.", s.app.Cfg.Limits.SlowModeMinSec, s.app.Cfg.Limits.SlowModeMaxSec))
	}
	return nil
}

// coverURL resolves a cover upload that belongs to the user.
func (s *svc) coverURL(ctx context.Context, q core.Querier, userID, uploadID string) (string, error) {
	if !core.IsUUID(uploadID) {
		return "", httpx.Validation("coverUploadId", "Upload the cover again.")
	}
	var url, status string
	err := q.QueryRow(ctx, `select url, status from uploads where id = $1 and user_id = $2 and purpose = 'cover'`, uploadID, userID).Scan(&url, &status)
	if core.IsNoRows(err) {
		return "", httpx.Validation("coverUploadId", "Upload the cover again.")
	}
	if err != nil {
		return "", err
	}
	if status == "rejected" {
		return "", httpx.ContentRejected("This image breaks our community rules.")
	}
	return url, nil
}

func notEligible(reason, message string) *httpx.Error {
	return httpx.ErrD(http.StatusForbidden, "not_eligible", message, map[string]string{"reason": reason})
}

// ledLimit returns how many clubs the user may lead and whether they already lead that many.
func (s *svc) ledLimit(ctx context.Context, q core.Querier, userID string) (limit int, plus, reached bool, err error) {
	var led int
	err = q.QueryRow(ctx, `select u.plan_tier = 'plus', (select count(*) from clubs where leader_id = u.id and status = 'active')::int
		from users u where u.id = $1`, userID).Scan(&plus, &led)
	limit = s.app.Cfg.Limits.FreeClubsLed
	if plus {
		limit = s.app.Cfg.Limits.PlusClubsLed
	}
	return limit, plus, led >= limit, err
}

func (s *svc) createClub(w http.ResponseWriter, r *http.Request) error {
	ctx, uid := r.Context(), me(r)
	var in clubInput
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if in.Name == nil {
		return httpx.Validation("name", "Give your club a name.")
	}
	if err := in.validate(s); err != nil {
		return err
	}
	l := s.app.Cfg.Limits
	or := func(p *string, def string) string {
		if p != nil {
			return *p
		}
		return def
	}
	rules := []string{}
	if in.Rules != nil {
		rules = *in.Rules
	}
	var id string
	err := s.app.Tx(ctx, func(tx pgx.Tx) error {
		// The user row lock serialises two creations so the led-club limit cannot be raced.
		var oldEnough, lowRating, restricted bool
		err := tx.QueryRow(ctx, `select u.created_at <= now() - make_interval(days => $2),
				coalesce(u.rating_count >= $3 and u.rating_avg::float8 < $4, false),
				exists(select 1 from restrictions x where x.user_id = u.id and x.active and x.level <> 'warning' and (x.ends_at is null or x.ends_at > now()))
			from users u where u.id = $1 for update of u`, uid, l.ClubMinAccountDays, l.RatingMinCount, l.ClubMinRating).Scan(&oldEnough, &lowRating, &restricted)
		if err != nil {
			return err
		}
		switch {
		case !oldEnough:
			return notEligible("account_age", fmt.Sprintf("Your account must be %d days old to create a club.", l.ClubMinAccountDays))
		case lowRating:
			return notEligible("rating", fmt.Sprintf("You need a rating of %.1f or higher to create a club.", l.ClubMinRating))
		case restricted:
			return notEligible("restricted", "You can't create a club while your account is restricted.")
		}
		limit, plus, reached, err := s.ledLimit(ctx, tx, uid)
		if err != nil {
			return err
		}
		if reached {
			return httpx.ErrD(http.StatusTooManyRequests, "limit_reached", fmt.Sprintf("You can lead up to %d clubs.", limit),
				map[string]any{"limit": limit, "resetsAt": nil, "plusRemoves": !plus})
		}
		var cover *string
		if in.CoverUploadID != nil && *in.CoverUploadID != "" {
			url, err := s.coverURL(ctx, tx, uid, *in.CoverUploadID)
			if err != nil {
				return err
			}
			cover = &url
		}
		err = tx.QueryRow(ctx, `insert into clubs(name, description, cover_url, language, category, access, room_starters, rules, leader_id, member_count)
			values($1,$2,$3,$4,$5,$6,$7,$8,$9,1) returning id`,
			*in.Name, or(in.Description, ""), cover, or(in.Language, "en"), or(in.Category, "other"), or(in.Access, "public"),
			or(in.RoomStarters, "admins"), rules, uid).Scan(&id)
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `insert into club_members(club_id, user_id, role, status) values($1,$2,'leader','member')`, id, uid)
		return err
	})
	if err != nil {
		return err
	}
	c, err := s.loadClub(ctx, s.app.DB, uid, id)
	if err != nil {
		return err
	}
	if err := s.withLeaders(ctx, c); err != nil {
		return err
	}
	return httpx.OK(w, c.club)
}

func (s *svc) getClub(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	c, err := s.clubFor(r)
	if err != nil {
		return err
	}
	if err := s.withLeaders(ctx, c); err != nil {
		return err
	}
	if c.role() == "leader" {
		// Feeds the "leader inactive for 60 days" rule; at most one write an hour.
		_, _ = s.app.DB.Exec(ctx, `update clubs set leader_active_at = now() where id = $1 and leader_active_at < now() - interval '1 hour'`, c.ID)
	}
	return httpx.OK(w, c.club)
}

func (s *svc) patchClub(w http.ResponseWriter, r *http.Request) error {
	ctx, uid := r.Context(), me(r)
	c, err := s.clubFor(r)
	if err != nil {
		return err
	}
	var in clubInput
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if err := in.validate(s); err != nil {
		return err
	}
	// K5: admins may pause new rooms; everything else is "edit club details and access" (leader).
	details := in.Name != nil || in.Description != nil || in.CoverUploadID != nil || in.Language != nil || in.Category != nil ||
		in.Access != nil || in.RoomStarters != nil || in.Rules != nil || in.SlowModeSec != nil
	if details && !can(c.role(), permEditClub) {
		return httpx.ErrForbidden
	}
	if in.RoomsPaused != nil && !can(c.role(), permEndAnyRoom) {
		return httpx.ErrForbidden
	}
	if !details && in.RoomsPaused == nil {
		return httpx.Validation("body", "Nothing to change.")
	}
	sets, args := []string{}, []any{c.ID}
	set := func(col string, v any) {
		args = append(args, v)
		sets = append(sets, fmt.Sprintf("%s = $%d", col, len(args)))
	}
	if in.Name != nil {
		set("name", *in.Name)
	}
	if in.Description != nil {
		set("description", *in.Description)
	}
	if in.CoverUploadID != nil {
		if *in.CoverUploadID == "" {
			set("cover_url", nil)
		} else {
			url, err := s.coverURL(ctx, s.app.DB, uid, *in.CoverUploadID)
			if err != nil {
				return err
			}
			set("cover_url", url)
		}
	}
	if in.Language != nil {
		set("language", *in.Language)
	}
	if in.Category != nil {
		set("category", *in.Category)
	}
	if in.Access != nil {
		set("access", *in.Access)
	}
	if in.RoomStarters != nil {
		set("room_starters", *in.RoomStarters)
	}
	if in.Rules != nil {
		set("rules", *in.Rules)
	}
	if in.SlowModeSec != nil {
		set("slow_mode_sec", *in.SlowModeSec)
	}
	if in.RoomsPaused != nil {
		set("rooms_paused", *in.RoomsPaused)
	}
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `update clubs set `+strings.Join(sets, ", ")+` where id = $1 and status = 'active'`, args...); err != nil {
			return err
		}
		return audit(ctx, tx, uid, "club.edit", "club", c.ID, map[string]any{"fields": sets})
	})
	if err != nil {
		return err
	}
	if c, err = s.loadClub(ctx, s.app.DB, uid, c.ID); err != nil {
		return err
	}
	if err := s.withLeaders(ctx, c); err != nil {
		return err
	}
	return httpx.OK(w, c.club)
}

// deleteClub starts the 7-day removal (K6): the leader types the club name to confirm.
func (s *svc) deleteClub(w http.ResponseWriter, r *http.Request) error {
	ctx, uid := r.Context(), me(r)
	c, err := s.clubFor(r)
	if err != nil {
		return err
	}
	if !can(c.role(), permTransferDelete) {
		return httpx.ErrForbidden
	}
	var in struct {
		ConfirmName string `json:"confirmName"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if strings.TrimSpace(in.ConfirmName) != c.Name {
		return httpx.Validation("confirmName", "Type the club name exactly to confirm.")
	}
	var roomIDs []string
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `update clubs set status = 'deleting', delete_at = now() + make_interval(days => $2) where id = $1 and status = 'active'`, c.ID, s.app.Cfg.Limits.ClubDeleteDays)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return httpx.ErrNotFound
		}
		if roomIDs, err = stringIDs(ctx, tx, `select id from rooms where club_id = $1 and status <> 'ended'`, c.ID); err != nil {
			return err
		}
		return audit(ctx, tx, uid, "club.delete", "club", c.ID, map[string]any{"name": c.Name})
	})
	if err != nil {
		return err
	}
	for _, id := range roomIDs {
		if err := s.endRoom(ctx, id, "club_deleted", false); err != nil {
			return err
		}
	}
	members, err := s.memberIDs(ctx, c.ID, false)
	if err != nil {
		return err
	}
	text := fmt.Sprintf("%s was deleted by its leader. Its chat and topics will be removed in %d days.", c.Name, s.app.Cfg.Limits.ClubDeleteDays)
	textHI := fmt.Sprintf("%s को उसके लीडर ने हटा दिया है। इसकी चैट और टॉपिक %d दिन में हटा दिए जाएँगे।", c.Name, s.app.Cfg.Limits.ClubDeleteDays)
	s.fanout(members, func(ctx context.Context, id string) {
		s.app.Notify(ctx, core.Notice{UserID: id, Kind: "club_role", Text: text, TextHI: textHI, NoPush: true, Target: &core.Target{Type: "clubs", ID: c.ID}})
	})
	return httpx.NoContent(w)
}

// memberIDs lists the members of a club; unmutedOnly leaves out people who muted its notifications.
func (s *svc) memberIDs(ctx context.Context, clubID string, unmutedOnly bool) ([]string, error) {
	return stringIDs(ctx, s.app.DB, `select user_id from club_members where club_id = $1 and status = 'member' and (not $2 or not notif_muted)`, clubID, unmutedOnly)
}

// ---------- join / leave / mute ----------

func (s *svc) briefAfter(w http.ResponseWriter, r *http.Request, clubID string) error {
	c, err := s.loadClub(r.Context(), s.app.DB, me(r), clubID)
	if err != nil {
		return err
	}
	return httpx.OK(w, c.clubBrief)
}

// addMember makes the user a member (or records a join request) inside tx.
// The caller holds the club row lock, so the member count and the cap cannot race.
func (s *svc) addMember(ctx context.Context, tx pgx.Tx, clubID, userID, status string) error {
	if status == "member" {
		var count int
		if err := tx.QueryRow(ctx, `select member_count from clubs where id = $1`, clubID).Scan(&count); err != nil {
			return err
		}
		if count >= s.app.Cfg.Limits.ClubMembersMax {
			return httpx.Conflict("club_full", "This club is full.")
		}
		if _, err := tx.Exec(ctx, `update clubs set member_count = member_count + 1 where id = $1`, clubID); err != nil {
			return err
		}
	}
	_, err := tx.Exec(ctx, `insert into club_members(club_id, user_id, role, status) values($1,$2,'member',$3)
		on conflict (club_id, user_id) do update set status = excluded.status, role = 'member', joined_at = now(), muted_until = null, ban_reason = null`, clubID, userID, status)
	return err
}

func (s *svc) joinClub(w http.ResponseWriter, r *http.Request) error {
	ctx, uid := r.Context(), me(r)
	id, err := core.PathID(r, "id")
	if err != nil {
		return err
	}
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		var access string
		err := tx.QueryRow(ctx, `select access from clubs where id = $1 and status = 'active' for update`, id).Scan(&access)
		if core.IsNoRows(err) {
			return httpx.ErrNotFound
		}
		if err != nil {
			return err
		}
		m, err := s.membership(ctx, tx, id, uid, true)
		if err != nil {
			return err
		}
		status := "member"
		switch {
		case m.Status == "banned":
			return forbidden("banned", "You were banned from this club.")
		case m.Status == "member":
			return nil
		case m.Status == "invited" || access == "public":
		case access == "request":
			if m.Status == "requested" {
				return nil
			}
			status = "requested"
		default:
			return forbidden("invite_only", "This club is private. You need an invite to join.")
		}
		return s.addMember(ctx, tx, id, uid, status)
	})
	if err != nil {
		return err
	}
	return s.briefAfter(w, r, id)
}

func (s *svc) leaveClub(w http.ResponseWriter, r *http.Request) error {
	ctx, uid := r.Context(), me(r)
	id, err := core.PathID(r, "id")
	if err != nil {
		return err
	}
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `select 1 from clubs where id = $1 for update`, id); err != nil {
			return err
		}
		m, err := s.membership(ctx, tx, id, uid, true)
		if err != nil {
			return err
		}
		switch {
		case m.Status == "" || m.Status == "banned":
			return nil // a ban stays on record so the person cannot rejoin
		case m.Status == "member" && m.Role == "leader":
			return httpx.Conflict("leader_must_transfer", "Transfer leadership or delete the club before leaving.")
		}
		if _, err := tx.Exec(ctx, `delete from club_members where club_id = $1 and user_id = $2`, id, uid); err != nil {
			return err
		}
		if m.Status == "member" {
			_, err = tx.Exec(ctx, `update clubs set member_count = greatest(member_count - 1, 0) where id = $1`, id)
		}
		return err
	})
	if err != nil {
		return err
	}
	return s.briefAfter(w, r, id)
}

func (s *svc) muteClub(w http.ResponseWriter, r *http.Request) error {
	ctx, uid := r.Context(), me(r)
	id, err := core.PathID(r, "id")
	if err != nil {
		return err
	}
	var in struct {
		Muted *bool `json:"muted"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if in.Muted == nil {
		return httpx.Validation("muted", "Say whether to mute.")
	}
	tag, err := s.app.DB.Exec(ctx, `update club_members set notif_muted = $3 where club_id = $1 and user_id = $2 and status = 'member'`, id, uid, *in.Muted)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return httpx.ErrForbidden
	}
	return s.briefAfter(w, r, id)
}

// ---------- club topics ----------

// topic matches Topic in docs/api.md (the talk package owns topics; this is the club tab's read view).
type topic struct {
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
	CommentCount    int            `json:"commentCount"`
	LikeCount       int            `json:"likeCount"`
	LikedByMe       bool           `json:"likedByMe"`
	Mine            bool           `json:"mine"`
	WakeAt          *time.Time     `json:"wakeAt"`
	CreatedAt       time.Time      `json:"createdAt"`
	ExpiresAt       time.Time      `json:"expiresAt"`
}

func (s *svc) clubTopics(w http.ResponseWriter, r *http.Request) error {
	ctx, uid := r.Context(), me(r)
	c, err := s.clubFor(r)
	if err != nil {
		return err
	}
	if !c.canRead() {
		return httpx.ErrForbidden
	}
	offset, limit := httpx.Page(r)
	rows, err := s.app.DB.Query(ctx, `select t.id, t.author_id, t.body, t.language, t.category, t.audience, t.club_id, t.calls_allowed, t.comments_allowed,
			coalesce(t.promoted_until > now(), false), t.promo_design, t.promoted_until, t.status, t.comment_count, t.like_count,
			exists(select 1 from topic_likes l where l.topic_id = t.id and l.user_id = $1), t.wake_at, t.created_at, t.expires_at
		from topics t
		where t.club_id = $2 and t.status = 'active' and t.expires_at > now()
		  and not exists(select 1 from topic_hides h where h.topic_id = t.id and h.user_id = $1)
		  and `+core.NotBlockedSQL("t.author_id", "$1")+`
		order by t.created_at desc, t.id limit $3 offset $4`, uid, c.ID, limit, offset)
	if err != nil {
		return err
	}
	defer rows.Close()
	var list []topic
	var authors []string
	for rows.Next() {
		var t topic
		if err := rows.Scan(&t.ID, &t.Author.ID, &t.Text, &t.Language, &t.Category, &t.Audience, &t.ClubID, &t.CallsAllowed, &t.CommentsAllowed,
			&t.Promoted, &t.PromoDesign, &t.PromotedUntil, &t.Status, &t.CommentCount, &t.LikeCount, &t.LikedByMe, &t.WakeAt, &t.CreatedAt, &t.ExpiresAt); err != nil {
			return err
		}
		t.Mine = t.Author.ID == uid
		list = append(list, t)
		authors = append(authors, t.Author.ID)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	briefs, err := s.app.Briefs(ctx, s.app.DB, authors)
	if err != nil {
		return err
	}
	items := make([]topic, 0, len(list))
	for _, t := range list {
		if b, ok := briefs[t.Author.ID]; ok {
			t.Author = b
			items = append(items, t)
		}
	}
	return httpx.OK(w, httpx.NewList(items, httpx.NextOffset(offset, limit, len(list))))
}
