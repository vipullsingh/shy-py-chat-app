package community

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// member matches Member in docs/api.md.
type member struct {
	User       core.UserBrief `json:"user"`
	Role       string         `json:"role"`
	JoinedAt   time.Time      `json:"joinedAt"`
	MutedUntil *time.Time     `json:"mutedUntil"`
}

// membership is one club_members row; the zero value means "no row".
type membership struct {
	Role, Status string
	MutedUntil   *time.Time
}

// role is "" unless the person is a full member.
func (m membership) role() string {
	if m.Status == "member" {
		return m.Role
	}
	return ""
}

func (s *svc) membership(ctx context.Context, q core.Querier, clubID, userID string, lock bool) (membership, error) {
	var m membership
	sql := `select role, status, muted_until from club_members where club_id = $1 and user_id = $2`
	if lock {
		sql += ` for update`
	}
	err := q.QueryRow(ctx, sql, clubID, userID).Scan(&m.Role, &m.Status, &m.MutedUntil)
	if core.IsNoRows(err) {
		return membership{}, nil
	}
	return m, err
}

// pathUser reads the {userId} path value.
func pathUser(r *http.Request) (string, error) { return core.PathID(r, "userId") }

func (s *svc) listMembers(w http.ResponseWriter, r *http.Request) error {
	ctx, uid := r.Context(), me(r)
	c, err := s.clubFor(r)
	if err != nil {
		return err
	}
	if !c.canRead() {
		return httpx.ErrForbidden
	}
	role := r.URL.Query().Get("role")
	if role != "" && roleRank[role] == 0 {
		return httpx.Validation("role", "Unknown role.")
	}
	offset, limit := httpx.Page(r)
	rows, err := s.app.DB.Query(ctx, `select m.user_id, m.role, m.joined_at, case when m.muted_until > now() then m.muted_until end
		from club_members m join users u on u.id = m.user_id
		where m.club_id = $2 and m.status = 'member' and u.status = 'active' and `+core.NotBlockedSQL("m.user_id", "$1")+`
		  and ($3 = '' or m.role = $3) and ($4 = '' or u.nickname ilike $4)
		order by case m.role when 'leader' then 0 when 'admin' then 1 else 2 end, m.joined_at, m.user_id
		limit $5 offset $6`, uid, c.ID, role, likePattern(r.URL.Query().Get("q")), limit, offset)
	if err != nil {
		return err
	}
	defer rows.Close()
	var list []member
	var ids []string
	for rows.Next() {
		var m member
		if err := rows.Scan(&m.User.ID, &m.Role, &m.JoinedAt, &m.MutedUntil); err != nil {
			return err
		}
		list = append(list, m)
		ids = append(ids, m.User.ID)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	briefs, err := s.app.Briefs(ctx, s.app.DB, ids)
	if err != nil {
		return err
	}
	items := make([]member, 0, len(list))
	for _, m := range list {
		if b, ok := briefs[m.User.ID]; ok {
			m.User = b
			items = append(items, m)
		}
	}
	return httpx.OK(w, httpx.NewList(items, httpx.NextOffset(offset, limit, len(list))))
}

// userAt is a person with a timestamp: join requests ({user, at}) and bans ({user, reason, at}).
type userAt struct {
	User   core.UserBrief `json:"user"`
	Reason *string        `json:"reason,omitempty"`
	At     time.Time      `json:"at"`
}

// listByStatus lists club_members rows in one status (requested or banned) for people who may moderate.
func (s *svc) listByStatus(w http.ResponseWriter, r *http.Request, status string, need permission) error {
	ctx := r.Context()
	c, err := s.clubFor(r)
	if err != nil {
		return err
	}
	if !can(c.role(), need) {
		return httpx.ErrForbidden
	}
	offset, limit := httpx.Page(r)
	rows, err := s.app.DB.Query(ctx, `select user_id, ban_reason, joined_at from club_members where club_id = $1 and status = $2
		order by joined_at, user_id limit $3 offset $4`, c.ID, status, limit, offset)
	if err != nil {
		return err
	}
	defer rows.Close()
	var list []userAt
	var ids []string
	for rows.Next() {
		var u userAt
		if err := rows.Scan(&u.User.ID, &u.Reason, &u.At); err != nil {
			return err
		}
		if status != "banned" {
			u.Reason = nil
		}
		list = append(list, u)
		ids = append(ids, u.User.ID)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	briefs, err := s.app.Briefs(ctx, s.app.DB, ids)
	if err != nil {
		return err
	}
	items := make([]userAt, 0, len(list))
	for _, u := range list {
		if b, ok := briefs[u.User.ID]; ok {
			u.User = b
			items = append(items, u)
		}
	}
	return httpx.OK(w, httpx.NewList(items, httpx.NextOffset(offset, limit, len(list))))
}

func (s *svc) listJoinRequests(w http.ResponseWriter, r *http.Request) error {
	return s.listByStatus(w, r, "requested", permApproveJoins)
}

func (s *svc) listBans(w http.ResponseWriter, r *http.Request) error {
	return s.listByStatus(w, r, "banned", permModerate)
}

func (s *svc) decideJoinRequest(w http.ResponseWriter, r *http.Request) error {
	ctx, uid := r.Context(), me(r)
	c, err := s.clubFor(r)
	if err != nil {
		return err
	}
	target, err := pathUser(r)
	if err != nil {
		return err
	}
	if !can(c.role(), permApproveJoins) {
		return httpx.ErrForbidden
	}
	var in struct {
		Approve *bool `json:"approve"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if in.Approve == nil {
		return httpx.Validation("approve", "Approve or decline the request.")
	}
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `select 1 from clubs where id = $1 for update`, c.ID); err != nil {
			return err
		}
		m, err := s.membership(ctx, tx, c.ID, target, true)
		if err != nil {
			return err
		}
		if m.Status != "requested" {
			return httpx.ErrNotFound
		}
		if *in.Approve {
			if err := s.addMember(ctx, tx, c.ID, target, "member"); err != nil {
				return err
			}
		} else if _, err := tx.Exec(ctx, `delete from club_members where club_id = $1 and user_id = $2`, c.ID, target); err != nil {
			return err
		}
		return audit(ctx, tx, uid, "club.join_request", "user", target, map[string]any{"clubId": c.ID, "approve": *in.Approve})
	})
	if err != nil {
		return err
	}
	if *in.Approve {
		// A decline is silent, like every other decline in ShyPy.
		s.app.Go(func(ctx context.Context) {
			s.app.Notify(ctx, core.Notice{UserID: target, Kind: "club_role", Text: "You're now a member of " + c.Name + ".", TextHI: "अब आप " + c.Name + " के सदस्य हैं।",
				Target: &core.Target{Type: "club", ID: c.ID}, NoPush: true})
		})
	}
	return httpx.NoContent(w)
}

var muteDurations = map[string]time.Duration{"1h": time.Hour, "1d": 24 * time.Hour, "7d": 7 * 24 * time.Hour}

// moderationTarget locks the target's membership and checks the actor outranks them.
func (s *svc) moderationTarget(ctx context.Context, tx pgx.Tx, clubID, actorRole, target string) (membership, error) {
	m, err := s.membership(ctx, tx, clubID, target, true)
	if err != nil {
		return m, err
	}
	if m.Status != "member" {
		return m, httpx.ErrNotFound
	}
	if !can(actorRole, permModerate) || !outranks(actorRole, m.Role) {
		return m, httpx.ErrForbidden
	}
	return m, nil
}

// muteMember stops a member sending in the club chat for d (nil lifts the mute).
func (s *svc) muteMember(ctx context.Context, tx pgx.Tx, clubID, actor, actorRole, target string, d *time.Duration) error {
	if _, err := s.moderationTarget(ctx, tx, clubID, actorRole, target); err != nil {
		return err
	}
	var until *time.Time
	if d != nil {
		t := s.app.Now().Add(*d).UTC()
		until = &t
	}
	if _, err := tx.Exec(ctx, `update club_members set muted_until = $3 where club_id = $1 and user_id = $2`, clubID, target, until); err != nil {
		return err
	}
	return audit(ctx, tx, actor, "club.mute", "user", target, map[string]any{"clubId": clubID, "until": until})
}

// banMember bans a member inside tx and returns the live rooms they were taken out of.
func (s *svc) banMember(ctx context.Context, tx pgx.Tx, clubID, actor, actorRole, target, reason string) (rooms []string, err error) {
	if _, err := tx.Exec(ctx, `select 1 from clubs where id = $1 for update`, clubID); err != nil {
		return nil, err
	}
	if _, err := s.moderationTarget(ctx, tx, clubID, actorRole, target); err != nil {
		return nil, err
	}
	if _, err := tx.Exec(ctx, `update club_members set status = 'banned', role = 'member', ban_reason = $3, muted_until = null, joined_at = now()
		where club_id = $1 and user_id = $2`, clubID, target, reason); err != nil {
		return nil, err
	}
	if _, err := tx.Exec(ctx, `update clubs set member_count = greatest(member_count - 1, 0) where id = $1`, clubID); err != nil {
		return nil, err
	}
	rooms, err = stringIDs(ctx, tx, `update room_people p set removed = true, present = false, left_at = now()
		from rooms r where r.id = p.room_id and r.club_id = $1 and r.status <> 'ended' and p.user_id = $2 and not p.removed returning p.room_id`, clubID, target)
	if err != nil {
		return nil, err
	}
	return rooms, audit(ctx, tx, actor, "club.ban", "user", target, map[string]any{"clubId": clubID, "reason": reason})
}

// afterBan tells the banned member why (K6) and settles the rooms they were in.
func (s *svc) afterBan(clubID, clubName, target, reason string, rooms []string) {
	s.app.Go(func(ctx context.Context) {
		text, textHI := "You were banned from "+clubName+".", "आपको "+clubName+" से प्रतिबंधित कर दिया गया है।"
		if reason = strings.TrimRight(strings.TrimSpace(reason), ".।"); reason != "" {
			text += " Reason: " + reason + "."
			textHI += " कारण: " + reason + "।"
		}
		text += " You can appeal to ShyPy from Help and support."
		textHI += " आप सहायता अनुभाग से ShyPy के पास अपील कर सकते हैं।"
		s.app.Notify(ctx, core.Notice{UserID: target, Kind: "moderation", Text: text, TextHI: textHI, Target: &core.Target{Type: "club", ID: clubID}, Sticky: true})
		for _, roomID := range rooms {
			s.app.Hub.Send(target, "room.removed", map[string]string{"roomId": roomID, "reason": "banned"})
			s.settleRoom(ctx, roomID)
		}
	})
}

func (s *svc) cleanReason(reason string) (string, error) {
	reason = strings.TrimSpace(reason)
	if err := core.CheckText(reason, core.TextRule{Field: "reason", Min: 1, Max: s.app.Limits().ClubBanReasonMax}); err != nil {
		return "", err
	}
	return reason, nil
}

func (s *svc) patchMember(w http.ResponseWriter, r *http.Request) error {
	ctx, uid := r.Context(), me(r)
	c, err := s.clubFor(r)
	if err != nil {
		return err
	}
	target, err := pathUser(r)
	if err != nil {
		return err
	}
	var in struct {
		Role    *string         `json:"role"`
		MuteFor json.RawMessage `json:"muteFor"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if in.Role == nil && len(in.MuteFor) == 0 {
		return httpx.Validation("body", "Nothing to change.")
	}
	if in.Role != nil && !slices.Contains([]string{"admin", "member"}, *in.Role) {
		return httpx.Validation("role", "Choose admin or member.")
	}
	var mute *time.Duration
	if len(in.MuteFor) > 0 && string(in.MuteFor) != "null" {
		var key string
		_ = json.Unmarshal(in.MuteFor, &key)
		d, ok := muteDurations[key]
		if !ok {
			return httpx.Validation("muteFor", "Choose 1h, 1d or 7d.")
		}
		mute = &d
	}
	roleChanged := false
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		if in.Role != nil {
			if !can(c.role(), permManageAdmins) {
				return httpx.ErrForbidden
			}
			// The club row lock serialises role changes so the admin cap holds.
			if _, err := tx.Exec(ctx, `select 1 from clubs where id = $1 for update`, c.ID); err != nil {
				return err
			}
			m, err := s.membership(ctx, tx, c.ID, target, true)
			if err != nil {
				return err
			}
			if m.Status != "member" {
				return httpx.ErrNotFound
			}
			if m.Role == "leader" {
				return httpx.ErrForbidden
			}
			if m.Role != *in.Role {
				if *in.Role == "admin" {
					var admins int
					if err := tx.QueryRow(ctx, `select count(*) from club_members where club_id = $1 and status = 'member' and role = 'admin'`, c.ID).Scan(&admins); err != nil {
						return err
					}
					if admins >= s.app.Limits().ClubAdminsMax {
						return httpx.Conflict("admins_full", fmt.Sprintf("A club can have up to %d admins.", s.app.Limits().ClubAdminsMax))
					}
				}
				if _, err := tx.Exec(ctx, `update club_members set role = $3 where club_id = $1 and user_id = $2`, c.ID, target, *in.Role); err != nil {
					return err
				}
				if err := audit(ctx, tx, uid, "club.role", "user", target, map[string]any{"clubId": c.ID, "role": *in.Role}); err != nil {
					return err
				}
				roleChanged = true
			}
		}
		if len(in.MuteFor) > 0 {
			return s.muteMember(ctx, tx, c.ID, uid, c.role(), target, mute)
		}
		return nil
	})
	if err != nil {
		return err
	}
	if roleChanged {
		text, textHI := "You're now an admin of "+c.Name+".", "अब आप "+c.Name+" के एडमिन हैं।"
		if *in.Role == "member" {
			text, textHI = "You're no longer an admin of "+c.Name+".", "अब आप "+c.Name+" के एडमिन नहीं हैं।"
		}
		s.app.Go(func(ctx context.Context) {
			s.app.Notify(ctx, core.Notice{UserID: target, Kind: "club_role", Text: text, TextHI: textHI, Target: &core.Target{Type: "club", ID: c.ID}, NoPush: true})
		})
	}
	var m member
	err = s.app.DB.QueryRow(ctx, `select role, joined_at, case when muted_until > now() then muted_until end from club_members
		where club_id = $1 and user_id = $2 and status = 'member'`, c.ID, target).Scan(&m.Role, &m.JoinedAt, &m.MutedUntil)
	if err != nil {
		return err
	}
	b, ok, err := s.app.Brief(ctx, s.app.DB, target)
	if err != nil {
		return err
	}
	if !ok {
		return httpx.ErrNotFound
	}
	m.User = b
	return httpx.OK(w, m)
}

func (s *svc) banMemberH(w http.ResponseWriter, r *http.Request) error {
	ctx, uid := r.Context(), me(r)
	c, err := s.clubFor(r)
	if err != nil {
		return err
	}
	target, err := pathUser(r)
	if err != nil {
		return err
	}
	if !can(c.role(), permModerate) {
		return httpx.ErrForbidden
	}
	var in struct {
		Reason string `json:"reason"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	reason, err := s.cleanReason(in.Reason)
	if err != nil {
		return err
	}
	var rooms []string
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		rooms, err = s.banMember(ctx, tx, c.ID, uid, c.role(), target, reason)
		return err
	})
	if err != nil {
		return err
	}
	s.afterBan(c.ID, c.Name, target, reason, rooms)
	return httpx.NoContent(w)
}

func (s *svc) unban(w http.ResponseWriter, r *http.Request) error {
	ctx, uid := r.Context(), me(r)
	c, err := s.clubFor(r)
	if err != nil {
		return err
	}
	target, err := pathUser(r)
	if err != nil {
		return err
	}
	if !can(c.role(), permModerate) {
		return httpx.ErrForbidden
	}
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `delete from club_members where club_id = $1 and user_id = $2 and status = 'banned'`, c.ID, target)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return httpx.ErrNotFound
		}
		return audit(ctx, tx, uid, "club.unban", "user", target, map[string]any{"clubId": c.ID})
	})
	if err != nil {
		return err
	}
	return httpx.NoContent(w)
}

// moveLeadership makes target the leader inside tx. The old leader becomes an
// admin when there is room, otherwise a member. The caller holds the club row lock.
func (s *svc) moveLeadership(ctx context.Context, tx pgx.Tx, clubID, from, to string) error {
	if _, err := tx.Exec(ctx, `update club_members set role = 'leader' where club_id = $1 and user_id = $2`, clubID, to); err != nil {
		return err
	}
	var admins int
	if err := tx.QueryRow(ctx, `select count(*) from club_members where club_id = $1 and status = 'member' and role = 'admin'`, clubID).Scan(&admins); err != nil {
		return err
	}
	old := "admin"
	if admins >= s.app.Limits().ClubAdminsMax {
		old = "member"
	}
	if _, err := tx.Exec(ctx, `update club_members set role = $3 where club_id = $1 and user_id = $2`, clubID, from, old); err != nil {
		return err
	}
	_, err := tx.Exec(ctx, `update clubs set leader_id = $2, leader_active_at = now() where id = $1`, clubID, to)
	return err
}

// answerLeadershipOffer is the offered admin's reply to "the leader has been
// away, would you like to lead?" (K5). Accepting moves leadership; declining
// lets the offer pass to the next admin. The offer lapses if the leader returned.
func (s *svc) answerLeadershipOffer(w http.ResponseWriter, r *http.Request) error {
	ctx, uid := r.Context(), me(r)
	c, err := s.clubFor(r)
	if err != nil {
		return err
	}
	var in struct {
		Accept *bool `json:"accept"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if in.Accept == nil {
		return httpx.Validation("accept", "Say whether you accept.")
	}
	noOffer := httpx.Conflict("no_offer", "This offer is no longer open.")
	var from string
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		var offered, inactive bool
		if err := tx.QueryRow(ctx, `select leader_id, coalesce(leader_offer_to = $2, false), leader_active_at < now() - make_interval(days => $3)
			from clubs where id = $1 and status = 'active' for update`, c.ID, uid, s.app.Limits().LeaderInactiveDays).Scan(&from, &offered, &inactive); err != nil {
			return err
		}
		if !offered || !inactive {
			return noOffer
		}
		if !*in.Accept {
			_, err := tx.Exec(ctx, `update clubs set leader_offer_to = null, leader_offer_at = null,
				leader_offer_declined = array_append(leader_offer_declined, $2::uuid) where id = $1`, c.ID, uid)
			return err
		}
		m, err := s.membership(ctx, tx, c.ID, uid, true)
		if err != nil {
			return err
		}
		if m.Status != "member" || m.Role != "admin" {
			return noOffer
		}
		limit, _, reached, err := s.ledLimit(ctx, tx, uid)
		if err != nil {
			return err
		}
		if reached {
			return httpx.Conflict("target_limit_reached", fmt.Sprintf("You already lead %d clubs.", limit))
		}
		if err := s.moveLeadership(ctx, tx, c.ID, from, uid); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `update clubs set leader_offer_to = null, leader_offer_at = null, leader_offer_declined = '{}' where id = $1`, c.ID); err != nil {
			return err
		}
		return audit(ctx, tx, uid, "club.transfer.inactive", "club", c.ID, map[string]any{"from": from, "to": uid})
	})
	if err != nil {
		return err
	}
	if *in.Accept {
		s.app.Notify(ctx, core.Notice{UserID: from, Kind: "club_role", Target: &core.Target{Type: "club", ID: c.ID},
			Text:   "Leadership of " + c.Name + " passed to an admin because you were away.",
			TextHI: "आप सक्रिय नहीं थे, इसलिए " + c.Name + " की लीडरशिप एक एडमिन को दे दी गई।"})
	}
	out, err := s.loadClub(ctx, s.app.DB, uid, c.ID)
	if err != nil {
		return err
	}
	if err := s.withLeaders(ctx, out); err != nil {
		return err
	}
	return httpx.OK(w, out.club)
}

func (s *svc) transferClub(w http.ResponseWriter, r *http.Request) error {
	ctx, uid := r.Context(), me(r)
	c, err := s.clubFor(r)
	if err != nil {
		return err
	}
	if !can(c.role(), permTransferDelete) {
		return httpx.ErrForbidden
	}
	var in struct {
		ToUserID string `json:"toUserId"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if !core.IsUUID(in.ToUserID) || in.ToUserID == uid {
		return httpx.Validation("toUserId", "Choose a member to lead the club.")
	}
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		var leader string
		if err := tx.QueryRow(ctx, `select leader_id from clubs where id = $1 and status = 'active' for update`, c.ID).Scan(&leader); err != nil {
			return err
		}
		if leader != uid {
			return httpx.ErrForbidden
		}
		m, err := s.membership(ctx, tx, c.ID, in.ToUserID, true)
		if err != nil {
			return err
		}
		if m.Status != "member" {
			return httpx.Validation("toUserId", "Choose a member to lead the club.")
		}
		limit, _, reached, err := s.ledLimit(ctx, tx, in.ToUserID)
		if err != nil {
			return err
		}
		if reached {
			return httpx.Conflict("target_limit_reached", fmt.Sprintf("This member already leads %d clubs.", limit))
		}
		if err := s.moveLeadership(ctx, tx, c.ID, uid, in.ToUserID); err != nil {
			return err
		}
		return audit(ctx, tx, uid, "club.transfer", "club", c.ID, map[string]any{"to": in.ToUserID})
	})
	if err != nil {
		return err
	}
	s.app.Go(func(ctx context.Context) {
		s.app.Notify(ctx, core.Notice{UserID: in.ToUserID, Kind: "club_role", Text: "You're now the leader of " + c.Name + ".", TextHI: "अब आप " + c.Name + " के लीडर हैं।",
			Target: &core.Target{Type: "club", ID: c.ID}})
	})
	if c, err = s.loadClub(ctx, s.app.DB, uid, c.ID); err != nil {
		return err
	}
	if err := s.withLeaders(ctx, c); err != nil {
		return err
	}
	return httpx.OK(w, c.club)
}

// inviteToClub notifies people about the club. In request/private clubs only
// leaders and admins invite, and the invite lets the person join directly.
func (s *svc) inviteToClub(w http.ResponseWriter, r *http.Request) error {
	ctx, uid := r.Context(), me(r)
	c, err := s.clubFor(r)
	if err != nil {
		return err
	}
	approver := can(c.role(), permApproveJoins)
	if c.role() == "" || (c.Access != "public" && !approver) {
		return httpx.ErrForbidden
	}
	var in struct {
		UserIDs []string `json:"userIds"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if len(in.UserIDs) == 0 || len(in.UserIDs) > s.app.Limits().ClubInviteMax {
		return httpx.Validation("userIds", fmt.Sprintf("Invite 1 to %d people at a time.", s.app.Limits().ClubInviteMax))
	}
	for _, id := range in.UserIDs {
		if !core.IsUUID(id) {
			return httpx.Validation("userIds", "Unknown person.")
		}
	}
	// Only people who exist, are not blocked either way and are not already in (or banned from) the club.
	targets, err := stringIDs(ctx, s.app.DB, `select u.id from users u
		where u.id = any($2::uuid[]) and u.id <> $1 and u.status = 'active' and `+core.NotBlockedSQL("u.id", "$1")+`
		  and not exists(select 1 from club_members m where m.club_id = $3 and m.user_id = u.id and m.status in ('member','banned','invited'))`,
		uid, in.UserIDs, c.ID)
	if err != nil {
		return err
	}
	if approver && len(targets) > 0 {
		if _, err := s.app.DB.Exec(ctx, `insert into club_members(club_id, user_id, role, status)
			select $1, x, 'member', 'invited' from unnest($2::uuid[]) x
			on conflict (club_id, user_id) do update set status = 'invited' where club_members.status = 'requested'`, c.ID, targets); err != nil {
			return err
		}
	}
	s.fanout(targets, func(ctx context.Context, id string) {
		s.app.Notify(ctx, core.Notice{UserID: id, Kind: "club_invite", ActorID: uid, Text: "invited you to join " + c.Name + ".", TextHI: "ने आपको " + c.Name + " से जुड़ने के लिए बुलाया है।",
			Target: &core.Target{Type: "club", ID: c.ID}, NoPush: true})
	})
	return httpx.OK(w, map[string]int{"invited": len(targets)})
}
