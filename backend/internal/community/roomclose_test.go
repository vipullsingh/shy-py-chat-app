package community

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/config"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/coretest"
)

// K4: a room closes by itself after RoomIdleSec without an open microphone and
// RoomMaxSec after it started; a person whose app is gone is taken out. What
// counts is what the media server says, never the app's own muted flag.
func TestRoomsCloseByThemselves(t *testing.T) {
	a := coretest.App()
	s := &svc{app: a}
	ctx := context.Background()
	lim := a.Limits()
	host, guest, late := coretest.NewUser(t, "Host"), coretest.NewUser(t, "Guest"), coretest.NewUser(t, "Late")
	club := newClub(t, host, nil)
	join(t, guest, club)
	join(t, late, club)

	start := func(title string) string {
		t.Helper()
		return must(t, do(t, "POST", "/v1/clubs/"+club+"/rooms", host.Token, obj{"title": title}), 200).Map(t)["room"].(obj)["id"].(string)
	}
	get := func(id string) obj {
		t.Helper()
		return must(t, do(t, "GET", "/v1/rooms/"+id, host.Token, nil), 200).Map(t)
	}
	// media sets what the media server says about the room and runs the check.
	media := func(id string, people ...core.MediaPerson) {
		t.Helper()
		coretest.SetMedia("room-"+id, people...)
		if err := s.checkRoomMedia(ctx, id); err != nil {
			t.Fatal(err)
		}
	}
	on := func(u coretest.User) core.MediaPerson { return core.MediaPerson{UserID: u.ID, MicOn: true} }
	off := func(u coretest.User) core.MediaPerson { return core.MediaPerson{UserID: u.ID} }
	// closes checks the scheduled close: its reason and how far away it is.
	closes := func(id, reason string, inSec int) {
		t.Helper()
		r := get(id)
		if r["closeReason"] != reason {
			t.Fatalf("closeReason = %v (status %v), want %s", r["closeReason"], r["status"], reason)
		}
		at, err := time.Parse(time.RFC3339Nano, r["closesAt"].(string))
		if err != nil {
			t.Fatal(err)
		}
		if d := time.Until(at) - time.Duration(inSec)*time.Second; d < -time.Minute || d > time.Minute {
			t.Fatalf("closesAt is %v away, want %ds", time.Until(at), inSec)
		}
	}
	present := func(id string, u coretest.User) bool {
		t.Helper()
		var ok bool
		scan(t, &ok, `select present from room_people where room_id = $1 and user_id = $2`, id, u.ID)
		return ok
	}
	seenAgo := func(id string, u coretest.User, sec int) {
		t.Helper()
		exec(t, `update room_people set seen_at = now() - make_interval(secs => $3) where room_id = $1 and user_id = $2`, id, u.ID, float64(sec))
	}

	// ----- inactivity -----
	id := start("Evening chat")
	must(t, do(t, "POST", "/v1/rooms/"+id+"/join", guest.Token, nil), 200)
	closes(id, "max_duration", lim.RoomMaxSec) // nothing but the 12-hour limit is scheduled

	// The media server does not answer: nothing changes, however long ago people were seen.
	seenAgo(id, guest, lim.RoomGhostSec+60)
	coretest.SetMediaError("room-"+id, errors.New("unreachable"))
	if err := s.checkRoomMedia(ctx, id); err == nil {
		t.Fatal("a media server that does not answer must be an error")
	}
	if !present(id, guest) {
		t.Fatal("a person was taken out although the media server did not answer")
	}
	closes(id, "max_duration", lim.RoomMaxSec)

	// A speaker's open microphone keeps the room active.
	media(id, on(host), off(guest))
	closes(id, "max_duration", lim.RoomMaxSec)
	// The last open microphone goes off: the inactivity clock starts. The app
	// still claims the host is unmuted, and that is not what counts.
	media(id, off(host), off(guest))
	closes(id, "inactive", lim.RoomIdleSec)
	if me := get(id)["me"].(obj); me["muted"] != false {
		t.Fatalf("the app's own flag changed: %v", me)
	}
	// Audio from someone who is not a speaker does not count.
	media(id, off(host), on(guest))
	closes(id, "inactive", lim.RoomIdleSec)
	// A speaker's microphone comes back on: the clock is cleared.
	media(id, on(host), off(guest))
	closes(id, "max_duration", lim.RoomMaxSec)

	// Almost an hour without a microphone: still open, close to its end.
	media(id, off(host), off(guest))
	exec(t, `update rooms set idle_since = now() - make_interval(secs => $2) where id = $1`, id, float64(lim.RoomIdleSec-60))
	media(id, off(host), off(guest))
	closes(id, "inactive", 60)
	// The full hour: the room ends, in the database and on the media server.
	exec(t, `update rooms set idle_since = now() - make_interval(secs => $2) where id = $1`, id, float64(lim.RoomIdleSec+1))
	media(id, off(host), off(guest))
	a.Wait()
	if r := get(id); r["status"] != "ended" || r["closesAt"] != nil || r["closeReason"] != nil {
		t.Fatalf("after an hour without a microphone: %v %v %v", r["status"], r["closesAt"], r["closeReason"])
	}
	if !coretest.RoomClosed("room-" + id) {
		t.Fatal("the media room was not closed")
	}
	expect(t, do(t, "POST", "/v1/rooms/"+id+"/join", guest.Token, nil), 409, "room_ended")

	// ----- 12 hours -----
	id = start("Long one")
	media(id, on(host))
	exec(t, `update rooms set started_at = now() - make_interval(secs => $2) where id = $1`, id, float64(lim.RoomMaxSec-60))
	if err := s.sweepRooms(ctx); err != nil {
		t.Fatal(err)
	}
	closes(id, "max_duration", 60) // a minute to go, and somebody is talking
	exec(t, `update rooms set started_at = now() - make_interval(secs => $2) where id = $1`, id, float64(lim.RoomMaxSec+1))
	if err := s.sweepRooms(ctx); err != nil {
		t.Fatal(err)
	}
	a.Wait()
	if r := get(id); r["status"] != "ended" || !coretest.RoomClosed("room-"+id) {
		t.Fatalf("after 12 hours: %v, media closed %v", r["status"], coretest.RoomClosed("room-"+id))
	}
	// The club may start a new room straight away.
	id = start("Next one")

	// ----- people whose app is gone -----
	for _, u := range []coretest.User{guest, late} {
		must(t, do(t, "POST", "/v1/rooms/"+id+"/join", u.Token, nil), 200)
	}
	// Late has just joined and is not connected yet: there is time to connect.
	media(id, on(host), off(guest))
	if !present(id, late) {
		t.Fatal("a person who just joined was taken out")
	}
	// Not listed for RoomGhostSec: taken out, as if they had left.
	coretest.SetMedia("room-"+id, on(host), off(guest))
	seenAgo(id, late, lim.RoomGhostSec+1)
	media(id, on(host), off(guest))
	if present(id, late) {
		t.Fatal("a person with no audio connection stayed in the room")
	}
	if n := get(id)["listenerCount"]; n != float64(1) {
		t.Fatalf("listeners = %v", n)
	}
	// Still connected to the audio without being in the room: disconnected.
	media(id, on(host), off(guest), off(late))
	a.Wait()
	if st := coretest.MediaState("room-"+id, late.ID); st != "ejected" {
		t.Fatalf("someone on the audio who is not in the room: media state %q", st)
	}
	// They were not removed by a moderator, so they may come back.
	must(t, do(t, "POST", "/v1/rooms/"+id+"/join", late.Token, nil), 200)

	// The rule can be turned off.
	a.EditLimits(func(l *config.Limits) { l.RoomGhostSec = 0 })
	coretest.SetMedia("room-"+id, on(host), off(guest))
	seenAgo(id, late, 3600)
	media(id, on(host), off(guest))
	a.EditLimits(func(l *config.Limits) { l.RoomGhostSec = lim.RoomGhostSec })
	if !present(id, late) {
		t.Fatal("taken out although the rule is off")
	}
	must(t, do(t, "POST", "/v1/rooms/"+id+"/join", late.Token, nil), 200) // seen again

	// The only moderator's app is gone: the "no moderator" countdown starts.
	coretest.SetMedia("room-"+id, off(guest), off(late))
	seenAgo(id, host, lim.RoomGhostSec+1)
	media(id, off(guest), off(late))
	if r := get(id); r["status"] != "ending" {
		t.Fatalf("with the moderator gone: %v", r["status"])
	}
	closes(id, "no_moderator", lim.RoomOrphanSec)
	// Everyone is gone: the room ends at once.
	coretest.SetMedia("room-" + id)
	seenAgo(id, guest, lim.RoomGhostSec+1)
	seenAgo(id, late, lim.RoomGhostSec+1)
	media(id)
	a.Wait()
	if r := get(id); r["status"] != "ended" {
		t.Fatalf("with nobody connected: %v", r["status"])
	}
}
