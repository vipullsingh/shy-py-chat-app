package community

import (
	"context"
	"fmt"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// Live rooms (K4). The database is the source of truth: every change locks the
// rooms row, so seats, hands and moderator rights cannot race. The only
// in-memory state is the orphan countdown timer, and the sweep job recovers it.

// mediaChange is one person's new standing on the media server: ejected, or
// allowed (or not) to publish audio.
type mediaChange struct {
	user           string
	publish, eject bool
}

// roomPerson matches RoomPerson in docs/api.md.
type roomPerson struct {
	User      core.UserBrief `json:"user"`
	Role      string         `json:"role"`
	Moderator bool           `json:"moderator"`
	Muted     bool           `json:"muted"`
	// MutedByModerator: a room moderator muted this speaker, who cannot unmute until a moderator allows it.
	MutedByModerator bool `json:"mutedByModerator"`
	HandRaised       bool `json:"handRaised"`
	Invited          bool `json:"invited"`
}

// room matches Room in docs/api.md.
type room struct {
	ID            string       `json:"id"`
	ClubID        string       `json:"clubId"`
	ClubName      string       `json:"clubName"`
	Title         string       `json:"title"`
	Status        string       `json:"status"`
	EndsAt        *time.Time   `json:"endsAt"`
	ClosesAt      *time.Time   `json:"closesAt"`
	CloseReason   *string      `json:"closeReason"`
	Speakers      []roomPerson `json:"speakers"`
	Listeners     []roomPerson `json:"listeners"`
	ListenerCount int          `json:"listenerCount"`
	Me            *roomPerson  `json:"me"`
}

// roomJoin is the {room, media} result of starting or joining a room.
type roomJoin struct {
	Room  room       `json:"room"`
	Media core.Media `json:"media"`
}

// roomWithMedia is the action result: Room, plus a fresh media token when the caller's role changed.
type roomWithMedia struct {
	room
	Media *core.Media `json:"media,omitempty"`
}

func (s *svc) roomRoutes() {
	a := clubsOnly{s.app}
	a.Route("POST /v1/clubs/{id}/rooms", s.startRoom)
	a.Route("GET /v1/rooms/{id}", s.getRoom)
	a.Route("POST /v1/rooms/{id}/join", s.joinRoom)
	a.Route("POST /v1/rooms/{id}/leave", s.leaveRoomH)
	a.Route("POST /v1/rooms/{id}/action", s.roomAction)
	a.Route("POST /v1/rooms/{id}/chat", s.roomChat)
	a.Route("POST /v1/rooms/{id}/react", s.roomReact)
}

// loadRoom returns the room with everyone present; viewer "" leaves `me` null.
func (s *svc) loadRoom(ctx context.Context, id, viewer string) (room, error) {
	var rm room
	var startedAt time.Time
	var idleSince *time.Time
	err := s.app.DB.QueryRow(ctx, `select r.id, r.club_id, c.name, r.title, r.status, r.ends_at, r.started_at, r.idle_since from rooms r join clubs c on c.id = r.club_id where r.id = $1`, id).
		Scan(&rm.ID, &rm.ClubID, &rm.ClubName, &rm.Title, &rm.Status, &rm.EndsAt, &startedAt, &idleSince)
	if core.IsNoRows(err) {
		return rm, httpx.ErrNotFound
	}
	if err != nil {
		return rm, err
	}
	rm.ClosesAt, rm.CloseReason = s.nextClose(rm.Status, rm.EndsAt, idleSince, startedAt)
	rm.Speakers, rm.Listeners = []roomPerson{}, []roomPerson{}
	rows, err := s.app.DB.Query(ctx, `select user_id, role, moderator, muted, muted_by_mod, hand_raised, invited from room_people
		where room_id = $1 and present and not removed order by joined_at, user_id`, id)
	if err != nil {
		return rm, err
	}
	defer rows.Close()
	var people []roomPerson
	var ids []string
	for rows.Next() {
		var p roomPerson
		if err := rows.Scan(&p.User.ID, &p.Role, &p.Moderator, &p.Muted, &p.MutedByModerator, &p.HandRaised, &p.Invited); err != nil {
			return rm, err
		}
		people = append(people, p)
		ids = append(ids, p.User.ID)
	}
	if err := rows.Err(); err != nil {
		return rm, err
	}
	briefs, err := s.app.Briefs(ctx, s.app.DB, ids)
	if err != nil {
		return rm, err
	}
	for _, p := range people {
		b, ok := briefs[p.User.ID]
		if !ok {
			continue
		}
		p.User = b
		if p.Role == "speaker" {
			rm.Speakers = append(rm.Speakers, p)
		} else {
			rm.Listeners = append(rm.Listeners, p)
		}
	}
	rm.ListenerCount = len(rm.Listeners)
	return withMe(rm, viewer), nil
}

// withMe returns the room as one person sees it.
func withMe(rm room, userID string) room {
	rm.Me = nil
	if userID == "" {
		return rm
	}
	for _, list := range [][]roomPerson{rm.Speakers, rm.Listeners} {
		for i := range list {
			if list[i].User.ID == userID {
				p := list[i]
				rm.Me = &p
				return rm
			}
		}
	}
	return rm
}

// broadcastRoom sends room.updated to everyone present. People in personal get
// the room with their own `me` filled in: that is the signal to call
// POST /rooms/{id}/join again for a fresh media token after a role change.
func (s *svc) broadcastRoom(ctx context.Context, roomID string, personal ...string) {
	rm, err := s.loadRoom(ctx, roomID, "")
	if err != nil {
		if err != httpx.ErrNotFound {
			slog.Error("room broadcast", "err", err)
		}
		return
	}
	var rest []string
	for _, list := range [][]roomPerson{rm.Speakers, rm.Listeners} {
		for _, p := range list {
			if !contains(personal, p.User.ID) {
				rest = append(rest, p.User.ID)
			}
		}
	}
	s.app.Hub.SendMany(rest, "room.updated", rm)
	for _, id := range personal {
		s.app.Hub.Send(id, "room.updated", withMe(rm, id))
	}
}

func contains(list []string, v string) bool {
	for _, x := range list {
		if x == v {
			return true
		}
	}
	return false
}

func (s *svc) roomMedia(ctx context.Context, roomID, userID string, canPublish bool) (core.Media, error) {
	b, _, err := s.app.Brief(ctx, s.app.DB, userID)
	if err != nil {
		return core.Media{}, err
	}
	return s.app.MediaToken("room-"+roomID, userID, b.Nickname, canPublish, mediaTokenTTL)
}

// ---------- locked state ----------

type roomRow struct {
	ID, ClubID, Status string
}

// lockRoom takes the row lock that serialises every change to one room.
func lockRoom(ctx context.Context, tx pgx.Tx, id string) (roomRow, error) {
	rr := roomRow{ID: id}
	err := tx.QueryRow(ctx, `select club_id, status from rooms where id = $1 for update`, id).Scan(&rr.ClubID, &rr.Status)
	if core.IsNoRows(err) {
		return rr, httpx.ErrNotFound
	}
	return rr, err
}

type personRow struct {
	Exists                                            bool
	Role                                              string
	Moderator, Muted, Hand, Invited, Removed, Present bool
	MutedByMod                                        bool
}

// in reports whether the person is in the room right now.
func (p personRow) in() bool { return p.Exists && p.Present && !p.Removed }

func roomPersonRow(ctx context.Context, tx pgx.Tx, roomID, userID string) (personRow, error) {
	p := personRow{Exists: true}
	err := tx.QueryRow(ctx, `select role, moderator, muted, hand_raised, invited, removed, present, muted_by_mod from room_people where room_id = $1 and user_id = $2`, roomID, userID).
		Scan(&p.Role, &p.Moderator, &p.Muted, &p.Hand, &p.Invited, &p.Removed, &p.Present, &p.MutedByMod)
	if core.IsNoRows(err) {
		return personRow{}, nil
	}
	return p, err
}

func (s *svc) seatFree(ctx context.Context, tx pgx.Tx, roomID, role string) (bool, error) {
	var n int
	if err := tx.QueryRow(ctx, `select count(*) from room_people where room_id = $1 and role = $2 and present and not removed`, roomID, role).Scan(&n); err != nil {
		return false, err
	}
	if role == "speaker" {
		return n < s.app.Limits().RoomSpeakers, nil
	}
	return n < s.app.Limits().RoomListeners, nil
}

// roomOutcome is what to do after the transaction commits.
type roomOutcome struct {
	empty  bool // nobody left: end the room now
	ending bool // the countdown just started: arm the timer
}

// settle applies the ownership rule (K4) inside tx after any change of who is
// present or who moderates: with no moderator present the room starts its
// countdown; when a moderator is back the countdown is cancelled.
func (s *svc) settle(ctx context.Context, tx pgx.Tx, rr roomRow) (roomOutcome, error) {
	var out roomOutcome
	if rr.Status == "ended" {
		return out, nil
	}
	var mods, people int
	if err := tx.QueryRow(ctx, `select count(*) filter (where moderator), count(*) from room_people where room_id = $1 and present and not removed`, rr.ID).Scan(&mods, &people); err != nil {
		return out, err
	}
	switch {
	case people == 0:
		out.empty = true
	case mods == 0 && rr.Status == "live":
		if _, err := tx.Exec(ctx, `update rooms set status = 'ending', ends_at = now() + make_interval(secs => $2) where id = $1`, rr.ID, float64(s.app.Limits().RoomOrphanSec)); err != nil {
			return out, err
		}
		out.ending = true
	case mods > 0 && rr.Status == "ending":
		if _, err := tx.Exec(ctx, `update rooms set status = 'live', ends_at = null where id = $1`, rr.ID); err != nil {
			return out, err
		}
	}
	return out, nil
}

// after runs the post-commit part of an outcome.
func (s *svc) after(ctx context.Context, roomID string, out roomOutcome) {
	switch {
	case out.empty:
		if err := s.endRoom(ctx, roomID, "empty", false); err != nil {
			slog.Error("end empty room", "err", err)
		}
	case out.ending:
		s.armOrphanTimer(roomID)
	}
}

// armOrphanTimer ends the room when its countdown runs out. The guarded update
// in endRoom makes a stale timer harmless (a moderator came back, or the
// countdown was restarted), and sweepRooms covers a restart.
func (s *svc) armOrphanTimer(roomID string) {
	d := time.Duration(s.app.Limits().RoomOrphanSec)*time.Second + roomTimerSlack
	time.AfterFunc(d, func() {
		s.app.Go(func(ctx context.Context) {
			if err := s.endRoom(ctx, roomID, "no_moderator", true); err != nil {
				slog.Error("end orphan room", "err", err)
			}
		})
	})
}

// settleRoom re-applies the ownership rule from outside a room handler (e.g. after a club ban).
func (s *svc) settleRoom(ctx context.Context, roomID string) {
	var out roomOutcome
	err := s.app.Tx(ctx, func(tx pgx.Tx) error {
		rr, err := lockRoom(ctx, tx, roomID)
		if err != nil {
			return err
		}
		out, err = s.settle(ctx, tx, rr)
		return err
	})
	if err != nil {
		slog.Error("settle room", "err", err)
		return
	}
	s.after(ctx, roomID, out)
	s.broadcastRoom(ctx, roomID)
}

// endRoom ends a room for everyone, in the database and on the media server.
// dueOnly ends it only when the rule behind reason still holds (timer and
// sweeps): the countdown has run out, the room is still inactive, or it is
// still too old. It is safe to call twice.
func (s *svc) endRoom(ctx context.Context, roomID, reason string, dueOnly bool) error {
	var clubID string
	var people []string
	lim := s.app.Limits()
	err := s.app.Tx(ctx, func(tx pgx.Tx) error {
		cond, args := `status <> 'ended'`, []any{roomID}
		if dueOnly {
			switch reason {
			case "inactive":
				cond, args = cond+` and idle_since <= now() - make_interval(secs => $2)`, append(args, float64(lim.RoomIdleSec))
			case "max_duration":
				cond, args = cond+` and started_at <= now() - make_interval(secs => $2)`, append(args, float64(lim.RoomMaxSec))
			default:
				cond = `status = 'ending' and ends_at <= now()`
			}
		}
		err := tx.QueryRow(ctx, `update rooms set status = 'ended', ended_at = now() where id = $1 and `+cond+` returning club_id`, args...).Scan(&clubID)
		if core.IsNoRows(err) {
			return nil
		}
		if err != nil {
			return err
		}
		people, err = stringIDs(ctx, tx, `update room_people set present = false, left_at = now() where room_id = $1 and present returning user_id`, roomID)
		return err
	})
	if err != nil || clubID == "" {
		return err
	}
	s.app.Hub.SendMany(people, "room.ended", map[string]string{"roomId": roomID, "reason": reason})
	// The audio ends with the room, also for an app that missed the event.
	s.app.EndMedia("room-" + roomID)
	slog.Info("room ended", "room", roomID, "reason", reason)
	s.clubBadges(clubID)
	return nil
}

// clubBadges refreshes the Clubs tab dot ("a joined club is live") for members who are online.
func (s *svc) clubBadges(clubID string) {
	s.app.Go(func(ctx context.Context) {
		ids, err := s.memberIDs(ctx, clubID, false)
		if err != nil {
			return
		}
		for _, id := range ids {
			s.app.SendBadges(ctx, id)
		}
	})
}

// leaveRoom takes a person out of a room (they may come back unless removed).
func (s *svc) leaveRoom(ctx context.Context, roomID, userID string) error {
	var out roomOutcome
	left := false
	err := s.app.Tx(ctx, func(tx pgx.Tx) error {
		rr, err := lockRoom(ctx, tx, roomID)
		if err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `update room_people set present = false, left_at = now(), hand_raised = false, invited = false
			where room_id = $1 and user_id = $2 and present`, roomID, userID)
		if err != nil || tag.RowsAffected() == 0 {
			return err
		}
		left = true
		out, err = s.settle(ctx, tx, rr)
		return err
	})
	if err != nil || !left {
		return err
	}
	s.after(ctx, roomID, out)
	if !out.empty {
		s.broadcastRoom(ctx, roomID)
	}
	return nil
}

// leaveOtherRooms keeps a person in one room at a time.
func (s *svc) leaveOtherRooms(ctx context.Context, userID, except string) error {
	ids, err := stringIDs(ctx, s.app.DB, `select p.room_id from room_people p join rooms r on r.id = p.room_id
		where p.user_id = $1 and p.present and r.status <> 'ended' and p.room_id::text <> $2`, userID, except)
	if err != nil {
		return err
	}
	for _, id := range ids {
		if err := s.leaveRoom(ctx, id, userID); err != nil {
			return err
		}
	}
	return nil
}

// ---------- handlers ----------

func (s *svc) startRoom(w http.ResponseWriter, r *http.Request) error {
	ctx, uid := r.Context(), me(r)
	clubID, err := core.PathID(r, "id")
	if err != nil {
		return err
	}
	var in struct {
		Title string `json:"title"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	in.Title = strings.TrimSpace(in.Title)
	if err := core.CheckText(in.Title, core.TextRule{Field: "title", Min: 1, Max: s.app.Limits().RoomTitleMax}); err != nil {
		return err
	}
	if err := s.app.Require(ctx, s.app.DB, uid, "calls"); err != nil {
		return err
	}
	var roomID, clubName string
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		// The club row lock keeps a club to one live room at a time.
		var paused bool
		var starters string
		err := tx.QueryRow(ctx, `select name, rooms_paused, room_starters from clubs where id = $1 and status = 'active' for update`, clubID).Scan(&clubName, &paused, &starters)
		if core.IsNoRows(err) {
			return httpx.ErrNotFound
		}
		if err != nil {
			return err
		}
		m, err := s.membership(ctx, tx, clubID, uid, false)
		if err != nil {
			return err
		}
		if !can(m.role(), startRoomPerm(starters)) {
			return httpx.ErrForbidden
		}
		if paused {
			return httpx.Conflict("rooms_paused", "New rooms are paused in this club.")
		}
		var existing string
		err = tx.QueryRow(ctx, `select id from rooms where club_id = $1 and status <> 'ended' limit 1`, clubID).Scan(&existing)
		if err == nil {
			return httpx.ErrD(http.StatusConflict, "room_exists", "This club already has a live room.", map[string]string{"roomId": existing})
		}
		if !core.IsNoRows(err) {
			return err
		}
		if err := tx.QueryRow(ctx, `insert into rooms(club_id, title, started_by) values($1,$2,$3) returning id`, clubID, in.Title, uid).Scan(&roomID); err != nil {
			return err
		}
		// Whoever starts the room is its first moderator, and a speaker.
		_, err = tx.Exec(ctx, `insert into room_people(room_id, user_id, role, moderator, muted) values($1,$2,'speaker',true,false)`, roomID, uid)
		return err
	})
	if err != nil {
		return err
	}
	// A person is in one room at a time.
	if err := s.leaveOtherRooms(ctx, uid, roomID); err != nil {
		return err
	}
	media, err := s.roomMedia(ctx, roomID, uid, true)
	if err != nil {
		return err
	}
	rm, err := s.loadRoom(ctx, roomID, uid)
	if err != nil {
		return err
	}
	// Tell the club (K1 live badge, M3 "live rooms in joined clubs"), except people who muted it.
	if members, err := s.memberIDs(ctx, clubID, true); err == nil {
		text := fmt.Sprintf("started a live room in %s: %s", clubName, in.Title)
		textHI := fmt.Sprintf("ने %s में लाइव रूम शुरू किया: %s", clubName, in.Title)
		s.fanout(members, func(ctx context.Context, id string) {
			s.app.Notify(ctx, core.Notice{UserID: id, Kind: "room_live", ActorID: uid, Text: text, TextHI: textHI,
				Target: &core.Target{Type: "room", ID: roomID}, PrefKey: "clubRooms"})
			s.app.SendBadges(ctx, id)
		})
	}
	return httpx.OK(w, roomJoin{Room: rm, Media: media})
}

// roomAccess checks the viewer may see the room's club (members, or anyone for a public club).
func (s *svc) roomAccess(ctx context.Context, q core.Querier, clubID, userID string) error {
	var ok bool
	err := q.QueryRow(ctx, `select coalesce(m.status = 'member', false) or (c.access = 'public' and coalesce(m.status, '') <> 'banned')
		from clubs c left join club_members m on m.club_id = c.id and m.user_id = $2 where c.id = $1`, clubID, userID).Scan(&ok)
	if core.IsNoRows(err) {
		return httpx.ErrNotFound
	}
	if err != nil {
		return err
	}
	if !ok {
		return httpx.ErrForbidden
	}
	return nil
}

func (s *svc) getRoom(w http.ResponseWriter, r *http.Request) error {
	ctx, uid := r.Context(), me(r)
	id, err := core.PathID(r, "id")
	if err != nil {
		return err
	}
	rm, err := s.loadRoom(ctx, id, uid)
	if err != nil {
		return err
	}
	if err := s.roomAccess(ctx, s.app.DB, rm.ClubID, uid); err != nil {
		return err
	}
	return httpx.OK(w, rm)
}

var errRemoved = forbidden("removed", "You were removed from this room.")

func (s *svc) joinRoom(w http.ResponseWriter, r *http.Request) error {
	ctx, uid := r.Context(), me(r)
	id, err := core.PathID(r, "id")
	if err != nil {
		return err
	}
	var out roomOutcome
	speaker, changed := false, false
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		rr, err := lockRoom(ctx, tx, id)
		if err != nil {
			return err
		}
		if rr.Status == "ended" {
			return httpx.Conflict("room_ended", "This room has ended.")
		}
		if err := s.roomAccess(ctx, tx, rr.ClubID, uid); err != nil {
			return err
		}
		p, err := roomPersonRow(ctx, tx, id, uid)
		if err != nil {
			return err
		}
		switch {
		case p.Removed:
			return errRemoved // a person removed from a room cannot rejoin that room
		case p.in():
			speaker = p.Role == "speaker" // already here: just a fresh token, and time to connect with it
			_, err := tx.Exec(ctx, `update room_people set seen_at = now() where room_id = $1 and user_id = $2`, id, uid)
			return err
		}
		// Listeners join muted. A returning moderator takes a speaker seat again when one is free.
		role := "listener"
		if p.Exists && p.Moderator {
			free, err := s.seatFree(ctx, tx, id, "speaker")
			if err != nil {
				return err
			}
			if free {
				role = "speaker"
			}
		}
		if role == "listener" {
			free, err := s.seatFree(ctx, tx, id, "listener")
			if err != nil {
				return err
			}
			if !free {
				return httpx.Conflict("room_full", "This room is full.")
			}
		}
		if _, err := tx.Exec(ctx, `insert into room_people(room_id, user_id, role, muted) values($1,$2,$3,true)
			on conflict (room_id, user_id) do update set present = true, role = excluded.role, muted = true, hand_raised = false, invited = false, left_at = null, seen_at = now()`, id, uid, role); err != nil {
			return err
		}
		speaker, changed = role == "speaker", true
		out, err = s.settle(ctx, tx, rr)
		return err
	})
	if err != nil {
		return err
	}
	s.after(ctx, id, out)
	// A person is in one room at a time.
	if err := s.leaveOtherRooms(ctx, uid, id); err != nil {
		return err
	}
	media, err := s.roomMedia(ctx, id, uid, speaker)
	if err != nil {
		return err
	}
	rm, err := s.loadRoom(ctx, id, uid)
	if err != nil {
		return err
	}
	if changed {
		s.app.Go(func(ctx context.Context) { s.broadcastRoom(ctx, id) })
	}
	return httpx.OK(w, roomJoin{Room: rm, Media: media})
}

func (s *svc) leaveRoomH(w http.ResponseWriter, r *http.Request) error {
	id, err := core.PathID(r, "id")
	if err != nil {
		return err
	}
	if err := s.leaveRoom(r.Context(), id, me(r)); err != nil {
		return err
	}
	return httpx.NoContent(w)
}

func (s *svc) roomAction(w http.ResponseWriter, r *http.Request) error {
	ctx, uid := r.Context(), me(r)
	id, err := core.PathID(r, "id")
	if err != nil {
		return err
	}
	var in struct {
		Action string `json:"action"`
		UserID string `json:"userId"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	var (
		out         roomOutcome
		end         bool
		roleChanged bool     // the caller's own role changed → return a fresh media token
		personal    []string // people whose own state changed → personal room.updated
		removed     string
		media       []mediaChange // sent to the media server after commit
	)
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		rr, err := lockRoom(ctx, tx, id)
		if err != nil {
			return err
		}
		if rr.Status == "ended" {
			return httpx.Conflict("room_ended", "This room has ended.")
		}
		actor, err := roomPersonRow(ctx, tx, id, uid)
		if err != nil {
			return err
		}
		mem, err := s.membership(ctx, tx, rr.ClubID, uid, false)
		if err != nil {
			return err
		}
		isMod := actor.in() && actor.Moderator
		set := func(userID, assignments string) error {
			_, err := tx.Exec(ctx, `update room_people set `+assignments+` where room_id = $1 and user_id = $2`, id, userID)
			return err
		}
		speakerSeat := func() error {
			free, err := s.seatFree(ctx, tx, id, "speaker")
			if err != nil {
				return err
			}
			if !free {
				return httpx.Conflict("speakers_full", fmt.Sprintf("A room has up to %d speakers.", s.app.Limits().RoomSpeakers))
			}
			return nil
		}

		switch in.Action {
		// ----- things a person does for themselves -----
		case "raise_hand", "lower_hand", "mute", "unmute", "to_listener", "accept_invite":
			if !actor.in() {
				return httpx.ErrForbidden
			}
			personal = append(personal, uid)
			switch in.Action {
			case "raise_hand":
				if actor.Role != "listener" {
					return httpx.Conflict("not_listener", "You're already a speaker.")
				}
				err = set(uid, `hand_raised = true`)
			case "lower_hand":
				err = set(uid, `hand_raised = false`)
			case "mute":
				if actor.Role != "speaker" {
					return httpx.Conflict("not_speaker", "Only speakers have a microphone.")
				}
				err = set(uid, `muted = true`)
			case "unmute":
				if actor.Role != "speaker" {
					return httpx.Conflict("not_speaker", "Only speakers have a microphone.")
				}
				if actor.MutedByMod {
					return httpx.Conflict("muted_by_moderator", "A moderator muted you. You can speak again when they allow it.")
				}
				if err := s.app.Require(ctx, tx, uid, "calls"); err != nil {
					return err
				}
				err = set(uid, `muted = false`)
			case "to_listener":
				if actor.Role != "speaker" {
					return httpx.Conflict("not_speaker", "You're already listening.")
				}
				roleChanged = true
				media = append(media, mediaChange{user: uid})
				err = set(uid, `role = 'listener', muted = true, muted_by_mod = false`)
			case "accept_invite":
				if !actor.Invited || actor.Role != "listener" {
					return httpx.Conflict("not_invited", "You haven't been invited to speak.")
				}
				if err := s.app.Require(ctx, tx, uid, "calls"); err != nil {
					return err
				}
				if err := speakerSeat(); err != nil {
					return err
				}
				roleChanged = true
				err = set(uid, `role = 'speaker', invited = false, hand_raised = false, muted = true, muted_by_mod = false`)
			}
			if err != nil {
				return err
			}

		// ----- ending the room: its moderators, or the club's leader and admins -----
		case "end":
			if !isMod && !can(mem.role(), permEndAnyRoom) {
				return httpx.ErrForbidden
			}
			end = true
			return nil

		// ----- things a moderator does to someone else -----
		case "accept_hand", "reject_hand", "invite", "mute_user", "unmute_user", "move_to_listeners", "remove", "make_moderator", "remove_moderator":
			allowed := isMod
			if in.Action == "remove_moderator" {
				allowed = allowed || can(mem.role(), permRemoveRoomModerator)
			}
			if !allowed {
				return httpx.ErrForbidden
			}
			if !core.IsUUID(in.UserID) {
				return httpx.Validation("userId", "Choose a person.")
			}
			target, err := roomPersonRow(ctx, tx, id, in.UserID)
			if err != nil {
				return err
			}
			if !target.in() {
				return httpx.ErrNotFound
			}
			personal = append(personal, in.UserID)
			switch in.Action {
			case "accept_hand":
				if !target.Hand || target.Role != "listener" {
					return httpx.Conflict("no_hand", "This person's hand isn't raised.")
				}
				if err := speakerSeat(); err != nil {
					return err
				}
				media = append(media, mediaChange{user: in.UserID, publish: true})
				err = set(in.UserID, `role = 'speaker', hand_raised = false, invited = false, muted = true, muted_by_mod = false`)
			case "reject_hand":
				err = set(in.UserID, `hand_raised = false`)
			case "invite":
				if target.Role != "listener" {
					return httpx.Conflict("not_listener", "This person is already a speaker.")
				}
				err = set(in.UserID, `invited = true`)
			case "mute_user":
				if target.Role != "speaker" {
					return httpx.Conflict("not_speaker", "Only speakers have a microphone.")
				}
				// Muting someone else sticks until a moderator lifts it, and their audio is cut on the media server.
				if in.UserID == uid {
					err = set(in.UserID, `muted = true`)
				} else {
					media = append(media, mediaChange{user: in.UserID})
					err = set(in.UserID, `muted = true, muted_by_mod = true`)
				}
			case "unmute_user":
				// Lets the speaker unmute again; it never turns their microphone on for them.
				if target.Role != "speaker" {
					return httpx.Conflict("not_speaker", "Only speakers have a microphone.")
				}
				media = append(media, mediaChange{user: in.UserID, publish: true})
				err = set(in.UserID, `muted_by_mod = false`)
			case "move_to_listeners":
				if target.Role != "speaker" {
					return httpx.Conflict("not_speaker", "This person is already listening.")
				}
				media = append(media, mediaChange{user: in.UserID})
				err = set(in.UserID, `role = 'listener', muted = true, muted_by_mod = false`)
			case "remove":
				if in.UserID == uid {
					return httpx.Validation("userId", "Leave the room instead.")
				}
				// A room moderator cannot remove the club's leader or admins unless they are one too.
				tm, err := s.membership(ctx, tx, rr.ClubID, in.UserID, false)
				if err != nil {
					return err
				}
				if can(tm.role(), permEndAnyRoom) && !can(mem.role(), permEndAnyRoom) {
					return httpx.ErrForbidden
				}
				removed = in.UserID
				media = append(media, mediaChange{user: in.UserID, eject: true})
				if err := set(in.UserID, `removed = true, present = false, hand_raised = false, invited = false, left_at = now()`); err != nil {
					return err
				}
			case "make_moderator":
				err = set(in.UserID, `moderator = true`)
			case "remove_moderator":
				err = set(in.UserID, `moderator = false`)
			}
			if err != nil {
				return err
			}
			if in.UserID == uid && (in.Action == "move_to_listeners") {
				roleChanged = true
			}
		default:
			return httpx.Validation("action", "Unknown action.")
		}
		out, err = s.settle(ctx, tx, rr)
		return err
	})
	if err != nil {
		return err
	}
	if end {
		if err := s.endRoom(ctx, id, "ended", false); err != nil {
			return err
		}
	} else {
		s.after(ctx, id, out)
	}
	// The media server follows the database: publishing is revoked or restored, and a removed person is disconnected.
	for _, m := range media {
		if m.eject {
			s.app.Eject("room-"+id, m.user)
		} else {
			s.app.SetPublish("room-"+id, m.user, m.publish)
		}
	}
	if removed != "" {
		s.app.Hub.Send(removed, "room.removed", map[string]string{"roomId": id, "reason": "removed"})
	}
	// A microphone may be about to come on or go off: look again soon, so the
	// "inactive" countdown stops or starts without waiting for the next round.
	switch in.Action {
	case "unmute", "accept_invite", "accept_hand", "mute", "mute_user", "to_listener", "move_to_listeners":
		s.recheckRoomSoon(id)
	}
	rm, err := s.loadRoom(ctx, id, uid)
	if err != nil {
		return err
	}
	res := roomWithMedia{room: rm}
	if roleChanged && rm.Me != nil {
		media, err := s.roomMedia(ctx, id, uid, rm.Me.Role == "speaker")
		if err != nil {
			return err
		}
		res.Media = &media
	}
	if !end && !out.empty {
		s.app.Go(func(ctx context.Context) { s.broadcastRoom(ctx, id, personal...) })
	}
	return httpx.OK(w, res)
}

// inRoom checks the caller is present in a room that has not ended.
func (s *svc) inRoom(ctx context.Context, roomID, userID string) error {
	var status string
	var present bool
	err := s.app.DB.QueryRow(ctx, `select r.status, exists(select 1 from room_people p where p.room_id = r.id and p.user_id = $2 and p.present and not p.removed)
		from rooms r where r.id = $1`, roomID, userID).Scan(&status, &present)
	if core.IsNoRows(err) {
		return httpx.ErrNotFound
	}
	if err != nil {
		return err
	}
	if status == "ended" {
		return httpx.Conflict("room_ended", "This room has ended.")
	}
	if !present {
		return httpx.ErrForbidden
	}
	return nil
}

// relay publishes a room chat line or reaction on "room:<id>". Nothing is stored.
// People who left or were removed, and people blocked either way with the
// sender, are skipped even if their connection is still subscribed.
func (s *svc) relay(ctx context.Context, roomID, userID, typ, field, value string) error {
	from, ok, err := s.app.Brief(ctx, s.app.DB, userID)
	if err != nil {
		return err
	}
	if !ok {
		return httpx.ErrForbidden
	}
	except, err := stringIDs(ctx, s.app.DB, `select user_id from room_people where room_id = $1 and (removed or not present)
		union select blocked_id from blocks where user_id = $2
		union select user_id from blocks where blocked_id = $2`, roomID, userID)
	if err != nil {
		return err
	}
	s.app.Hub.Publish("room:"+roomID, typ, map[string]any{"roomId": roomID, "from": from, field: value, "at": s.app.Now().UTC()}, except...)
	return nil
}

func (s *svc) roomChat(w http.ResponseWriter, r *http.Request) error {
	ctx, uid := r.Context(), me(r)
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
	in.Text = strings.TrimSpace(in.Text)
	if err := core.CheckText(in.Text, core.TextRule{Min: 1, Max: s.app.Limits().CommentMax}); err != nil {
		return err
	}
	if err := s.app.Require(ctx, s.app.DB, uid, "messages"); err != nil {
		return err
	}
	if err := s.inRoom(ctx, id, uid); err != nil {
		return err
	}
	if err := s.relay(ctx, id, uid, "room.chat", "text", in.Text); err != nil {
		return err
	}
	return httpx.NoContent(w)
}

func (s *svc) roomReact(w http.ResponseWriter, r *http.Request) error {
	ctx, uid := r.Context(), me(r)
	id, err := core.PathID(r, "id")
	if err != nil {
		return err
	}
	var in struct {
		Emoji string `json:"emoji"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if in.Emoji == "" || len(in.Emoji) > emojiMaxBytes {
		return httpx.Validation("emoji", "Choose an emoji.")
	}
	if err := s.inRoom(ctx, id, uid); err != nil {
		return err
	}
	if err := s.relay(ctx, id, uid, "room.reaction", "emoji", in.Emoji); err != nil {
		return err
	}
	return httpx.NoContent(w)
}
