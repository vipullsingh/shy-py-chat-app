package community

import (
	"context"
	"fmt"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/config"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/coretest"
)

func TestMain(m *testing.M) { os.Exit(coretest.Main(m, Register)) }

type obj = map[string]any

var (
	do   = coretest.Do
	must = coretest.Must
)

func exec(t testing.TB, sql string, args ...any) {
	t.Helper()
	if _, err := coretest.App().DB.Exec(context.Background(), sql, args...); err != nil {
		t.Fatalf("exec: %v", err)
	}
}

func scan(t testing.TB, dest any, sql string, args ...any) {
	t.Helper()
	if err := coretest.App().DB.QueryRow(context.Background(), sql, args...).Scan(dest); err != nil {
		t.Fatalf("scan: %v", err)
	}
}

// expect fails unless the response has the status and (for errors) the code.
func expect(t testing.TB, r coretest.Resp, status int, code string) coretest.Resp {
	t.Helper()
	if r.Status != status || (code != "" && r.ErrCode() != code) {
		t.Fatalf("got %d %s, want %d %s", r.Status, r.Body, status, code)
	}
	return r
}

func newClub(t testing.TB, leader coretest.User, extra obj) string {
	t.Helper()
	body := obj{"name": "Chai and songs", "description": "Old Hindi songs", "language": "hi", "category": "music", "access": "public", "roomStarters": "admins", "rules": []string{"Be kind and respectful."}}
	for k, v := range extra {
		body[k] = v
	}
	return must(t, do(t, "POST", "/v1/clubs", leader.Token, body), 200).Map(t)["id"].(string)
}

func join(t testing.TB, u coretest.User, clubID string) {
	t.Helper()
	must(t, do(t, "POST", "/v1/clubs/"+clubID+"/join", u.Token, nil), 200)
}

func makeAdmin(t testing.TB, leader, u coretest.User, clubID string) {
	t.Helper()
	join(t, u, clubID)
	must(t, do(t, "PATCH", "/v1/clubs/"+clubID+"/members/"+u.ID, leader.Token, obj{"role": "admin"}), 200)
}

// called records a connected call between two people (they become contacts).
func called(t testing.TB, a, b coretest.User) {
	t.Helper()
	exec(t, `insert into calls(user_a, user_b, room, status, connected_at, ended_at) values($1,$2,'r','ended',now(),now())`, a.ID, b.ID)
}

// ---------- clubs ----------

// PRD K5 "Actions by role", row by row.
func TestRolePermissionTable(t *testing.T) {
	rows := []struct {
		name                  string
		perm                  permission
		leader, admin, member bool
	}{
		{"Chat and post topics", permChat, true, true, true},
		{"Start a room (members allowed)", startRoomPerm("members"), true, true, true},
		{"Start a room (admins allowed)", startRoomPerm("admins"), true, true, false},
		{"Start a room (leader only)", startRoomPerm("leader"), true, false, false},
		{"End any room, pause new rooms", permEndAnyRoom, true, true, false},
		{"Approve join requests", permApproveJoins, true, true, false},
		{"Delete messages, mute or ban members", permModerate, true, true, false},
		{"Remove room moderator rights", permRemoveRoomModerator, true, true, false},
		{"Add or remove admins", permManageAdmins, true, false, false},
		{"Edit club details and access", permEditClub, true, false, false},
		{"Transfer or delete the club", permTransferDelete, true, false, false},
	}
	for _, row := range rows {
		for role, want := range map[string]bool{"leader": row.leader, "admin": row.admin, "member": row.member, "": false} {
			if got := can(role, row.perm); got != want {
				t.Errorf("%s: can(%q) = %v, want %v", row.name, role, got, want)
			}
		}
	}
	if can("leader", "made_up") {
		t.Error("unknown permissions are denied")
	}
}

// The same table through the HTTP surface.
func TestRolesOverHTTP(t *testing.T) {
	leader, admin, mem, visitor := coretest.NewUser(t, "Lead"), coretest.NewUser(t, "Adm"), coretest.NewUser(t, "Mem"), coretest.NewUser(t, "Vis")
	target := coretest.NewUser(t, "Target")
	club := newClub(t, leader, nil)
	makeAdmin(t, leader, admin, club)
	join(t, mem, club)
	join(t, target, club)
	msg := must(t, do(t, "POST", "/v1/clubs/"+club+"/messages", target.Token, obj{"kind": "text", "text": "hello everyone"}), 200).Map(t)["id"].(string)
	p := "/v1/clubs/" + club

	cases := []struct {
		name, method, path    string
		body                  any
		leader, admin, member int
	}{
		{"approve join requests", "GET", p + "/join-requests", nil, 200, 200, 403},
		{"pause new rooms", "PATCH", p, obj{"roomsPaused": false}, 200, 200, 403},
		{"see the reports queue", "GET", p + "/reports", nil, 200, 200, 403},
		{"see banned members", "GET", p + "/bans", nil, 200, 200, 403},
		{"mute a member", "PATCH", p + "/members/" + target.ID, obj{"muteFor": nil}, 200, 200, 403},
		{"react to a message", "PUT", p + "/messages/" + msg + "/reaction", obj{"emoji": "👍"}, 200, 200, 200}, // everyone chats
		{"add or remove admins", "PATCH", p + "/members/" + target.ID, obj{"role": "member"}, 200, 403, 403},
		{"edit club details", "PATCH", p, obj{"description": "Songs and chai"}, 200, 403, 403},
		{"edit access", "PATCH", p, obj{"access": "public"}, 200, 403, 403},
		{"set slow mode", "PATCH", p, obj{"slowModeSec": 0}, 200, 403, 403},
		{"transfer the club", "POST", p + "/transfer", obj{"toUserId": "not-a-uuid"}, 422, 403, 403},
		{"delete the club", "DELETE", p, obj{"confirmName": "wrong"}, 422, 403, 403},
	}
	for _, c := range cases {
		for _, who := range []struct {
			role string
			u    coretest.User
			want int
		}{{"leader", leader, c.leader}, {"admin", admin, c.admin}, {"member", mem, c.member}, {"visitor", visitor, 403}} {
			if c.name == "react to a message" && who.role == "visitor" {
				continue
			}
			if got := do(t, c.method, c.path, who.u.Token, c.body); got.Status != who.want {
				t.Errorf("%s as %s: got %d %s, want %d", c.name, who.role, got.Status, got.Body, who.want)
			}
		}
	}
	// Delete messages: a member cannot delete someone else's; an admin can.
	expect(t, do(t, "DELETE", p+"/messages/"+msg, mem.Token, nil), 403, "forbidden")
	must(t, do(t, "DELETE", p+"/messages/"+msg, admin.Token, nil), 204)
	// Admins cannot moderate the leader or each other.
	expect(t, do(t, "DELETE", p+"/members/"+leader.ID, admin.Token, obj{"reason": "no"}), 403, "forbidden")
	// Start a room follows roomStarters.
	for _, c := range []struct {
		starters              string
		leader, admin, member bool
	}{{"leader", true, false, false}, {"admins", true, true, false}, {"members", true, true, true}} {
		must(t, do(t, "PATCH", p, leader.Token, obj{"roomStarters": c.starters}), 200)
		for _, who := range []struct {
			u    coretest.User
			want bool
		}{{mem, c.member}, {admin, c.admin}, {leader, c.leader}} {
			r := do(t, "POST", p+"/rooms", who.u.Token, obj{"title": "Evening chat"})
			if (r.Status == 200) != who.want {
				t.Fatalf("roomStarters=%s %s: got %d %s", c.starters, who.u.Nickname, r.Status, r.Body)
			}
			if r.Status == 200 {
				room := r.Map(t)["room"].(obj)["id"].(string)
				must(t, do(t, "POST", "/v1/rooms/"+room+"/action", who.u.Token, obj{"action": "end"}), 200)
			}
		}
	}
	// Pausing rooms stops even the leader.
	must(t, do(t, "PATCH", p, admin.Token, obj{"roomsPaused": true}), 200)
	expect(t, do(t, "POST", p+"/rooms", leader.Token, obj{"title": "Evening chat"}), 409, "rooms_paused")
	// The audit log names who acted.
	var n int
	scan(t, &n, `select count(*) from audit_log where actor_id = $1 and action = 'club.message.delete'`, admin.ID)
	if n != 1 {
		t.Fatalf("audit rows = %d", n)
	}
}

func TestClubCreationEligibilityAndLimit(t *testing.T) {
	body := obj{"name": "Late night talks", "description": "", "language": "en", "category": "advice", "access": "public", "roomStarters": "members", "rules": []string{}}
	reason := func(r coretest.Resp) string {
		d, _ := r.Map(t)["error"].(obj)["details"].(obj)
		s, _ := d["reason"].(string)
		return s
	}
	// The age rule is off by default (0 days), so it is switched on for this check.
	app := coretest.App()
	oldDays := app.Limits().ClubMinAccountDays
	app.EditLimits(func(l *config.Limits) { l.ClubMinAccountDays = 7 })
	young := coretest.NewUser(t, "Young", "created_at = now() - interval '2 days'")
	r := expect(t, do(t, "POST", "/v1/clubs", young.Token, body), 403, "not_eligible")
	app.EditLimits(func(l *config.Limits) { l.ClubMinAccountDays = oldDays })
	if reason(r) != "account_age" {
		t.Fatalf("reason: %s", r.Body)
	}
	must(t, do(t, "POST", "/v1/clubs", young.Token, body), 200)
	low := coretest.NewUser(t, "Low", "rating_avg = 3.5", "rating_count = 12")
	if r := expect(t, do(t, "POST", "/v1/clubs", low.Token, body), 403, "not_eligible"); reason(r) != "rating" {
		t.Fatalf("reason: %s", r.Body)
	}
	// A rating that is not shown yet (under 5 ratings) does not count against the person.
	fresh := coretest.NewUser(t, "Fresh", "rating_avg = 2.0", "rating_count = 2")
	must(t, do(t, "POST", "/v1/clubs", fresh.Token, body), 200)
	restricted := coretest.NewUser(t, "Rest")
	exec(t, `insert into restrictions(user_id, level, features, rule) values($1,'limit','{posting}','spam')`, restricted.ID)
	if r := expect(t, do(t, "POST", "/v1/clubs", restricted.Token, body), 403, "not_eligible"); reason(r) != "restricted" {
		t.Fatalf("reason: %s", r.Body)
	}

	for _, bad := range []struct {
		field string
		value any
		code  string
	}{{"name", "ab", "validation"}, {"name", "call me 98765 43210 now", "content_rejected"}, {"description", "visit www.example.com", "content_rejected"},
		{"access", "open", "validation"}, {"rules", []string{"a1", "a2", "a3", "a4", "a5", "a6"}, "validation"}} {
		b := obj{}
		for k, v := range body {
			b[k] = v
		}
		b[bad.field] = bad.value
		expect(t, do(t, "POST", "/v1/clubs", coretest.NewUser(t, "Val").Token, b), 422, bad.code)
	}

	free := coretest.NewUser(t, "Free")
	c := must(t, do(t, "POST", "/v1/clubs", free.Token, body), 200).Map(t)
	if c["myRole"] != "leader" || c["memberCount"] != 1.0 || len(c["leaders"].([]any)) != 1 {
		t.Fatalf("club = %v", c)
	}
	r = expect(t, do(t, "POST", "/v1/clubs", free.Token, body), 429, "limit_reached")
	if d := r.Map(t)["error"].(obj)["details"].(obj); d["limit"] != 1.0 || d["plusRemoves"] != true {
		t.Fatalf("details = %v", d)
	}
	plus := coretest.NewUser(t, "Plus", "plan_tier = 'plus'")
	for i := 0; i < 5; i++ {
		must(t, do(t, "POST", "/v1/clubs", plus.Token, body), 200)
	}
	expect(t, do(t, "POST", "/v1/clubs", plus.Token, body), 429, "limit_reached")
}

func TestJoinFlows(t *testing.T) {
	leader, admin, u := coretest.NewUser(t, "Lead"), coretest.NewUser(t, "Adm"), coretest.NewUser(t, "Joiner")
	status := func(r coretest.Resp) any { return r.Map(t)["myStatus"] }

	// Public: straight in.
	pub := newClub(t, leader, nil)
	r := must(t, do(t, "POST", "/v1/clubs/"+pub+"/join", u.Token, nil), 200).Map(t)
	if r["myStatus"] != "member" || r["myRole"] != "member" || r["memberCount"] != 2.0 {
		t.Fatalf("public join = %v", r)
	}
	if r := must(t, do(t, "POST", "/v1/clubs/"+pub+"/leave", u.Token, nil), 200).Map(t); r["myStatus"] != nil || r["memberCount"] != 1.0 {
		t.Fatalf("leave = %v", r)
	}
	expect(t, do(t, "POST", "/v1/clubs/"+pub+"/leave", leader.Token, nil), 409, "leader_must_transfer")

	// Request to join: waits for a leader or admin.
	plus := coretest.NewUser(t, "PlusLead", "plan_tier = 'plus'")
	req := newClub(t, plus, obj{"access": "request"})
	makeAdminInvited := func(club string) {
		must(t, do(t, "POST", "/v1/clubs/"+club+"/invite", plus.Token, obj{"userIds": []string{admin.ID}}), 200)
		join(t, admin, club)
		must(t, do(t, "PATCH", "/v1/clubs/"+club+"/members/"+admin.ID, plus.Token, obj{"role": "admin"}), 200)
	}
	makeAdminInvited(req)
	if s := status(must(t, do(t, "POST", "/v1/clubs/"+req+"/join", u.Token, nil), 200)); s != "requested" {
		t.Fatalf("request join status = %v", s)
	}
	expect(t, do(t, "GET", "/v1/clubs/"+req+"/messages", u.Token, nil), 403, "forbidden")
	expect(t, do(t, "POST", "/v1/clubs/"+req+"/join-requests/"+u.ID, u.Token, obj{"approve": true}), 403, "forbidden")
	list := must(t, do(t, "GET", "/v1/clubs/"+req+"/join-requests", admin.Token, nil), 200).Map(t)["items"].([]any)
	if len(list) != 1 || list[0].(obj)["user"].(obj)["id"] != u.ID {
		t.Fatalf("join requests = %v", list)
	}
	must(t, do(t, "POST", "/v1/clubs/"+req+"/join-requests/"+u.ID, admin.Token, obj{"approve": true}), 204)
	if c := must(t, do(t, "GET", "/v1/clubs/"+req, u.Token, nil), 200).Map(t); c["myStatus"] != "member" || c["memberCount"] != 3.0 {
		t.Fatalf("after approve = %v", c)
	}

	// Private: invite only; visitors see About but no chat.
	priv := newClub(t, plus, obj{"access": "private"})
	expect(t, do(t, "POST", "/v1/clubs/"+priv+"/join", u.Token, nil), 403, "invite_only")
	must(t, do(t, "GET", "/v1/clubs/"+priv, u.Token, nil), 200)
	expect(t, do(t, "GET", "/v1/clubs/"+priv+"/messages", u.Token, nil), 403, "forbidden")
	must(t, do(t, "POST", "/v1/clubs/"+priv+"/invite", plus.Token, obj{"userIds": []string{u.ID}}), 200)
	if s := status(must(t, do(t, "POST", "/v1/clubs/"+priv+"/join", u.Token, nil), 200)); s != "member" {
		t.Fatalf("invited join status = %v", s)
	}

	// Banned people get a reason and cannot rejoin.
	must(t, do(t, "DELETE", "/v1/clubs/"+priv+"/members/"+u.ID, plus.Token, obj{"reason": "Spamming the chat"}), 204)
	expect(t, do(t, "POST", "/v1/clubs/"+priv+"/join", u.Token, nil), 403, "banned")
	// The banned member sees the reason on the club page (K6, issue 080); nobody else does.
	if got := must(t, do(t, "GET", "/v1/clubs/"+priv, u.Token, nil), 200).Map(t); got["myStatus"] != "banned" || got["banReason"] != "Spamming the chat" {
		t.Fatalf("club as the banned member sees it = %v", got)
	}
	if got := must(t, do(t, "GET", "/v1/clubs/"+priv, plus.Token, nil), 200).Map(t); got["banReason"] != nil {
		t.Fatalf("ban reason leaked to another member: %v", got["banReason"])
	}
	coretest.App().Wait()
	var notice string
	scan(t, &notice, `select body from activity where user_id = $1 and kind = 'moderation' order by created_at desc limit 1`, u.ID)
	if !strings.Contains(notice, "Spamming the chat") || !strings.Contains(notice, "appeal") {
		t.Fatalf("ban notice = %q", notice)
	}
	bans := must(t, do(t, "GET", "/v1/clubs/"+priv+"/bans", plus.Token, nil), 200).Map(t)["items"].([]any)
	if len(bans) != 1 || bans[0].(obj)["reason"] != "Spamming the chat" {
		t.Fatalf("bans = %v", bans)
	}
	must(t, do(t, "DELETE", "/v1/clubs/"+priv+"/bans/"+u.ID, plus.Token, nil), 204)
	expect(t, do(t, "POST", "/v1/clubs/"+priv+"/join", u.Token, nil), 403, "invite_only")

	// Club full.
	a := coretest.App()
	old := a.Limits().ClubMembersMax
	a.EditLimits(func(l *config.Limits) { l.ClubMembersMax = 1 })
	expect(t, do(t, "POST", "/v1/clubs/"+pub+"/join", u.Token, nil), 409, "club_full")
	// "Full" is on the brief, so the list can say so before a join attempt (K1, issue 082).
	sawFull := false
	for _, c := range must(t, do(t, "GET", "/v1/clubs?section=discover&limit=50", u.Token, nil), 200).Map(t)["items"].([]any) {
		if c.(obj)["id"] == pub {
			sawFull = c.(obj)["full"] == true
		}
	}
	if !sawFull {
		t.Fatal("a full club must be marked full in the list")
	}
	a.EditLimits(func(l *config.Limits) { l.ClubMembersMax = old })

	// Lists.
	mine := must(t, do(t, "GET", "/v1/clubs?section=mine", u.Token, nil), 200).Map(t)["items"].([]any)
	if len(mine) != 1 || mine[0].(obj)["id"] != req {
		t.Fatalf("mine = %v", mine)
	}
	discover := must(t, do(t, "GET", "/v1/clubs?section=discover&limit=50", u.Token, nil), 200).Map(t)["items"].([]any)
	for _, c := range discover {
		if c.(obj)["id"] == priv {
			t.Fatal("private clubs are not discoverable")
		}
	}
	if got := must(t, do(t, "GET", "/v1/clubs?section=suggested", u.Token, nil), 200).Map(t)["items"].([]any); len(got) > 3 {
		t.Fatalf("suggested = %d", len(got))
	}
}

func TestClubChatSlowModeMuteAndVisitors(t *testing.T) {
	leader, mem, visitor := coretest.NewUser(t, "Lead"), coretest.NewUser(t, "Mem"), coretest.NewUser(t, "Vis")
	club := newClub(t, leader, nil)
	join(t, mem, club)
	p := "/v1/clubs/" + club
	send := func(u coretest.User, text string) coretest.Resp {
		return do(t, "POST", p+"/messages", u.Token, obj{"kind": "text", "text": text})
	}
	for i := 0; i < 25; i++ {
		must(t, send(mem, fmt.Sprintf("message number %d", i)), 200)
	}
	// Visitors of a public club read the last 20 only and cannot send.
	v := must(t, do(t, "GET", p+"/messages?limit=50", visitor.Token, nil), 200).Map(t)
	if len(v["items"].([]any)) != 20 || v["nextCursor"] != nil {
		t.Fatalf("visitor sees %d", len(v["items"].([]any)))
	}
	expect(t, send(visitor, "let me in"), 403, "forbidden")
	if m := must(t, do(t, "GET", p+"/messages?limit=50", mem.Token, nil), 200).Map(t); len(m["items"].([]any)) != 25 {
		t.Fatalf("member sees %d", len(m["items"].([]any)))
	}
	expect(t, send(mem, "call me on 98765 43210 ok"), 422, "content_rejected")
	// A mention of a member is not a social handle.
	must(t, send(mem, "@Lead are you joining tonight?"), 200)
	expect(t, send(mem, "follow @some_handle99 everyone"), 422, "content_rejected")

	// Slow mode: one message per N seconds for members; the leader is exempt.
	expect(t, do(t, "PATCH", p, leader.Token, obj{"slowModeSec": 3}), 422, "validation")
	must(t, do(t, "PATCH", p, leader.Token, obj{"slowModeSec": 30}), 200)
	r := expect(t, send(mem, "too fast"), 429, "slow_mode")
	if retry := r.Map(t)["error"].(obj)["details"].(obj)["retryInSec"].(float64); retry < 1 || retry > 30 {
		t.Fatalf("retryInSec = %v", retry)
	}
	must(t, send(leader, "leader one"), 200)
	must(t, send(leader, "leader two"), 200)
	exec(t, `update club_members set last_message_at = now() - interval '31 seconds' where club_id = $1 and user_id = $2`, club, mem.ID)
	must(t, send(mem, "slow enough"), 200)
	must(t, do(t, "PATCH", p, leader.Token, obj{"slowModeSec": 0}), 200)

	// Muted members cannot send until the mute ends.
	must(t, do(t, "PATCH", p+"/members/"+mem.ID, leader.Token, obj{"muteFor": "1h"}), 200)
	expect(t, send(mem, "am I muted?"), 403, "muted")
	must(t, do(t, "PATCH", p+"/members/"+mem.ID, leader.Token, obj{"muteFor": nil}), 200)
	msg := must(t, send(mem, "back again"), 200).Map(t)

	// React and reply.
	re := must(t, do(t, "PUT", p+"/messages/"+msg["id"].(string)+"/reaction", leader.Token, obj{"emoji": "🔥"}), 200).Map(t)["reactions"].([]any)
	if len(re) != 1 || re[0].(obj)["count"] != 1.0 || re[0].(obj)["mine"] != true {
		t.Fatalf("reactions = %v", re)
	}
	if rep := must(t, do(t, "POST", p+"/messages", leader.Token, obj{"kind": "text", "text": "welcome back", "replyTo": msg["id"]}), 200).Map(t); rep["replyTo"] != msg["id"] {
		t.Fatalf("reply = %v", rep)
	}
	// A restricted account cannot chat.
	exec(t, `insert into restrictions(user_id, level, features, rule) values($1,'limit','{messages}','spam')`, mem.ID)
	expect(t, send(mem, "restricted"), 403, "restricted")
}

func TestBlockedAuthorIsHidden(t *testing.T) {
	leader, a, b := coretest.NewUser(t, "Lead"), coretest.NewUser(t, "Asha"), coretest.NewUser(t, "Bala")
	club := newClub(t, leader, nil)
	join(t, a, club)
	join(t, b, club)
	must(t, do(t, "POST", "/v1/clubs/"+club+"/messages", a.Token, obj{"kind": "text", "text": "hello from asha"}), 200)
	exec(t, `insert into blocks(user_id, blocked_id) values($1,$2)`, b.ID, a.ID)
	first := func(u coretest.User) obj {
		return must(t, do(t, "GET", "/v1/clubs/"+club+"/messages", u.Token, nil), 200).Map(t)["items"].([]any)[0].(obj)
	}
	if m := first(b); m["hidden"] != true || m["text"] != nil || m["author"] != nil {
		t.Fatalf("blocked author must be hidden: %v", m)
	}
	if m := first(leader); m["hidden"] != false || m["text"] != "hello from asha" {
		t.Fatalf("others still see it: %v", m)
	}
	// In a shared club each sees the other's messages hidden.
	must(t, do(t, "POST", "/v1/clubs/"+club+"/messages", b.Token, obj{"kind": "text", "text": "hello from bala"}), 200)
	if m := first(a); m["hidden"] != true || m["text"] != nil {
		t.Fatalf("blocker's messages are hidden from the blocked person: %v", m)
	}
}

func TestClubReportsQueueNeverHidesFromShyPy(t *testing.T) {
	leader, mem, reporter := coretest.NewUser(t, "Lead"), coretest.NewUser(t, "Mem"), coretest.NewUser(t, "Rep")
	club := newClub(t, leader, nil)
	join(t, mem, club)
	join(t, reporter, club)
	p := "/v1/clubs/" + club
	msg := must(t, do(t, "POST", p+"/messages", mem.Token, obj{"kind": "text", "text": "something rude"}), 200).Map(t)["id"].(string)
	for i := 0; i < 2; i++ {
		exec(t, `insert into reports(reporter_id, target_type, target_id, target_user_id, club_id, reason, club_status) values($1,'club_message',$2,$3,$4,'harassment','open')`, reporter.ID, msg, mem.ID, club)
	}
	items := must(t, do(t, "GET", p+"/reports", leader.Token, nil), 200).Map(t)["items"].([]any)
	if len(items) != 1 || items[0].(obj)["count"] != 2.0 || items[0].(obj)["target"].(obj)["preview"] != "something rude" {
		t.Fatalf("queue = %v", items)
	}
	rid := items[0].(obj)["id"].(string)
	expect(t, do(t, "POST", p+"/reports/"+rid, mem.Token, obj{"action": "delete"}), 403, "forbidden")
	must(t, do(t, "POST", p+"/reports/"+rid, leader.Token, obj{"action": "delete"}), 204)
	var open, handled, audits int
	scan(t, &open, `select count(*) from reports where club_id = $1 and status = 'open'`, club)
	scan(t, &handled, `select count(*) from reports where club_id = $1 and club_status = 'handled'`, club)
	scan(t, &audits, `select count(*) from audit_log where actor_id = $1 and action = 'club.report.delete'`, leader.ID)
	if open != 2 || handled != 2 || audits != 1 {
		t.Fatalf("open=%d handled=%d audits=%d", open, handled, audits)
	}
	if left := must(t, do(t, "GET", p+"/reports", leader.Token, nil), 200).Map(t)["items"].([]any); len(left) != 0 {
		t.Fatalf("queue after action = %v", left)
	}
	if msgs := must(t, do(t, "GET", p+"/messages", leader.Token, nil), 200).Map(t)["items"].([]any); len(msgs) != 0 {
		t.Fatalf("message should be removed: %v", msgs)
	}
	// Mute from the queue.
	exec(t, `insert into reports(reporter_id, target_type, target_id, target_user_id, club_id, reason, club_status) values($1,'profile',$2::text,$2::uuid,$3,'spam','open')`, reporter.ID, mem.ID, club)
	rid = must(t, do(t, "GET", p+"/reports", leader.Token, nil), 200).Map(t)["items"].([]any)[0].(obj)["id"].(string)
	must(t, do(t, "POST", p+"/reports/"+rid, leader.Token, obj{"action": "mute_1d"}), 204)
	expect(t, do(t, "POST", p+"/messages", mem.Token, obj{"kind": "text", "text": "still here"}), 403, "muted")
	// Ban from the queue: the member is told what the report was about, not a stock phrase.
	exec(t, `insert into reports(reporter_id, target_type, target_id, target_user_id, club_id, reason, club_status) values($1,'profile',$2::text,$2::uuid,$3,'harassment','open')`, reporter.ID, mem.ID, club)
	rid = must(t, do(t, "GET", p+"/reports", leader.Token, nil), 200).Map(t)["items"].([]any)[0].(obj)["id"].(string)
	must(t, do(t, "POST", p+"/reports/"+rid, leader.Token, obj{"action": "ban"}), 204)
	coretest.App().Wait()
	var notice string
	scan(t, &notice, `select body from activity where user_id = $1 and kind = 'moderation' order by created_at desc limit 1`, mem.ID)
	if !strings.Contains(notice, "Reason: Reported for harassment or hate. You can appeal") {
		t.Fatalf("ban notice = %q", notice)
	}
	if got := must(t, do(t, "GET", p, mem.Token, nil), 200).Map(t); got["banReason"] != "Reported for harassment or hate." {
		t.Fatalf("banReason = %v", got["banReason"])
	}
}

func TestDeleteAndTransferClub(t *testing.T) {
	leader, mem := coretest.NewUser(t, "Lead"), coretest.NewUser(t, "Mem")
	club := newClub(t, leader, nil)
	join(t, mem, club)
	p := "/v1/clubs/" + club
	c := must(t, do(t, "POST", p+"/transfer", leader.Token, obj{"toUserId": mem.ID}), 200).Map(t)
	if c["myRole"] != "admin" || c["leaders"].([]any)[0].(obj)["id"] != mem.ID {
		t.Fatalf("after transfer = %v", c)
	}
	expect(t, do(t, "DELETE", p, leader.Token, obj{"confirmName": "Chai and songs"}), 403, "forbidden")
	expect(t, do(t, "DELETE", p, mem.Token, obj{"confirmName": "chai"}), 422, "validation")
	must(t, do(t, "DELETE", p, mem.Token, obj{"confirmName": "Chai and songs"}), 204)
	expect(t, do(t, "GET", p, leader.Token, nil), 404, "not_found")
	coretest.App().Wait()
	var told int
	scan(t, &told, `select count(*) from activity where user_id = $1 and kind = 'club_role' and body like '%was deleted%'`, leader.ID)
	if told != 1 {
		t.Fatalf("members must be told: %d", told)
	}
	// The purge job removes content once the 7 days have passed.
	exec(t, `update clubs set delete_at = now() - interval '1 minute' where id = $1`, club)
	s := &svc{app: coretest.App()}
	if err := s.purgeDeletedClubs(context.Background()); err != nil {
		t.Fatal(err)
	}
	var status string
	scan(t, &status, `select status from clubs where id = $1`, club)
	if status != "removed" {
		t.Fatalf("status = %s", status)
	}
}

// K5: an inactive leader's club is offered to the longest-serving admin, who
// accepts or declines. Nothing moves without an answer (issue 083).
func TestInactiveLeaderLeadershipIsOffered(t *testing.T) {
	a := coretest.App()
	leader, first, second := coretest.NewUser(t, "Lead"), coretest.NewUser(t, "AdmOne"), coretest.NewUser(t, "AdmTwo")
	club := newClub(t, leader, nil)
	makeAdmin(t, leader, first, club)
	makeAdmin(t, leader, second, club)
	exec(t, `update club_members set joined_at = now() - interval '9 days' where club_id = $1 and user_id = $2`, club, first.ID)
	s := &svc{app: a}
	run := func() {
		t.Helper()
		if err := s.offerLeadership(context.Background()); err != nil {
			t.Fatal(err)
		}
		a.Wait()
	}
	view := func(u coretest.User) obj { return must(t, do(t, "GET", "/v1/clubs/"+club, u.Token, nil), 200).Map(t) }
	answer := func(u coretest.User, accept bool) coretest.Resp {
		return do(t, "POST", "/v1/clubs/"+club+"/leadership-offer", u.Token, obj{"accept": accept})
	}

	// An active leader: no offer.
	run()
	expect(t, answer(first, true), 409, "no_offer")

	exec(t, `update clubs set leader_active_at = now() - interval '61 days' where id = $1`, club)
	run()
	// Offered to the longest-serving admin only, and nothing has moved.
	if c := view(first); c["leadershipOffered"] != true || c["myRole"] != "admin" {
		t.Fatalf("first admin = %v %v", c["leadershipOffered"], c["myRole"])
	}
	if c := view(second); c["leadershipOffered"] == true {
		t.Fatal("only one admin is asked at a time")
	}
	// (Not read through the API as the leader: opening the club counts as the leader being active.)
	var leads string
	scan(t, &leads, `select leader_id::text from clubs where id = $1`, club)
	if leads != leader.ID {
		t.Fatal("leadership must not move without an answer")
	}
	expect(t, answer(second, true), 409, "no_offer")
	run() // a second pass does not ask anyone else while the offer is open
	if c := view(second); c["leadershipOffered"] == true {
		t.Fatal("an open offer must not be passed on")
	}

	// Declining passes the offer to the next admin on the next pass.
	must(t, answer(first, false), 200)
	run()
	if c := view(second); c["leadershipOffered"] != true {
		t.Fatal("the next admin should be asked after a decline")
	}
	if c := view(first); c["leadershipOffered"] == true {
		t.Fatal("someone who declined is not asked again")
	}

	// Accepting moves leadership and tells the old leader.
	got := must(t, answer(second, true), 200).Map(t)
	a.Wait()
	if got["myRole"] != "leader" || got["leadershipOffered"] == true {
		t.Fatalf("after accepting = %v", got)
	}
	if c := view(leader); c["myRole"] == "leader" {
		t.Fatal("the old leader no longer leads")
	}
	var told int
	scan(t, &told, `select count(*) from activity where user_id = $1 and kind = 'club_role' and body ilike '%passed to an admin%'`, leader.ID)
	if told != 1 {
		t.Fatalf("the old leader is told: %d", told)
	}

	// A leader who comes back ends an open offer.
	other := newClub(t, leader, obj{"name": "Second club"})
	makeAdmin(t, leader, first, other)
	exec(t, `update clubs set leader_active_at = now() - interval '61 days' where id = $1`, other)
	run()
	exec(t, `update clubs set leader_active_at = now() where id = $1`, other)
	run()
	expect(t, do(t, "POST", "/v1/clubs/"+other+"/leadership-offer", first.Token, obj{"accept": true}), 409, "no_offer")
}

// ---------- rooms ----------

func TestRoomLifecycle(t *testing.T) {
	a := coretest.App()
	oldSpeakers, oldOrphan := a.Limits().RoomSpeakers, a.Limits().RoomOrphanSec
	a.EditLimits(func(l *config.Limits) { l.RoomSpeakers, l.RoomOrphanSec = 2, 1 })
	defer a.EditLimits(func(l *config.Limits) { l.RoomSpeakers, l.RoomOrphanSec = oldSpeakers, oldOrphan })

	leader, l1, l2, l3 := coretest.NewUser(t, "Host"), coretest.NewUser(t, "One"), coretest.NewUser(t, "Two"), coretest.NewUser(t, "Three")
	club := newClub(t, leader, nil)
	for _, u := range []coretest.User{l1, l2} {
		join(t, u, club)
	}
	expect(t, do(t, "POST", "/v1/clubs/"+club+"/rooms", l1.Token, obj{"title": "Not allowed"}), 403, "forbidden")
	started := must(t, do(t, "POST", "/v1/clubs/"+club+"/rooms", leader.Token, obj{"title": "Evening chat"}), 200).Map(t)
	room := started["room"].(obj)
	id := room["id"].(string)
	if me := room["me"].(obj); me["role"] != "speaker" || me["moderator"] != true || me["muted"] != false || started["media"].(obj)["token"] == "" {
		t.Fatalf("starter = %v", me)
	}
	expect(t, do(t, "POST", "/v1/clubs/"+club+"/rooms", leader.Token, obj{"title": "Second"}), 409, "room_exists")
	p := "/v1/rooms/" + id
	act := func(u coretest.User, action, target string) coretest.Resp {
		return do(t, "POST", p+"/action", u.Token, obj{"action": action, "userId": target})
	}

	// The club shows as live and members are told.
	if live := must(t, do(t, "GET", "/v1/clubs?section=live", l1.Token, nil), 200).Map(t)["items"].([]any); len(live) != 1 || live[0].(obj)["live"].(obj)["roomId"] != id {
		t.Fatalf("live = %v", live)
	}
	a.Wait()
	var told int
	scan(t, &told, `select count(*) from activity where kind = 'room_live' and target_id = $1`, id)
	if told != 2 {
		t.Fatalf("room_live notices = %d", told)
	}

	// Listeners join muted, with a subscribe-only seat. Visitors of a public club may listen.
	for _, u := range []coretest.User{l1, l2, l3} {
		j := must(t, do(t, "POST", p+"/join", u.Token, nil), 200).Map(t)
		if me := j["room"].(obj)["me"].(obj); me["role"] != "listener" || me["muted"] != true || me["moderator"] != false {
			t.Fatalf("listener = %v", me)
		}
	}
	s := &svc{app: a}
	if !s.canSubscribe(l1.ID, "room:"+id) || s.canSubscribe(coretest.NewUser(t, "Out").ID, "room:"+id) || !s.canSubscribe(l1.ID, "club:"+club) {
		t.Fatal("channel authorisation is wrong")
	}
	must(t, do(t, "POST", p+"/chat", l1.Token, obj{"text": "hello room"}), 204)
	must(t, do(t, "POST", p+"/react", l1.Token, obj{"emoji": "👏"}), 204)

	// Raise hand → accept → speaker; the cap holds.
	expect(t, act(l1, "accept_hand", l1.ID), 403, "forbidden")
	expect(t, act(leader, "accept_hand", l1.ID), 409, "no_hand")
	expect(t, act(l1, "unmute", ""), 409, "not_speaker")
	must(t, act(l1, "raise_hand", ""), 200)
	must(t, act(l2, "raise_hand", ""), 200)
	after := must(t, act(leader, "accept_hand", l1.ID), 200).Map(t)
	if len(after["speakers"].([]any)) != 2 || after["listenerCount"] != 2.0 {
		t.Fatalf("after accept = %v", after)
	}
	expect(t, act(leader, "accept_hand", l2.ID), 409, "speakers_full")
	must(t, act(l1, "unmute", ""), 200)
	// A moderator's mute sticks: the speaker cannot undo it, and their audio is cut on the media server (issues 076, 077).
	muted := must(t, act(leader, "mute_user", l1.ID), 200).Map(t)
	a.Wait()
	for _, sp := range muted["speakers"].([]any) {
		if sp.(obj)["user"].(obj)["id"] == l1.ID && (sp.(obj)["muted"] != true || sp.(obj)["mutedByModerator"] != true) {
			t.Fatalf("muted speaker = %v", sp)
		}
	}
	if got := coretest.MediaState("room-"+id, l1.ID); got != "listen" {
		t.Fatalf("media after moderator mute = %q", got)
	}
	expect(t, act(l1, "unmute", ""), 409, "muted_by_moderator")
	expect(t, act(l2, "unmute_user", l1.ID), 403, "forbidden")
	must(t, act(leader, "unmute_user", l1.ID), 200)
	a.Wait()
	if got := coretest.MediaState("room-"+id, l1.ID); got != "publish" {
		t.Fatalf("media after the mute was lifted = %q", got)
	}
	must(t, act(l1, "unmute", ""), 200)
	must(t, act(l1, "mute", ""), 200)
	must(t, act(l1, "unmute", ""), 200) // a speaker's own mute stays theirs to undo
	// Moving to listeners frees the seat and returns a fresh (subscribe-only) media token.
	moved := must(t, act(l1, "to_listener", ""), 200).Map(t)
	if moved["me"].(obj)["role"] != "listener" || moved["media"] == nil {
		t.Fatalf("to_listener = %v", moved)
	}
	a.Wait()
	if got := coretest.MediaState("room-"+id, l1.ID); got != "listen" {
		t.Fatalf("media after moving to listeners = %q", got)
	}
	// Invite → accept invite.
	expect(t, act(l2, "accept_invite", ""), 409, "not_invited")
	must(t, act(leader, "invite", l2.ID), 200)
	if r := must(t, act(l2, "accept_invite", ""), 200).Map(t); r["me"].(obj)["role"] != "speaker" || r["media"] == nil {
		t.Fatalf("accept_invite = %v", r)
	}

	// Removed people cannot rejoin that room.
	expect(t, act(l2, "remove", l3.ID), 403, "forbidden")
	must(t, act(leader, "remove", l3.ID), 200)
	a.Wait()
	if got := coretest.MediaState("room-"+id, l3.ID); got != "ejected" {
		t.Fatalf("media after removal = %q", got)
	}
	expect(t, do(t, "POST", p+"/join", l3.Token, nil), 403, "removed")
	expect(t, do(t, "POST", p+"/chat", l3.Token, obj{"text": "still here?"}), 403, "forbidden")

	// Rights never pass by themselves: when the last moderator leaves, the countdown starts…
	must(t, do(t, "POST", p+"/leave", leader.Token, nil), 204)
	r := must(t, do(t, "GET", p, l1.Token, nil), 200).Map(t)
	if r["status"] != "ending" || r["endsAt"] == nil {
		t.Fatalf("after last moderator left = %v", r)
	}
	for _, sp := range r["speakers"].([]any) {
		if sp.(obj)["moderator"] == true {
			t.Fatal("nobody may become moderator automatically")
		}
	}
	// …a returning moderator cancels it…
	must(t, do(t, "POST", p+"/join", leader.Token, nil), 200)
	if r := must(t, do(t, "GET", p, l1.Token, nil), 200).Map(t); r["status"] != "live" || r["endsAt"] != nil {
		t.Fatalf("after moderator returned = %v", r)
	}
	// …and handing over first means no countdown at all.
	must(t, act(leader, "make_moderator", l2.ID), 200)
	must(t, do(t, "POST", p+"/leave", leader.Token, nil), 204)
	if r := must(t, do(t, "GET", p, l1.Token, nil), 200).Map(t); r["status"] != "live" {
		t.Fatalf("after hand-over = %v", r)
	}
	// The club's leader can take moderator rights away even from outside the room.
	expect(t, act(l1, "remove_moderator", l2.ID), 403, "forbidden")
	must(t, act(leader, "remove_moderator", l2.ID), 200)
	if r := must(t, do(t, "GET", p, l1.Token, nil), 200).Map(t); r["status"] != "ending" {
		t.Fatalf("no moderator left = %v", r)
	}
	// The room ends when the countdown runs out.
	deadline := time.Now().Add(8 * time.Second)
	for {
		if r := must(t, do(t, "GET", p, l1.Token, nil), 200).Map(t); r["status"] == "ended" {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("room did not end after the countdown")
		}
		time.Sleep(200 * time.Millisecond)
	}
	expect(t, do(t, "POST", p+"/join", l1.Token, nil), 409, "room_ended")
	if live := must(t, do(t, "GET", "/v1/clubs/"+club, l1.Token, nil), 200).Map(t)["live"]; live != nil {
		t.Fatalf("club still live: %v", live)
	}

	// A restart-safe sweep ends a room whose timer was lost.
	started = must(t, do(t, "POST", "/v1/clubs/"+club+"/rooms", leader.Token, obj{"title": "Second room"}), 200).Map(t)
	id2 := started["room"].(obj)["id"].(string)
	must(t, do(t, "POST", "/v1/rooms/"+id2+"/join", l1.Token, nil), 200)
	exec(t, `update room_people set present = false where room_id = $1 and user_id = $2`, id2, leader.ID)
	exec(t, `update rooms set status = 'ending', ends_at = now() - interval '1 second' where id = $1`, id2)
	if err := s.sweepRooms(context.Background()); err != nil {
		t.Fatal(err)
	}
	if r := must(t, do(t, "GET", "/v1/rooms/"+id2, l1.Token, nil), 200).Map(t); r["status"] != "ended" {
		t.Fatalf("sweep = %v", r["status"])
	}
	// An admin can end any room.
	admin := coretest.NewUser(t, "Adm")
	makeAdmin(t, leader, admin, club)
	id3 := must(t, do(t, "POST", "/v1/clubs/"+club+"/rooms", leader.Token, obj{"title": "Third room"}), 200).Map(t)["room"].(obj)["id"].(string)
	expect(t, do(t, "POST", "/v1/rooms/"+id3+"/action", l1.Token, obj{"action": "end"}), 403, "forbidden")
	if r := must(t, do(t, "POST", "/v1/rooms/"+id3+"/action", admin.Token, obj{"action": "end"}), 200).Map(t); r["status"] != "ended" {
		t.Fatalf("admin end = %v", r["status"])
	}
}

// ---------- chats ----------

func TestMessageRequestFlow(t *testing.T) {
	a, b := coretest.NewUser(t, "Asha"), coretest.NewUser(t, "Bala")
	open := func(from, to coretest.User, text string) coretest.Resp {
		return do(t, "POST", "/v1/conversations", from.Token, obj{"userId": to.ID, "text": text})
	}
	expect(t, open(a, b, ""), 422, "validation")
	// A first message to a stranger is shorter than a chat message (FirstMessageMax, issue 073).
	expect(t, open(a, b, strings.Repeat("a", coretest.App().Limits().FirstMessageMax+1)), 422, "validation")
	expect(t, open(a, b, "add me on insta id asha_99"), 422, "content_rejected")
	c := must(t, open(a, b, "Hi! Loved your topic about old songs."), 200).Map(t)
	id := c["id"].(string)
	if c["status"] != "request" || c["requestFromMe"] != true || c["lastMessage"].(obj)["text"] != "Hi! Loved your topic about old songs." {
		t.Fatalf("request = %v", c)
	}
	// One message only, text only, until accepted.
	expect(t, open(a, b, "one more thing"), 409, "request_pending")
	expect(t, do(t, "POST", "/v1/conversations/"+id+"/messages", a.Token, obj{"kind": "text", "text": "again"}), 409, "request_pending")
	expect(t, do(t, "POST", "/v1/conversations/"+id+"/accept", a.Token, nil), 403, "forbidden")

	reqs := must(t, do(t, "GET", "/v1/conversations?tab=requests", b.Token, nil), 200).Map(t)["items"].([]any)
	if len(reqs) != 1 || reqs[0].(obj)["requestFromMe"] != false || reqs[0].(obj)["unread"] != 1.0 || reqs[0].(obj)["peer"].(obj)["id"] != a.ID {
		t.Fatalf("incoming = %v", reqs)
	}
	if chats := must(t, do(t, "GET", "/v1/conversations?tab=chats", b.Token, nil), 200).Map(t)["items"].([]any); len(chats) != 0 {
		t.Fatalf("a request is not a chat yet: %v", chats)
	}
	if acc := must(t, do(t, "POST", "/v1/conversations/"+id+"/accept", b.Token, nil), 200).Map(t); acc["status"] != "active" {
		t.Fatalf("accept = %v", acc)
	}
	expect(t, do(t, "POST", "/v1/conversations/"+id+"/accept", b.Token, nil), 409, "request_closed")
	must(t, do(t, "POST", "/v1/conversations/"+id+"/messages", b.Token, obj{"kind": "text", "text": "Hello! my number is 98765 43210"}), 200)
	if chats := must(t, do(t, "GET", "/v1/conversations?tab=chats", a.Token, nil), 200).Map(t)["items"].([]any); len(chats) != 1 || chats[0].(obj)["unread"] != 1.0 {
		t.Fatalf("chats = %v", chats)
	}

	// Decline is silent: for the sender it simply stays pending.
	d := coretest.NewUser(t, "Dev")
	id2 := must(t, open(a, d, "Hey there, fellow cricket fan"), 200).Map(t)["id"].(string)
	must(t, do(t, "POST", "/v1/conversations/"+id2+"/decline", d.Token, nil), 204)
	if again := must(t, open(a, d, ""), 200).Map(t); again["status"] != "request" || again["requestFromMe"] != true {
		t.Fatalf("sender must not learn about the decline: %v", again)
	}
	expect(t, open(a, d, "hello??"), 409, "request_pending")
	if reqs := must(t, do(t, "GET", "/v1/conversations?tab=requests", d.Token, nil), 200).Map(t)["items"].([]any); len(reqs) != 0 {
		t.Fatalf("declined request still listed: %v", reqs)
	}
	var notices int
	scan(t, &notices, `select count(*) from activity where user_id = $1`, a.ID)
	if notices != 0 {
		t.Fatal("the sender must not be notified of a decline")
	}

	// Privacy: nobody / only people I've talked to. Blocks.
	closed := coretest.NewUser(t, "Closed")
	exec(t, `update user_settings set privacy = '{"whoCanMessage":"none"}' where user_id = $1`, closed.ID)
	expect(t, open(a, closed, "hello"), 403, "messages_off")
	onlyCalled := coretest.NewUser(t, "Called")
	exec(t, `update user_settings set privacy = '{"whoCanMessage":"called"}' where user_id = $1`, onlyCalled.ID)
	expect(t, open(a, onlyCalled, "hello"), 403, "messages_off")
	called(t, a, onlyCalled)
	if c := must(t, open(a, onlyCalled, "hello again"), 200).Map(t); c["status"] != "active" {
		t.Fatalf("people who have talked chat right away: %v", c)
	}
	blocker := coretest.NewUser(t, "Blocker")
	exec(t, `insert into blocks(user_id, blocked_id) values($1,$2)`, blocker.ID, a.ID)
	expect(t, open(a, blocker, "hello"), 403, "blocked")

	// Free plan: 5 message requests a day (two used above); Plus has no limit.
	for i := 0; i < 3; i++ {
		must(t, open(a, coretest.NewUser(t, "T"), "Hello, nice to meet you"), 200)
	}
	expect(t, open(a, coretest.NewUser(t, "T"), "Hello, nice to meet you"), 429, "limit_reached")
	plus := coretest.NewUser(t, "Plus", "plan_tier = 'plus'")
	for i := 0; i < 7; i++ {
		must(t, open(plus, coretest.NewUser(t, "T"), "Hello, nice to meet you"), 200)
	}

	// Requests expire after 14 days.
	exec(t, `update conversations set created_at = now() - interval '15 days' where id = $1`, id2)
	s := &svc{app: coretest.App()}
	if err := s.expireMessageRequests(context.Background()); err != nil {
		t.Fatal(err)
	}
	expect(t, do(t, "GET", "/v1/conversations/"+id2+"/messages", a.Token, nil), 404, "not_found")
	must(t, do(t, "GET", "/v1/conversations/"+id+"/messages", a.Token, nil), 200)
}

// chat returns an active conversation between two contacts.
func chat(t testing.TB, a, b coretest.User) string {
	t.Helper()
	called(t, a, b)
	c := must(t, do(t, "POST", "/v1/conversations", a.Token, obj{"userId": b.ID}), 200).Map(t)
	if c["status"] != "active" {
		t.Fatalf("chat = %v", c)
	}
	return c["id"].(string)
}

func TestMessagesIdempotencyReceiptsAndDelete(t *testing.T) {
	a, b, c := coretest.NewUser(t, "Asha"), coretest.NewUser(t, "Bala"), coretest.NewUser(t, "Chitra")
	id := chat(t, a, b)
	p := "/v1/conversations/" + id
	send := func(u coretest.User, body obj) coretest.Resp { return do(t, "POST", p+"/messages", u.Token, body) }
	list := func(u coretest.User) []any {
		return must(t, do(t, "GET", p+"/messages", u.Token, nil), 200).Map(t)["items"].([]any)
	}

	// Outsiders cannot read or send.
	expect(t, do(t, "GET", p+"/messages", c.Token, nil), 404, "not_found")
	expect(t, send(c, obj{"kind": "text", "text": "hi"}), 404, "not_found")

	// clientId makes a retried send return the first message.
	first := must(t, send(a, obj{"kind": "text", "text": "hello", "clientId": "c-1"}), 200).Map(t)
	again := must(t, send(a, obj{"kind": "text", "text": "hello", "clientId": "c-1"}), 200).Map(t)
	if first["id"] != again["id"] || len(list(a)) != 1 {
		t.Fatalf("retry created a second message: %v %v", first["id"], again["id"])
	}
	if first["fromMe"] != true || first["status"] != "sent" {
		t.Fatalf("first = %v", first)
	}
	if conv := must(t, do(t, "GET", "/v1/conversations", b.Token, nil), 200).Map(t)["items"].([]any)[0].(obj); conv["unread"] != 1.0 {
		t.Fatalf("unread after retry = %v", conv["unread"])
	}
	expect(t, send(a, obj{"kind": "text", "text": ""}), 422, "validation")
	expect(t, send(a, obj{"kind": "photo", "uploadId": "nope"}), 422, "validation")
	// M2 search runs on the server over the whole conversation, ignores case and matches literally.
	found := func(q string) int {
		return len(must(t, do(t, "GET", p+"/messages?q="+url.QueryEscape(q), a.Token, nil), 200).Map(t)["items"].([]any))
	}
	if found("HELL") != 1 || found("no such words") != 0 {
		t.Fatalf("search: %d %d", found("HELL"), found("no such words"))
	}
	if found("hell_") != 0 || found("h%o") != 0 {
		t.Fatal("search must match the term literally, not as a pattern")
	}
	expect(t, do(t, "GET", p+"/messages?q=x", a.Token, nil), 422, "validation")
	// A voice message must say how long it is, or the length limit could be skipped by leaving it out.
	expect(t, send(a, obj{"kind": "voice", "uploadId": "nope"}), 422, "validation")
	expect(t, send(a, obj{"kind": "voice", "uploadId": "nope", "durationSec": 100000}), 422, "validation")

	// Read receipts: "read" only when both have them on.
	status := func() any { return list(a)[0].(obj)["status"] }
	must(t, do(t, "POST", p+"/read", b.Token, obj{"upTo": first["id"]}), 204)
	if status() != "read" {
		t.Fatalf("both on: %v", status())
	}
	for _, off := range []coretest.User{b, a} {
		exec(t, `update user_settings set privacy = '{}'`)
		exec(t, `update user_settings set privacy = '{"readReceipts":false}' where user_id = $1`, off.ID)
		must(t, send(a, obj{"kind": "text", "text": "seen this?"}), 200)
		must(t, do(t, "POST", p+"/read", b.Token, nil), 204)
		if status() != "delivered" {
			t.Fatalf("receipts off for %s: %v", off.Nickname, status())
		}
	}
	exec(t, `update user_settings set privacy = '{}'`)
	coretest.App().Wait()
	if conv := must(t, do(t, "GET", "/v1/conversations", b.Token, nil), 200).Map(t)["items"].([]any)[0].(obj); conv["unread"] != 0.0 {
		t.Fatalf("unread after read = %v", conv["unread"])
	}

	// Photos: must be my own upload; blurred for a receiver who has never called the sender.
	stranger := coretest.NewUser(t, "Stranger")
	sid := must(t, do(t, "POST", "/v1/conversations", a.Token, obj{"userId": stranger.ID, "text": "Hello, nice to meet you"}), 200).Map(t)["id"].(string)
	must(t, do(t, "POST", "/v1/conversations/"+sid+"/accept", stranger.Token, nil), 200)
	var upload string
	scan(t, &upload, `insert into uploads(user_id, purpose, key, url) values($1,'chat_photo','k','http://x/photo.jpg') returning id`, a.ID)
	expect(t, do(t, "POST", "/v1/conversations/"+sid+"/messages", stranger.Token, obj{"kind": "photo", "uploadId": upload}), 422, "validation")
	// A photo still in review reaches nobody (M2 "photos are scanned before delivery").
	var held string
	scan(t, &held, `insert into uploads(user_id, purpose, key, url, status) values($1,'chat_photo','k2','http://x/held.jpg','in_review') returning id`, a.ID)
	expect(t, do(t, "POST", "/v1/conversations/"+sid+"/messages", a.Token, obj{"kind": "photo", "uploadId": held}), 409, "in_review")
	photo := must(t, do(t, "POST", "/v1/conversations/"+sid+"/messages", a.Token, obj{"kind": "photo", "uploadId": upload}), 200).Map(t)
	if photo["blurred"] != false || photo["mediaUrl"] != "http://x/photo.jpg" {
		t.Fatalf("sender's view = %v", photo)
	}
	theirs := func() obj {
		return must(t, do(t, "GET", "/v1/conversations/"+sid+"/messages", stranger.Token, nil), 200).Map(t)["items"].([]any)[0].(obj)
	}
	if theirs()["blurred"] != true {
		t.Fatal("photo from someone never called must be blurred")
	}
	expect(t, do(t, "POST", "/v1/messages/"+photo["id"].(string)+"/unblur", a.Token, nil), 403, "forbidden")
	must(t, do(t, "POST", "/v1/messages/"+photo["id"].(string)+"/unblur", stranger.Token, nil), 204)
	if theirs()["blurred"] != false {
		t.Fatal("unblur did not stick")
	}
	if m := must(t, send(a, obj{"kind": "photo", "uploadId": upload}), 200).Map(t); m["blurred"] != false {
		t.Fatal("contacts' photos are not blurred")
	}
	if got := list(b)[0].(obj); got["blurred"] != false {
		t.Fatal("contacts' photos are not blurred for the receiver")
	}

	// Reactions.
	if re := must(t, do(t, "PUT", "/v1/messages/"+first["id"].(string)+"/reaction", b.Token, obj{"emoji": "❤️"}), 200).Map(t)["reactions"].([]any); len(re) != 1 || re[0].(obj)["mine"] != true {
		t.Fatalf("reaction = %v", re)
	}

	// Delete for everyone: the sender only, within 1 hour.
	last := must(t, send(a, obj{"kind": "text", "text": "oops wrong chat"}), 200).Map(t)["id"].(string)
	expect(t, do(t, "DELETE", "/v1/messages/"+last+"?for=everyone", b.Token, nil), 403, "forbidden")
	must(t, do(t, "DELETE", "/v1/messages/"+last+"?for=everyone", a.Token, nil), 204)
	if got := list(b)[0].(obj); got["status"] != "deleted" || got["text"] != nil {
		t.Fatalf("deleted for everyone = %v", got)
	}
	exec(t, `update messages set created_at = now() - interval '61 minutes' where id = $1`, first["id"])
	expect(t, do(t, "DELETE", "/v1/messages/"+first["id"].(string)+"?for=everyone", a.Token, nil), 409, "too_late")
	// Delete for me hides it from me only.
	n := len(list(b))
	must(t, do(t, "DELETE", "/v1/messages/"+first["id"].(string)+"?for=me", a.Token, nil), 204)
	if len(list(a)) != n-1 || len(list(b)) != n {
		t.Fatalf("delete for me: a=%d b=%d", len(list(a)), len(list(b)))
	}

	// Blocked pairs: status "blocked", no sending.
	exec(t, `insert into blocks(user_id, blocked_id) values($1,$2)`, b.ID, a.ID)
	expect(t, send(a, obj{"kind": "text", "text": "hello?"}), 403, "blocked")
	for _, cv := range must(t, do(t, "GET", "/v1/conversations", a.Token, nil), 200).Map(t)["items"].([]any) {
		if cv.(obj)["id"] == id && cv.(obj)["status"] != "blocked" {
			t.Fatalf("conversation should read blocked: %v", cv)
		}
	}
	exec(t, `delete from blocks where user_id = $1`, b.ID)

	// Delete for me / clear: the chat leaves my list and returns, empty, with the next message.
	must(t, do(t, "DELETE", p, a.Token, nil), 204)
	for _, cv := range must(t, do(t, "GET", "/v1/conversations", a.Token, nil), 200).Map(t)["items"].([]any) {
		if cv.(obj)["id"] == id {
			t.Fatal("deleted chat still listed")
		}
	}
	must(t, send(b, obj{"kind": "text", "text": "are you there?"}), 200)
	if got := list(a); len(got) != 1 || got[0].(obj)["text"] != "are you there?" {
		t.Fatalf("after delete + new message = %v", got)
	}
}

func TestPinLimitAndCanRing(t *testing.T) {
	a := coretest.NewUser(t, "Asha")
	var ids []string
	var last coretest.User
	for i := 0; i < 6; i++ {
		last = coretest.NewUser(t, fmt.Sprintf("Friend%d", i))
		ids = append(ids, chat(t, a, last))
	}
	for _, id := range ids[:5] {
		if c := must(t, do(t, "PATCH", "/v1/conversations/"+id, a.Token, obj{"pinned": true}), 200).Map(t); c["pinned"] != true {
			t.Fatalf("pin = %v", c)
		}
	}
	expect(t, do(t, "PATCH", "/v1/conversations/"+ids[5], a.Token, obj{"pinned": true}), 429, "limit_reached")
	must(t, do(t, "PATCH", "/v1/conversations/"+ids[0], a.Token, obj{"pinned": true}), 200) // already pinned: fine
	must(t, do(t, "PATCH", "/v1/conversations/"+ids[0], a.Token, obj{"pinned": false, "muted": true}), 200)
	must(t, do(t, "PATCH", "/v1/conversations/"+ids[5], a.Token, obj{"pinned": true}), 200)
	items := must(t, do(t, "GET", "/v1/conversations?tab=chats", a.Token, nil), 200).Map(t)["items"].([]any)
	if len(items) != 6 || items[4].(obj)["pinned"] != true || items[5].(obj)["pinned"] != false || items[5].(obj)["muted"] != true {
		t.Fatalf("pinned chats come first: %v", items)
	}
	// canRing: the other person allows rings from Faves and I am in their Faves.
	if items[0].(obj)["canRing"] != false {
		t.Fatal("canRing is off by default")
	}
	exec(t, `update user_settings set privacy = '{"whoCanRing":"faves"}' where user_id = $1`, last.ID)
	exec(t, `insert into faves(user_id, fave_id) values($1,$2)`, last.ID, a.ID)
	if c := must(t, do(t, "PATCH", "/v1/conversations/"+ids[5], a.Token, obj{}), 200).Map(t); c["canRing"] != true {
		t.Fatalf("canRing = %v", c)
	}
}

// ---------- activity ----------

func TestActivity(t *testing.T) {
	u := coretest.NewUser(t, "Asha")
	var like, notice, old string
	scan(t, &like, `insert into activity(user_id, kind, body) values($1,'like','liked your topic') returning id`, u.ID)
	scan(t, &notice, `insert into activity(user_id, kind, body, sticky) values($1,'moderation','Your topic was removed',true) returning id`, u.ID)
	scan(t, &old, `insert into activity(user_id, kind, body, created_at) values($1,'fave','old',now() - interval '91 days') returning id`, u.ID)
	items := must(t, do(t, "GET", "/v1/activity", u.Token, nil), 200).Map(t)["items"].([]any)
	if len(items) != 2 || items[0].(obj)["createdAt"] == nil {
		t.Fatalf("90 days only: %v", items)
	}
	if only := must(t, do(t, "GET", "/v1/activity?kind=like", u.Token, nil), 200).Map(t)["items"].([]any); len(only) != 1 || only[0].(obj)["id"] != like {
		t.Fatalf("filter = %v", only)
	}
	read := func(id string) (r bool) {
		scan(t, &r, `select read from activity where id = $1`, id)
		return r
	}
	// Mark all as read leaves moderation notices until they are opened.
	must(t, do(t, "POST", "/v1/activity/read", u.Token, nil), 204)
	if !read(like) || read(notice) {
		t.Fatalf("like=%v notice=%v", read(like), read(notice))
	}
	must(t, do(t, "POST", "/v1/activity/read", u.Token, obj{"ids": []string{notice}}), 204)
	if !read(notice) {
		t.Fatal("opening a notice marks it read")
	}
	s := &svc{app: coretest.App()}
	if err := s.trimActivity(context.Background()); err != nil {
		t.Fatal(err)
	}
	var n int
	scan(t, &n, `select count(*) from activity where id = $1`, old)
	if n != 0 {
		t.Fatal("activity older than 90 days is deleted")
	}
}

// Clubs are a later release: while FEATURE_CLUBS is off the server itself
// refuses every club and room route, whatever the app shows. Chats stay open.
func TestClubRoutesAreOffWithTheFlag(t *testing.T) {
	a := coretest.App()
	u := coretest.NewUser(t, "Flagged")
	club := newClub(t, u, nil)
	a.Cfg.Features.Clubs = false
	defer func() { a.Cfg.Features.Clubs = true }()
	for _, c := range []struct{ method, path string }{
		{"GET", "/v1/clubs"}, {"GET", "/v1/clubs/" + club}, {"POST", "/v1/clubs"},
		{"GET", "/v1/clubs/" + club + "/messages"}, {"GET", "/v1/clubs/" + club + "/members"},
		{"POST", "/v1/clubs/" + club + "/rooms"}, {"GET", "/v1/rooms/" + club},
	} {
		expect(t, do(t, c.method, c.path, u.Token, obj{}), 403, "feature_off")
	}
	must(t, do(t, "GET", "/v1/conversations", u.Token, nil), 200)
	must(t, do(t, "GET", "/v1/activity", u.Token, nil), 200)
}

// A chat deleted "for me" is listed under tab=removed and can be put back;
// the messages cleared with it stay cleared (P6, issue 060).
func TestRemovedChatsCanBeRestored(t *testing.T) {
	a, b, c := coretest.NewUser(t, "Asha"), coretest.NewUser(t, "Bala"), coretest.NewUser(t, "Chitra")
	id := chat(t, a, b)
	p := "/v1/conversations/" + id
	must(t, do(t, "POST", p+"/messages", a.Token, obj{"kind": "text", "text": "before", "clientId": "r-1"}), 200)
	ids := func(u coretest.User, tab string) []string {
		var out []string
		for _, x := range must(t, do(t, "GET", "/v1/conversations?tab="+tab, u.Token, nil), 200).Map(t)["items"].([]any) {
			out = append(out, x.(obj)["id"].(string))
		}
		return out
	}
	if got := ids(a, "removed"); len(got) != 0 {
		t.Fatalf("nothing removed yet: %v", got)
	}
	must(t, do(t, "DELETE", p, a.Token, nil), 204)
	if chats, removed := ids(a, "chats"), ids(a, "removed"); len(chats) != 0 || len(removed) != 1 || removed[0] != id {
		t.Fatalf("after delete: chats=%v removed=%v", chats, removed)
	}
	if got := ids(b, "removed"); len(got) != 0 {
		t.Fatalf("the other person's list must not change: %v", got)
	}
	expect(t, do(t, "POST", p+"/restore", c.Token, nil), 404, "not_found")
	back := must(t, do(t, "POST", p+"/restore", a.Token, nil), 200).Map(t)
	if back["id"] != id || back["lastMessage"] != nil {
		t.Fatalf("restored chat must come back empty: %v", back)
	}
	if chats, removed := ids(a, "chats"), ids(a, "removed"); len(chats) != 1 || len(removed) != 0 {
		t.Fatalf("after restore: chats=%v removed=%v", chats, removed)
	}
}

// K1: among otherwise equal clubs, one with a recent upheld report ranks lower (issue 081).
func TestClubRankingUsesModerationRecord(t *testing.T) {
	viewer := coretest.NewUser(t, "RankViewer")
	clean := newClub(t, coretest.NewUser(t, "CleanLead", "plan_tier='plus', created_at=now()-interval '30 days'"), obj{"name": "Rank test tidy", "category": "tech", "language": "ta"})
	flagged := newClub(t, coretest.NewUser(t, "FlagLead", "plan_tier='plus', created_at=now()-interval '30 days'"), obj{"name": "Rank test messy", "category": "tech", "language": "ta"})
	// More members would normally put the flagged club first.
	exec(t, `update clubs set member_count = 50 where id = $1`, flagged)
	order := func() []string {
		var out []string
		for _, c := range must(t, do(t, "GET", "/v1/clubs?section=discover&q=Rank+test&limit=50", viewer.Token, nil), 200).Map(t)["items"].([]any) {
			out = append(out, c.(obj)["id"].(string))
		}
		return out
	}
	if got := order(); len(got) != 2 || got[0] != flagged {
		t.Fatalf("before any report the bigger club leads: %v", got)
	}
	exec(t, `insert into reports(target_type, target_id, club_id, reason, status, closed_at) values('club', $1::text, $2::uuid, 'harassment', 'actioned', now())`, flagged, flagged)
	if got := order(); got[0] != clean {
		t.Fatalf("an upheld report must lower the club: %v", got)
	}
	// An old upheld report no longer counts.
	exec(t, `update reports set closed_at = now() - interval '90 days' where club_id = $1`, flagged)
	if got := order(); got[0] != flagged {
		t.Fatalf("an old report must not count: %v", got)
	}
}

// A gift sent inside a club shows as a gift line in that club's chat (K2, issue 079).
func TestClubGiftLineAppearsInChat(t *testing.T) {
	a := coretest.App()
	leader, mem, outsider := coretest.NewUser(t, "GiftLead"), coretest.NewUser(t, "GiftMem"), coretest.NewUser(t, "GiftOut")
	club := newClub(t, leader, nil)
	join(t, mem, club)
	a.ClubGift(context.Background(), club, mem.ID, "Chai → GiftLead")
	a.ClubGift(context.Background(), club, outsider.ID, "Chai → GiftLead") // not a member: nothing is posted
	items := must(t, do(t, "GET", "/v1/clubs/"+club+"/messages", leader.Token, nil), 200).Map(t)["items"].([]any)
	gifts := 0
	for _, m := range items {
		if m := m.(obj); m["kind"] == "gift" {
			gifts++
			if m["text"] != "Chai → GiftLead" || m["author"].(obj)["id"] != mem.ID {
				t.Fatalf("gift line = %v", m)
			}
		}
	}
	if gifts != 1 {
		t.Fatalf("gift lines = %d", gifts)
	}
}
