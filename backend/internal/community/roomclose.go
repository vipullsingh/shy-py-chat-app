package community

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// Rooms that close by themselves (K4).
//
// A room is active while at least one speaker is connected to its audio with
// the microphone on. The media server is asked; the app's own word (the muted
// flag) is not used. Three rules follow from what it says:
//
//   - no open microphone for RoomIdleSec ends the room ("inactive");
//   - a person it has not listed for RoomGhostSec is taken out of the room,
//     the same as leaving, because their app is gone;
//   - a person it lists who is not in the room is disconnected.
//
// A fourth needs no media server: every room ends RoomMaxSec after it started
// ("max_duration", in sweepRooms). All of it is in the database (idle_since,
// seen_at, started_at), so a restart loses nothing.

// nextClose is the earliest close the server has scheduled for a room, and why.
func (s *svc) nextClose(status string, endsAt, idleSince *time.Time, startedAt time.Time) (*time.Time, *string) {
	if status == "ended" {
		return nil, nil
	}
	lim := s.app.Limits()
	var at *time.Time
	var why *string
	consider := func(t time.Time, reason string) {
		if at == nil || t.Before(*at) {
			t = t.UTC()
			at, why = &t, &reason
		}
	}
	if status == "ending" && endsAt != nil {
		consider(*endsAt, "no_moderator")
	}
	if idleSince != nil && lim.RoomIdleSec > 0 {
		consider(idleSince.Add(time.Duration(lim.RoomIdleSec)*time.Second), "inactive")
	}
	if lim.RoomMaxSec > 0 {
		consider(startedAt.Add(time.Duration(lim.RoomMaxSec)*time.Second), "max_duration")
	}
	return at, why
}

// checkRooms asks the media server about every room that has not ended.
func (s *svc) checkRooms(ctx context.Context) error {
	ids, err := stringIDs(ctx, s.app.DB, `select id from rooms where status <> 'ended' order by started_at`)
	if err != nil {
		return err
	}
	for _, id := range ids {
		switch err := s.checkRoomMedia(ctx, id); {
		case errors.Is(err, core.ErrNoMedia):
		case err != nil:
			// The media server did not answer. Nothing was changed, and the other rooms would fail the same way.
			return fmt.Errorf("room media: %w", err)
		}
	}
	return nil
}

// recheckRoomSoon runs the media check for one room shortly. If the process
// stops first, the periodic check does the same a little later.
func (s *svc) recheckRoomSoon(roomID string) { s.recheckRoomIn(roomID, mediaRecheckAfter) }

func (s *svc) recheckRoomIn(roomID string, d time.Duration) {
	time.AfterFunc(d, func() {
		s.app.Go(func(ctx context.Context) {
			if err := s.checkRoomMedia(ctx, roomID); err != nil && !errors.Is(err, core.ErrNoMedia) {
				slog.Warn("room media check", "room", roomID, "err", err)
			}
		})
	})
}

// checkRoomMedia brings one room in line with what the media server says. An
// error from the media server changes nothing: "unknown" is never read as
// "nobody is there", so a room is only ever closed as inactive straight after
// the media server said that no microphone is on.
func (s *svc) checkRoomMedia(ctx context.Context, roomID string) error {
	people, err := s.app.ListMedia(ctx, "room-"+roomID)
	if err != nil {
		return err
	}
	lim := s.app.Limits()
	listed := make([]string, 0, len(people))
	micOn := map[string]bool{}
	for _, p := range people {
		listed = append(listed, p.UserID)
		micOn[p.UserID] = p.MicOn
	}
	var (
		out               roomOutcome
		ghosts, strangers []string
		changed, idleDue  bool
		dueIn             float64 // seconds until the room has been inactive for RoomIdleSec
	)
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		rr, err := lockRoom(ctx, tx, roomID)
		if err == httpx.ErrNotFound || (err == nil && rr.Status == "ended") {
			return nil
		}
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `update room_people set seen_at = now() where room_id = $1 and present and user_id::text = any($2)`, roomID, listed); err != nil {
			return err
		}
		if lim.RoomGhostSec > 0 {
			ghosts, err = stringIDs(ctx, tx, `update room_people set present = false, left_at = now(), hand_raised = false, invited = false
				where room_id = $1 and present and seen_at <= now() - make_interval(secs => $2) returning user_id`, roomID, float64(lim.RoomGhostSec))
			if err != nil {
				return err
			}
		}
		// Who is in the room now, and is a speaker's microphone on?
		rows, err := tx.Query(ctx, `select user_id::text, role from room_people where room_id = $1 and present and not removed`, roomID)
		if err != nil {
			return err
		}
		in := map[string]bool{}
		open := false
		for rows.Next() {
			var id, role string
			if err := rows.Scan(&id, &role); err != nil {
				rows.Close()
				return err
			}
			in[id] = true
			open = open || (role == "speaker" && micOn[id])
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		for _, id := range listed {
			if !in[id] {
				strangers = append(strangers, id)
			}
		}
		var idle bool
		if err := tx.QueryRow(ctx, `select idle_since is not null, coalesce(extract(epoch from idle_since + make_interval(secs => $2) - now()), 0)::float8 from rooms where id = $1`,
			roomID, float64(lim.RoomIdleSec)).Scan(&idle, &dueIn); err != nil {
			return err
		}
		switch {
		case open && idle:
			_, err = tx.Exec(ctx, `update rooms set idle_since = null where id = $1`, roomID)
			changed = true
		case !open && !idle:
			_, err = tx.Exec(ctx, `update rooms set idle_since = now() where id = $1`, roomID)
			changed = true
		case !open && lim.RoomIdleSec > 0:
			idleDue = dueIn <= 0
		default:
			dueIn = 0 // nothing is counting down
		}
		if changed {
			dueIn = 0
		}
		if err != nil || len(ghosts) == 0 {
			return err
		}
		changed = true
		out, err = s.settle(ctx, tx, rr)
		return err
	})
	if err != nil {
		return err
	}
	for _, id := range ghosts {
		s.app.Hub.Send(id, "room.removed", map[string]string{"roomId": roomID, "reason": "disconnected"})
	}
	for _, id := range strangers {
		s.app.Eject("room-"+roomID, id)
	}
	s.after(ctx, roomID, out)
	switch {
	case out.empty:
	case idleDue:
		return s.endRoom(ctx, roomID, "inactive", true)
	case changed:
		s.broadcastRoom(ctx, roomID)
	}
	// The limit runs out before the next round: look again right then, so the
	// room closes when its countdown reaches zero and not a round later.
	if !idleDue && dueIn > 0 && dueIn <= mediaCheckEvery.Seconds() {
		s.recheckRoomIn(roomID, time.Duration(dueIn*float64(time.Second))+roomTimerSlack)
	}
	return nil
}
