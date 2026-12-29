package safety

import (
	"context"
	"fmt"
	"os"
	"strings"
	"testing"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/config"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/coretest"
)

func TestMain(m *testing.M) { os.Exit(coretest.Main(m, Register)) }

var bg = context.Background()

func exec(t *testing.T, sql string, args ...any) {
	t.Helper()
	if _, err := coretest.App().DB.Exec(bg, sql, args...); err != nil {
		t.Fatalf("exec: %v", err)
	}
}

func intOf(t *testing.T, sql string, args ...any) int {
	t.Helper()
	var n int
	if err := coretest.App().DB.QueryRow(bg, sql, args...).Scan(&n); err != nil {
		t.Fatalf("query: %v", err)
	}
	return n
}

func strOf(t *testing.T, sql string, args ...any) string {
	t.Helper()
	var s string
	if err := coretest.App().DB.QueryRow(bg, sql, args...).Scan(&s); err != nil {
		t.Fatalf("query: %v", err)
	}
	return s
}

func moderator(t *testing.T, name string) coretest.User { return staff(t, name, "moderator") }

// admin can also change the word list and read the audit log.
func admin(t *testing.T, name string) coretest.User { return staff(t, name, "admin") }

func staff(t *testing.T, name, role string) coretest.User {
	t.Helper()
	u := coretest.NewUser(t, name, "role='"+role+"'")
	tok, err := coretest.App().IssueAccess(u.ID, "", role)
	if err != nil {
		t.Fatal(err)
	}
	u.Token = tok
	return u
}

func report(t *testing.T, by coretest.User, typ, id, reason string, extra ...map[string]any) coretest.Resp {
	t.Helper()
	body := map[string]any{"target": map[string]any{"type": typ, "id": id}, "reason": reason}
	for _, e := range extra {
		for k, v := range e {
			body[k] = v
		}
	}
	return coretest.Do(t, "POST", "/v1/reports", by.Token, body)
}

func reportID(t *testing.T, r coretest.Resp) string {
	t.Helper()
	id, _ := coretest.Must(t, r, 200).Map(t)["id"].(string)
	if id == "" {
		t.Fatalf("no report id: %s", r.Body)
	}
	return id
}

func newTopic(t *testing.T, author coretest.User, text string) string {
	t.Helper()
	return strOf(t, `insert into topics(author_id, body, language, category, expires_at) values($1,$2,'en','chat', now() + interval '1 day') returning id::text`, author.ID, text)
}

func newCall(t *testing.T, a, b coretest.User) string {
	t.Helper()
	return strOf(t, `insert into calls(user_a, user_b, room, status, connected_at) values($1,$2,'room-' || gen_random_uuid(),'active', now()) returning id::text`, a.ID, b.ID)
}

func act(t *testing.T, mod coretest.User, reportID string, body map[string]any) coretest.Resp {
	t.Helper()
	return coretest.Do(t, "POST", "/v1/admin/cases/"+reportID+"/action", mod.Token, body)
}

func TestReportPriorityMapping(t *testing.T) {
	by := coretest.NewUser(t, "Meera")
	want := map[string]int{"underage": 1, "sexual": 1, "threat": 1, "impersonation": 1, "harassment": 2, "self_harm": 2, "personal_data": 2, "scam": 3, "other": 3}
	if len(want) != len(reasonPriority) {
		t.Fatalf("the PRD has 9 reasons, got %d", len(reasonPriority))
	}
	for reason, prio := range want {
		target := coretest.NewUser(t, "T-"+reason)
		resp := report(t, by, "profile", target.ID, reason)
		id := reportID(t, resp)
		if got := intOf(t, `select priority from reports where id=$1 and target_user_id=$2 and status='open'`, id, target.ID); got != prio {
			t.Errorf("%s: priority %d, want %d", reason, got, prio)
		}
		_, hasSupport := resp.Map(t)["supportServices"]
		if hasSupport != (reason == "self_harm") {
			t.Errorf("%s: supportServices present = %v", reason, hasSupport)
		}
	}
	other := coretest.NewUser(t, "Kabir")
	for name, c := range map[string]struct {
		typ, id, reason string
		status          int
	}{
		"unknown reason": {"profile", other.ID, "boring", 422},
		"unknown type":   {"planet", other.ID, "other", 422},
		"missing target": {"topic", other.ID, "other", 404},
		"bad id":         {"profile", "nope", "other", 404},
		"myself":         {"profile", by.ID, "other", 422},
	} {
		if r := report(t, by, c.typ, c.id, c.reason); r.Status != c.status {
			t.Errorf("%s: %d %s", name, r.Status, r.Body)
		}
	}
}

func TestReportEvidenceAndClubQueue(t *testing.T) {
	a := coretest.App()
	me := coretest.NewUser(t, "Riya")
	them := coretest.NewUser(t, "Dev")
	outsider := coretest.NewUser(t, "Omar")

	// A chat report attaches the last 20 messages.
	ua, ub := me.ID, them.ID
	if ua > ub {
		ua, ub = ub, ua
	}
	conv := strOf(t, `insert into conversations(user_a, user_b, status, requested_by) values($1,$2,'active',$3) returning id::text`, ua, ub, them.ID)
	var last string
	for i := 0; i < 25; i++ {
		last = strOf(t, `insert into messages(conversation_id, sender_id, body, created_at) values($1,$2,$3, now() - make_interval(secs => $4)) returning id::text`,
			conv, them.ID, fmt.Sprintf("message %d", i), 100-i)
	}
	id := reportID(t, report(t, me, "message", last, "harassment"))
	if n := intOf(t, `select jsonb_array_length(evidence->'messages') from reports where id=$1 and target_user_id=$2 and priority=2`, id, them.ID); n != 20 {
		t.Fatalf("evidence messages = %d, want 20", n)
	}
	if got := strOf(t, `select evidence->'messages'->19->>'text' from reports where id=$1`, id); got != "message 24" {
		t.Fatalf("newest message in evidence = %q", got)
	}
	if r := report(t, outsider, "message", last, "harassment"); r.Status != 404 {
		t.Fatalf("only people in the chat can report it: %d", r.Status)
	}

	// Club content goes to the club queue first, unless it is sexual, a threat or about a minor.
	club := strOf(t, `insert into clubs(name, leader_id) values('Chai Club', $1) returning id::text`, outsider.ID)
	msg := strOf(t, `insert into club_messages(club_id, author_id, body) values($1,$2,'rude words') returning id::text`, club, them.ID)
	id = reportID(t, report(t, me, "club_message", msg, "harassment"))
	if n := intOf(t, `select count(*) from reports where id=$1 and club_id=$2 and club_status='open' and target_user_id=$3
		and evidence->'message'->>'text'='rude words'`, id, club, them.ID); n != 1 {
		t.Fatal("club message report should carry the message and enter the club queue")
	}
	id = reportID(t, report(t, outsider, "club_message", msg, "sexual"))
	if n := intOf(t, `select count(*) from reports where id=$1 and club_id=$2 and club_status is null and priority=1`, id, club); n != 1 {
		t.Fatal("sexual content must skip the club queue")
	}
	room := strOf(t, `insert into rooms(club_id, title, started_by) values($1,'Late night',$2) returning id::text`, club, them.ID)
	id = reportID(t, report(t, me, "room", room, "other"))
	if n := intOf(t, `select count(*) from reports where id=$1 and club_id=$2 and target_user_id=$3`, id, club, them.ID); n != 1 {
		t.Fatal("room report should resolve the club and the starter")
	}

	// Topic, comment and call targets resolve to the right person.
	topic := newTopic(t, them, "A topic")
	comment := strOf(t, `insert into comments(topic_id, author_id, body) values($1,$2,'a comment') returning id::text`, topic, them.ID)
	call := newCall(t, them, me)
	for typ, tid := range map[string]string{"topic": topic, "comment": comment, "call": call, "photo": them.ID} {
		id = reportID(t, report(t, me, typ, tid, "other"))
		if n := intOf(t, `select count(*) from reports where id=$1 and target_user_id=$2`, id, them.ID); n != 1 {
			t.Errorf("%s: wrong target user", typ)
		}
	}
	if r := report(t, outsider, "call", call, "other"); r.Status != 404 {
		t.Fatalf("only people in the call can report it: %d", r.Status)
	}
	// A call can be reported for a limited time after it (C8); the server enforces the window.
	exec(t, `update calls set created_at = now() - interval '31 days', ended_at = now() - interval '31 days' where id=$1`, call)
	if r := report(t, me, "call", call, "other"); r.Status != 409 || r.Map(t)["error"].(map[string]any)["code"] != "report_window_closed" {
		t.Fatalf("old call report = %d %s", r.Status, r.Body)
	}

	// "Block this person too" blocks at once; the reported person gets no notice.
	reportID(t, report(t, me, "profile", them.ID, "scam", map[string]any{"alsoBlock": true}))
	a.Wait()
	if n := intOf(t, `select count(*) from blocks where user_id=$1 and blocked_id=$2`, me.ID, them.ID); n != 1 {
		t.Fatal("alsoBlock should block")
	}
	if n := intOf(t, `select count(*) from activity where user_id=$1`, them.ID); n != 0 {
		t.Fatalf("the reported person must not be told: %d notices", n)
	}
}

func TestDuplicateReportsMerge(t *testing.T) {
	by := coretest.NewUser(t, "Zoya")
	target := coretest.NewUser(t, "Arjun")
	first := reportID(t, report(t, by, "profile", target.ID, "other", map[string]any{"details": "first"}))
	second := reportID(t, report(t, by, "profile", target.ID, "threat", map[string]any{"details": "second"}))
	if first != second {
		t.Fatalf("want one merged report, got %s and %s", first, second)
	}
	if n := intOf(t, `select count(*) from reports where reporter_id=$1 and target_id=$2`, by.ID, target.ID); n != 1 {
		t.Fatalf("reports = %d, want 1", n)
	}
	if n := intOf(t, `select count(*) from reports where id=$1 and priority=1 and reason='threat' and details like '%first%second%'`, first); n != 1 {
		t.Fatal("the merge keeps the most serious reason and both details")
	}
	// After 24 hours it is a new report.
	exec(t, `update reports set created_at = now() - interval '25 hours' where id=$1`, first)
	if third := reportID(t, report(t, by, "profile", target.ID, "other")); third == first {
		t.Fatal("a report a day later must not merge")
	}
}

func TestReportCountNeverBansButGoodReportersRaisePriority(t *testing.T) {
	target := coretest.NewUser(t, "Tara")
	topic := newTopic(t, target, "Just a topic")
	// Three people without a track record: nothing changes.
	for i := 0; i < 3; i++ {
		reportID(t, report(t, coretest.NewUser(t, fmt.Sprintf("New%d", i)), "topic", topic, "other"))
	}
	if n := intOf(t, `select count(*) from reports where target_id=$1 and priority=3`, topic); n != 3 {
		t.Fatalf("reporters without history must not raise priority: %d", n)
	}
	// Three reporters whose past reports were upheld: the case moves to priority 1.
	for i := 0; i < 3; i++ {
		good := coretest.NewUser(t, fmt.Sprintf("Good%d", i))
		exec(t, `insert into reports(reporter_id, target_type, target_id, reason, status) values($1,'profile',gen_random_uuid()::text,'other','actioned')`, good.ID)
		reportID(t, report(t, good, "topic", topic, "other"))
	}
	if n := intOf(t, `select count(*) from reports where target_id=$1 and status='open' and priority=1`, topic); n != 6 {
		t.Fatalf("priority-1 reports = %d, want 6", n)
	}
	// Six reports, and still nobody is restricted or banned and the topic is up.
	if n := intOf(t, `select count(*) from restrictions where user_id=$1`, target.ID); n != 0 {
		t.Fatalf("reports alone created %d restrictions", n)
	}
	if st := strOf(t, `select u.status || '/' || t.status from users u, topics t where u.id=$1 and t.id=$2`, target.ID, topic); st != "active/active" {
		t.Fatalf("status = %s", st)
	}
}

func TestBlockEndsCallCancelsRequestsRemovesFaves(t *testing.T) {
	me := coretest.NewUser(t, "Sana")
	them := coretest.NewUser(t, "Neel")
	third := coretest.NewUser(t, "Ishaan")
	exec(t, `insert into faves(user_id, fave_id) values($1,$2),($2,$1),($1,$3)`, me.ID, them.ID, third.ID)
	exec(t, `insert into talk_requests(from_id, to_id, expires_at) values($1,$2, now() + interval '2 minutes'), ($2,$1, now() + interval '2 minutes'), ($3,$2, now() + interval '2 minutes')`, them.ID, me.ID, third.ID)
	exec(t, `insert into talk_requests(from_id, to_id, status, expires_at) values($1,$2,'declined', now())`, them.ID, me.ID)
	call := newCall(t, them, me)
	otherCall := newCall(t, third, coretest.NewUser(t, "Lata"))

	coretest.Must(t, coretest.Do(t, "PUT", "/v1/blocks/"+them.ID, me.Token, map[string]any{"alsoReport": true}), 204)
	coretest.Must(t, coretest.Do(t, "PUT", "/v1/blocks/"+them.ID, me.Token, nil), 204) // again is fine

	checks := map[string]struct {
		sql  string
		want int
	}{
		"block stored":                    {`select count(*) from blocks where user_id=$1 and blocked_id=$2`, 1},
		"faves removed both ways":         {`select count(*) from faves where (user_id=$1 and fave_id=$2) or (user_id=$2 and fave_id=$1)`, 0},
		"other faves kept":                {`select count(*) from faves where user_id=$1 and fave_id<>$2`, 1},
		"waiting requests cancelled":      {`select count(*) from talk_requests where status='cancelled' and closed_at is not null and ((from_id=$1 and to_id=$2) or (from_id=$2 and to_id=$1))`, 2},
		"final request states untouched":  {`select count(*) from talk_requests where status='declined' and from_id=$2 and to_id=$1`, 1},
		"other people's requests waiting": {`select count(*) from talk_requests where status='waiting' and to_id=$1 and from_id<>$2`, 1},
		"also report filed":               {`select count(*) from reports where reporter_id=$1 and target_user_id=$2 and target_type='profile'`, 1},
	}
	for name, c := range checks {
		if got := intOf(t, c.sql, me.ID, them.ID); got != c.want {
			t.Errorf("%s: %d, want %d", name, got, c.want)
		}
	}
	if st := strOf(t, `select status || '/' || coalesce(end_reason,'') from calls where id=$1`, call); st != "ended/blocked" {
		t.Errorf("call = %s", st)
	}
	// A block cuts the audio at once, and only for that call.
	coretest.App().Wait()
	if !coretest.RoomClosed(strOf(t, `select room from calls where id=$1`, call)) {
		t.Error("media room left open after a block")
	}
	if coretest.RoomClosed(strOf(t, `select room from calls where id=$1`, otherCall)) {
		t.Error("someone else's media room was closed")
	}
	if st := strOf(t, `select status from calls where id=$1`, otherCall); st != "active" {
		t.Errorf("unrelated call = %s", st)
	}
	if n := intOf(t, `select count(*) from activity where user_id=$1`, them.ID); n != 0 {
		t.Errorf("the blocked person must not be told")
	}
	for name, r := range map[string]coretest.Resp{
		"self":    coretest.Do(t, "PUT", "/v1/blocks/"+me.ID, me.Token, nil),
		"unknown": coretest.Do(t, "PUT", "/v1/blocks/00000000-0000-4000-8000-000000000000", me.Token, nil),
	} {
		if r.Status != 422 && r.Status != 404 {
			t.Errorf("%s: %d", name, r.Status)
		}
	}
	// Unblocking does not restore Faves.
	coretest.Must(t, coretest.Do(t, "DELETE", "/v1/blocks/"+them.ID, me.Token, nil), 204)
	if n := intOf(t, `select (select count(*) from blocks where user_id=$1 and blocked_id=$2) + (select count(*) from faves where user_id=$1 and fave_id=$2)`, me.ID, them.ID); n != 0 {
		t.Errorf("after unblock: %d", n)
	}
}

func TestAdminIsForModeratorsOnly(t *testing.T) {
	u := coretest.NewUser(t, "Plain")
	id := "00000000-0000-4000-8000-000000000000"
	for _, c := range [][2]string{
		{"GET", "/v1/admin/queue"}, {"GET", "/v1/admin/cases/" + id}, {"POST", "/v1/admin/cases/" + id + "/action"},
		{"GET", "/v1/admin/appeals"}, {"POST", "/v1/admin/appeals/" + id}, {"GET", "/v1/admin/wordlist"}, {"PUT", "/v1/admin/wordlist"}, {"GET", "/v1/admin/audit"},
	} {
		if r := coretest.Do(t, c[0], c[1], u.Token, nil); r.Status != 403 || r.ErrCode() != "forbidden" {
			t.Errorf("%s %s as a user: %d %s", c[0], c[1], r.Status, r.Body)
		}
		if r := coretest.Do(t, c[0], c[1], "", nil); r.Status != 401 {
			t.Errorf("%s %s signed out: %d", c[0], c[1], r.Status)
		}
	}
}

func TestCaseActionRestrictionAndAppeal(t *testing.T) {
	a := coretest.App()
	mod := moderator(t, "ModOne")
	mod2 := moderator(t, "ModTwo")
	reporter := coretest.NewUser(t, "Lata")
	second := coretest.NewUser(t, "Vikram")
	bad := coretest.NewUser(t, "Rude")
	exec(t, `update user_settings set app='{"language":"hi"}' where user_id=$1`, bad.ID)
	topic := newTopic(t, bad, "Something rude about someone")
	id := reportID(t, report(t, reporter, "topic", topic, "harassment", map[string]any{"details": "so rude"}))
	reportID(t, report(t, second, "topic", topic, "other"))

	// Queue: priority order, with the reporter's accuracy.
	q := coretest.Must(t, coretest.Do(t, "GET", "/v1/admin/queue?priority=2&limit=50", mod.Token, nil), 200).Map(t)
	var item map[string]any
	for _, it := range q["items"].([]any) {
		if it := it.(map[string]any); it["id"] == id {
			item = it
		}
	}
	if item == nil || item["reportCount"] != float64(2) || item["dueAt"] == nil || item["reporter"].(map[string]any)["weight"] != 0.5 ||
		item["targetUser"].(map[string]any)["id"] != bad.ID {
		t.Fatalf("queue item = %v", item)
	}
	c := coretest.Must(t, coretest.Do(t, "GET", "/v1/admin/cases/"+id, mod.Token, nil), 200).Map(t)
	if c["content"] != "Something rude about someone" || c["report"].(map[string]any)["evidence"].(map[string]any)["text"] == nil ||
		len(c["history"].(map[string]any)["reports"].([]any)) != 1 || len(c["templates"].([]any)) < 5 {
		t.Fatalf("case = %v", c)
	}

	// Validation of the action.
	for name, body := range map[string]map[string]any{
		"unknown action":   {"action": "shadowban", "templateKey": "harassment"},
		"no template":      {"action": "warn"},
		"limit no feature": {"action": "limit", "templateKey": "harassment", "days": 7},
		"limit bad days":   {"action": "limit", "templateKey": "harassment", "days": 31, "features": []string{"calls"}},
		"bad feature":      {"action": "limit", "templateKey": "harassment", "days": 7, "features": []string{"breathing"}},
	} {
		if r := act(t, mod, id, body); r.Status != 422 {
			t.Errorf("%s: %d %s", name, r.Status, r.Body)
		}
	}

	res := coretest.Must(t, act(t, mod, id, map[string]any{"action": "limit", "features": []string{"calls"}, "days": 7, "templateKey": "harassment", "note": "first time", "removeContent": true}), 200).Map(t)
	x := res["restriction"].(map[string]any)
	rid := x["id"].(string)
	if x["level"] != "limit" || x["endsAt"] == nil || x["content"] != "Something rude about someone" || x["rule"] != templates["harassment"].Rule ||
		x["reason"] != templates["harassment"].HI || x["appeal"].(map[string]any)["status"] != "none" {
		t.Fatalf("restriction = %v", x)
	}
	if r := act(t, mod2, id, map[string]any{"action": "dismiss"}); r.Status != 409 || r.ErrCode() != "case_closed" {
		t.Fatalf("closed case: %d %s", r.Status, r.Body)
	}
	a.Wait()

	// The restriction blocks exactly the limited feature.
	if err := a.Require(bg, a.DB, bad.ID, "calls"); err == nil {
		t.Fatal("calls should be restricted")
	}
	if err := a.Require(bg, a.DB, bad.ID, "posting"); err != nil {
		t.Fatalf("posting should still work: %v", err)
	}
	checks := []struct {
		name string
		want int
		sql  string
		args []any
	}{
		{"both reports closed", 2, `select count(*) from reports where target_id=$1 and status='actioned' and decision='limit' and moderator_id=$2`, []any{topic, mod.ID}},
		{"topic removed", 1, `select count(*) from topics where id=$1 and status='rejected'`, []any{topic}},
		{"sticky moderation notice", 1, `select count(*) from activity where user_id=$1 and kind='moderation' and sticky and target_type='restriction' and target_id=$2`, []any{bad.ID, rid}},
		{"reporters told", 2, `select count(*) from activity where user_id in ($1, $2) and kind='report_update'`, []any{reporter.ID, second.ID}},
		{"audit written", 1, `select count(*) from audit_log where actor_id=$1 and action='case.limit' and data->>'restrictionId'=$2`, []any{mod.ID, rid}},
	}
	for _, c := range checks {
		if got := intOf(t, c.sql, c.args...); got != c.want {
			t.Errorf("%s: %d, want %d", c.name, got, c.want)
		}
	}
	// The notice never names the reporter.
	if n := intOf(t, `select count(*) from activity where user_id=$1 and ($2::uuid = any(actor_ids) or $3::uuid = any(actor_ids))`, bad.ID, reporter.ID, second.ID); n != 0 {
		t.Fatal("the reported person must never learn who reported")
	}

	// R3 screen.
	mine := coretest.Must(t, coretest.Do(t, "GET", "/v1/restriction", bad.Token, nil), 200).Map(t)
	if mine["id"] != rid || mine["features"].([]any)[0] != "calls" {
		t.Fatalf("GET /restriction = %v", mine)
	}
	if r := coretest.Must(t, coretest.Do(t, "GET", "/v1/restriction", reporter.Token, nil), 200); string(r.Body) != "null\n" {
		t.Fatalf("no restriction should be null, got %q", r.Body)
	}

	// One appeal per action, by its owner, up to 1,000 characters.
	appeal := "/v1/restriction/" + rid + "/appeal"
	long := make([]byte, 1001)
	for i := range long {
		long[i] = 'a'
	}
	if r := coretest.Do(t, "POST", appeal, bad.Token, map[string]any{"text": string(long)}); r.Status != 422 {
		t.Fatalf("long appeal: %d", r.Status)
	}
	if r := coretest.Do(t, "POST", appeal, reporter.Token, map[string]any{"text": "not mine"}); r.Status != 404 {
		t.Fatalf("someone else's restriction: %d", r.Status)
	}
	got := coretest.Must(t, coretest.Do(t, "POST", appeal, bad.Token, map[string]any{"text": "I was joking"}), 200).Map(t)
	if ap := got["appeal"].(map[string]any); ap["status"] != "pending" || ap["text"] != "I was joking" {
		t.Fatalf("appeal = %v", got)
	}
	if r := coretest.Do(t, "POST", appeal, bad.Token, map[string]any{"text": "again"}); r.Status != 409 || r.ErrCode() != "already_appealed" {
		t.Fatalf("second appeal: %d %s", r.Status, r.Body)
	}

	// The appeal is decided by a different moderator, with a reply.
	list := coretest.Must(t, coretest.Do(t, "GET", "/v1/admin/appeals?limit=50", mod.Token, nil), 200).Map(t)
	var appealID string
	for _, it := range list["items"].([]any) {
		if it := it.(map[string]any); it["restriction"].(map[string]any)["id"] == rid {
			appealID = it["id"].(string)
			if it["canDecide"] != false || it["text"] != "I was joking" {
				t.Fatalf("appeal item = %v", it)
			}
		}
	}
	if appealID == "" {
		t.Fatal("appeal missing from the queue")
	}
	decide := "/v1/admin/appeals/" + appealID
	if r := coretest.Do(t, "POST", decide, mod.Token, map[string]any{"decision": "upheld", "reply": "stands"}); r.Status != 403 || r.ErrCode() != "same_moderator" {
		t.Fatalf("same moderator: %d %s", r.Status, r.Body)
	}
	if r := coretest.Do(t, "POST", decide, mod2.Token, map[string]any{"decision": "overturned", "reply": "  "}); r.Status != 422 {
		t.Fatalf("reply is required: %d", r.Status)
	}
	coretest.Must(t, coretest.Do(t, "POST", decide, mod2.Token, map[string]any{"decision": "overturned", "reply": "The context shows it was friendly banter."}), 200)
	if r := coretest.Do(t, "POST", decide, mod2.Token, map[string]any{"decision": "upheld", "reply": "changed my mind"}); r.Status != 409 {
		t.Fatalf("decided appeal: %d", r.Status)
	}
	a.Wait()
	if err := a.Require(bg, a.DB, bad.ID, "calls"); err != nil {
		t.Fatalf("overturned restriction must lift: %v", err)
	}
	old := coretest.Must(t, coretest.Do(t, "GET", "/v1/restriction/"+rid, bad.Token, nil), 200).Map(t)
	if ap := old["appeal"].(map[string]any); ap["status"] != "overturned" || ap["reply"] == nil || ap["decidedAt"] == nil {
		t.Fatalf("decided appeal = %v", old)
	}
	audit := coretest.Must(t, coretest.Do(t, "GET", "/v1/admin/audit?action=appeal.overturned&actor="+mod2.ID, admin(t, "Auditor").Token, nil), 200).Map(t)
	if len(audit["items"].([]any)) != 1 {
		t.Fatalf("audit = %v", audit)
	}
}

func TestBanEndsCallsAndDismissTellsReporter(t *testing.T) {
	a := coretest.App()
	mod := moderator(t, "ModBan")
	reporter := coretest.NewUser(t, "Asha")
	bad := coretest.NewUser(t, "Creep")
	peer := coretest.NewUser(t, "Peer")
	call := newCall(t, bad, peer)
	exec(t, `insert into talk_requests(from_id, to_id, expires_at) values($1,$2, now() + interval '2 minutes')`, bad.ID, reporter.ID)
	id := reportID(t, report(t, reporter, "profile", bad.ID, "threat"))

	res := coretest.Must(t, act(t, mod, id, map[string]any{"action": "ban", "templateKey": "threat"}), 200).Map(t)
	if x := res["restriction"].(map[string]any); x["level"] != "ban" || x["endsAt"] != nil {
		t.Fatalf("ban = %v", x)
	}
	a.Wait()
	if !coretest.RoomClosed(strOf(t, `select room from calls where id=$1`, call)) {
		t.Error("media room left open after a ban")
	}
	if st := strOf(t, `select status from users where id=$1`, bad.ID); st != "banned" {
		t.Fatalf("user status = %s", st)
	}
	if st := strOf(t, `select status || '/' || end_reason from calls where id=$1`, call); st != "ended/moderation" {
		t.Fatalf("call = %s", st)
	}
	if n := intOf(t, `select count(*) from talk_requests where from_id=$1 and status='cancelled'`, bad.ID); n != 1 {
		t.Fatal("waiting requests of a banned user should close")
	}
	if err := a.Require(bg, a.DB, bad.ID, "messages"); err == nil {
		t.Fatal("a banned user is restricted everywhere")
	}
	// Moderators cannot act on staff or on themselves.
	staff := reportID(t, report(t, reporter, "profile", mod.ID, "other"))
	if r := act(t, moderator(t, "ModX"), staff, map[string]any{"action": "ban", "templateKey": "other"}); r.Status != 403 {
		t.Fatalf("acting on staff: %d", r.Status)
	}

	// Dismiss: no restriction, the reporter still hears back.
	nice := coretest.NewUser(t, "Nice")
	id = reportID(t, report(t, reporter, "profile", nice.ID, "other"))
	res = coretest.Must(t, act(t, mod, id, map[string]any{"action": "dismiss", "note": "nothing wrong"}), 200).Map(t)
	if res["restriction"] != nil || res["report"].(map[string]any)["status"] != "dismissed" {
		t.Fatalf("dismiss = %v", res)
	}
	a.Wait()
	if n := intOf(t, `select (select count(*) from restrictions where user_id=$1) + (select count(*) from activity where user_id=$1)`, nice.ID); n != 0 {
		t.Fatal("a dismissed report must leave no trace for the reported person")
	}
	if n := intOf(t, `select count(*) from activity where user_id=$1 and kind='report_update'`, reporter.ID); n != 2 {
		t.Fatalf("reporter updates = %d, want 2", n)
	}
}

func TestWordlist(t *testing.T) {
	mod := admin(t, "AdminWords")
	// Moderators can read the list but only an admin can change it or read the audit log.
	plain := moderator(t, "ModWords")
	coretest.Must(t, coretest.Do(t, "GET", "/v1/admin/wordlist", plain.Token, nil), 200)
	coretest.Must(t, coretest.Do(t, "PUT", "/v1/admin/wordlist", plain.Token, map[string]any{"words": []string{"zzbadword"}}), 403)
	coretest.Must(t, coretest.Do(t, "GET", "/v1/admin/audit", plain.Token, nil), 403)
	rule := core.TextRule{Min: 1, Max: 100}
	if err := core.CheckText("that is so zzbadword", rule); err != nil {
		t.Fatalf("not banned yet: %v", err)
	}
	got := coretest.Must(t, coretest.Do(t, "PUT", "/v1/admin/wordlist", mod.Token, map[string]any{"words": []string{" ZZbadword ", "zzbadword", "zzother"}}), 200).Map(t)
	if len(got["words"].([]any)) != 2 {
		t.Fatalf("words = %v", got)
	}
	if err := core.CheckText("that is so zzbadword", rule); err == nil {
		t.Fatal("the new word should be rejected at once")
	}
	if r := coretest.Do(t, "PUT", "/v1/admin/wordlist", mod.Token, map[string]any{"words": []string{"x"}}); r.Status != 422 {
		t.Fatalf("short word: %d", r.Status)
	}
	coretest.Must(t, coretest.Do(t, "PUT", "/v1/admin/wordlist", mod.Token, map[string]any{"words": []string{}}), 200)
	list := coretest.Must(t, coretest.Do(t, "GET", "/v1/admin/wordlist", mod.Token, nil), 200).Map(t)
	if len(list["words"].([]any)) != 0 || core.CheckText("that is so zzbadword", rule) != nil {
		t.Fatalf("cleared list = %v", list)
	}
}

func TestJobs(t *testing.T) {
	a := coretest.App()
	s := &service{app: a}
	u := coretest.NewUser(t, "Timed")
	exec(t, `insert into restrictions(user_id, level, features, rule, ends_at) values($1,'limit','{calls}','r', now() - interval '1 minute'), ($1,'limit','{posting}','r', now() + interval '1 day')`, u.ID)
	if err := s.expireRestrictions(bg); err != nil {
		t.Fatal(err)
	}
	if n := intOf(t, `select count(*) from restrictions where user_id=$1 and active`, u.ID); n != 1 {
		t.Fatalf("active restrictions = %d, want 1", n)
	}

	// Ban evasion: a new account on a banned account's device gets a priority-1 system report, once.
	banned := coretest.NewUser(t, "Banned", "status='banned'")
	fresh := coretest.NewUser(t, "Fresh")
	clean := coretest.NewUser(t, "Clean")
	exec(t, `insert into devices(user_id, platform, push_token, model) values($1,'android','tok-1','Pixel 8'), ($2,'android','tok-1','Pixel 8'), ($3,'android','tok-2','Pixel 8')`, banned.ID, fresh.ID, clean.ID)
	for i := 0; i < 2; i++ {
		if err := s.detectBanEvasion(bg); err != nil {
			t.Fatal(err)
		}
	}
	if n := intOf(t, `select count(*) from reports where reporter_id is null and priority=1 and target_user_id=$1 and evidence->>'bannedUserId'=$2`, fresh.ID, banned.ID); n != 1 {
		t.Fatalf("ban-evasion reports = %d, want 1", n)
	}
	if n := intOf(t, `select count(*) from reports where target_user_id=$1`, clean.ID); n != 0 {
		t.Fatal("a different device must not be flagged")
	}
	if st := strOf(t, `select status from users where id=$1`, fresh.ID); st != "active" {
		t.Fatal("the signal never restricts by itself")
	}
}

// Grievances reach staff ordered by their deadline, overdue ones are marked, a
// reply closes the ticket once and tells the person, and only staff get in.
func TestTicketQueueAndReply(t *testing.T) {
	a := coretest.App()
	mod := moderator(t, "ModTickets")
	user := coretest.NewUser(t, "Complainant")
	ticket := func(kind, number, due string) string {
		return strOf(t, `insert into tickets(user_id, kind, subject, body, ticket, due_at) values($1,$2,'Subject','Body text',$3, `+due+`) returning id::text`, user.ID, kind, number)
	}
	late := ticket("grievance", "GRV-T-1", "now() - interval '1 day'")
	soon := ticket("grievance", "GRV-T-2", "now() + interval '2 days'")
	ticket("contact", "SUP-T-3", "null")
	ticket("export", "EXP-T-4", "null") // an export request is not a staff ticket

	coretest.Must(t, coretest.Do(t, "GET", "/v1/admin/tickets", user.Token, nil), 403)
	coretest.Must(t, coretest.Do(t, "POST", "/v1/admin/tickets/"+late+"/reply", user.Token, map[string]any{"text": "x"}), 403)

	numbers := func(path string) (list []string, overdue float64) {
		m := coretest.Must(t, coretest.Do(t, "GET", path, mod.Token, nil), 200).Map(t)
		for _, it := range m["items"].([]any) {
			if n := it.(map[string]any)["ticket"].(string); strings.Contains(n, "-T-") {
				list = append(list, n)
			}
		}
		return list, m["overdue"].(float64)
	}
	open, overdue := numbers("/v1/admin/tickets?limit=50")
	if fmt.Sprint(open) != "[GRV-T-1 GRV-T-2 SUP-T-3]" || overdue < 1 {
		t.Fatalf("queue = %v, overdue %v", open, overdue)
	}
	if only, _ := numbers("/v1/admin/tickets?kind=contact&limit=50"); fmt.Sprint(only) != "[SUP-T-3]" {
		t.Fatalf("contact only = %v", only)
	}
	first := coretest.Must(t, coretest.Do(t, "GET", "/v1/admin/tickets?limit=50", mod.Token, nil), 200).Map(t)["items"].([]any)
	for _, it := range first {
		if m := it.(map[string]any); m["id"] == late && m["overdue"] != true || m["id"] == soon && m["overdue"] != false {
			t.Fatalf("overdue flag wrong: %v", m)
		}
	}

	coretest.Must(t, coretest.Do(t, "POST", "/v1/admin/tickets/"+late+"/reply", mod.Token, map[string]any{"text": "  "}), 422)
	coretest.Must(t, coretest.Do(t, "POST", "/v1/admin/tickets/"+late+"/reply", mod.Token, map[string]any{"text": "We looked again and acted."}), 200)
	if r := coretest.Do(t, "POST", "/v1/admin/tickets/"+late+"/reply", mod.Token, map[string]any{"text": "Again"}); r.Status != 409 || r.ErrCode() != "ticket_closed" {
		t.Fatalf("second reply = %d %s", r.Status, r.Body)
	}
	a.Wait()
	if got := strOf(t, `select status || '/' || reply || '/' || (replied_by = $2)::text from tickets where id=$1`, late, mod.ID); got != "closed/We looked again and acted./true" {
		t.Fatalf("ticket = %s", got)
	}
	if n := intOf(t, `select count(*) from activity where user_id=$1 and kind='account' and target_type='ticket' and target_id=$2`, user.ID, late); n != 1 {
		t.Fatalf("%d notices to the person", n)
	}
	// The audit log says a reply was sent, not what it said.
	if got := strOf(t, `select data::text from audit_log where action='ticket.reply' and target_id=$1`, late); strings.Contains(got, "looked again") {
		t.Fatalf("audit log holds the reply text: %s", got)
	}
	if left, _ := numbers("/v1/admin/tickets?limit=50"); fmt.Sprint(left) != "[GRV-T-2 SUP-T-3]" {
		t.Fatalf("open after reply = %v", left)
	}
	if closed, _ := numbers("/v1/admin/tickets?status=closed&limit=50"); fmt.Sprint(closed) != "[GRV-T-1]" {
		t.Fatalf("closed = %v", closed)
	}
}

// R3 and the report deadlines: work past its deadline is counted for staff.
func TestOverdueCounts(t *testing.T) {
	mod := moderator(t, "ModLate")
	by, target := coretest.NewUser(t, "Reporter"), coretest.NewUser(t, "Reported")
	overdue := func(path string) float64 {
		return coretest.Must(t, coretest.Do(t, "GET", path, mod.Token, nil), 200).Map(t)["overdue"].(float64)
	}
	before, beforeAppeals := overdue("/v1/admin/queue"), overdue("/v1/admin/appeals")
	id := reportID(t, report(t, by, "profile", target.ID, "scam")) // priority 3: due in 48 hours
	if overdue("/v1/admin/queue") != before {
		t.Fatal("a fresh report is not overdue")
	}
	exec(t, `update reports set created_at = now() - interval '49 hours' where id=$1`, id)
	if overdue("/v1/admin/queue") != before+1 {
		t.Fatal("a report past 48 hours must count as overdue")
	}
	rid := strOf(t, `insert into restrictions(user_id, level, rule, reason) values($1,'warning','Rule','Reason') returning id::text`, target.ID)
	exec(t, `insert into appeals(restriction_id, user_id, body, created_at) values($1,$2,'Please look again', now() - interval '4 days')`, rid, target.ID)
	if overdue("/v1/admin/appeals") != beforeAppeals+1 {
		t.Fatal("an appeal past 3 days must count as overdue")
	}
}

// H3 review path: dismissing the system report on a held topic puts it live and
// tells the author; removing the content rejects it. Admins manage the watch list.
func TestHeldTopicReleaseAndWatchList(t *testing.T) {
	a := coretest.App()
	mod, boss := moderator(t, "ModHeld"), admin(t, "AdminHeld")
	author := coretest.NewUser(t, "HeldAuthor")
	held := func() (topic, report string) {
		topic = strOf(t, `insert into topics(author_id, body, language, category, expires_at, status) values($1,'Borderline words here','en','chat', now() + interval '1 day','held') returning id::text`, author.ID)
		report = strOf(t, `insert into reports(reporter_id, target_type, target_id, target_user_id, reason, details, evidence, priority)
			values(null,'topic',$1,$2,'other','Held by the automatic text check.','{"kind":"held_topic"}',2) returning id::text`, topic, author.ID)
		return
	}
	topic, rep := held()
	coretest.Must(t, act(t, mod, rep, map[string]any{"action": "dismiss"}), 200)
	a.Wait()
	if st := strOf(t, `select status from topics where id=$1`, topic); st != "active" {
		t.Fatalf("released topic status = %s", st)
	}
	if n := intOf(t, `select count(*) from activity where user_id=$1 and kind='moderation' and target_type='topic' and target_id=$2`, author.ID, topic); n != 1 {
		t.Fatalf("%d release notices", n)
	}
	topic, rep = held()
	coretest.Must(t, act(t, mod, rep, map[string]any{"action": "remove_content", "templateKey": "other"}), 200)
	if st := strOf(t, `select status from topics where id=$1`, topic); st != "rejected" {
		t.Fatalf("rejected topic status = %s", st)
	}

	// The watch list is separate from the banned list and survives a save that does not send it.
	if core.NeedsReview("a zzwatchword appears") {
		t.Fatal("not on the watch list yet")
	}
	got := coretest.Must(t, coretest.Do(t, "PUT", "/v1/admin/wordlist", boss.Token, map[string]any{"words": []string{}, "watch": []string{" ZZwatchword "}}), 200).Map(t)
	if w := got["watch"].([]any); len(w) != 1 || w[0] != "zzwatchword" {
		t.Fatalf("watch = %v", got)
	}
	if !core.NeedsReview("a zzwatchword appears") || core.CheckText("a zzwatchword appears", core.TextRule{Min: 1, Max: 100}) != nil {
		t.Fatal("a watch word holds text for review but does not reject it")
	}
	got = coretest.Must(t, coretest.Do(t, "PUT", "/v1/admin/wordlist", boss.Token, map[string]any{"words": []string{}}), 200).Map(t)
	if w := got["watch"].([]any); len(w) != 1 {
		t.Fatalf("watch list lost on a save without it: %v", got)
	}
	coretest.Must(t, coretest.Do(t, "PUT", "/v1/admin/wordlist", boss.Token, map[string]any{"words": []string{}, "watch": []string{}}), 200)
}

func TestPhotoReviewQueue(t *testing.T) {
	mod := moderator(t, "ModPhotos")
	owner := coretest.NewUser(t, "PhotoOwner")
	upload := func(purpose, url string) string {
		return strOf(t, `insert into uploads(user_id, purpose, key, url, status) values($1,$2,$3,$3,'in_review') returning id::text`, owner.ID, purpose, url)
	}
	good, bad := upload("photo", "/media/review-good.jpg"), upload("avatar", "/media/review-bad.jpg")
	exec(t, `insert into photos(user_id, url, status) values($1,'/media/review-good.jpg','in_review')`, owner.ID)
	exec(t, `update users set avatar_url='/media/review-bad.jpg', avatar_status='in_review' where id=$1`, owner.ID)

	coretest.Must(t, coretest.Do(t, "GET", "/v1/admin/photos", owner.Token, nil), 403)
	m := coretest.Must(t, coretest.Do(t, "GET", "/v1/admin/photos?limit=50", mod.Token, nil), 200).Map(t)
	if m["waiting"].(float64) < 2 {
		t.Fatalf("waiting = %v", m["waiting"])
	}

	coretest.Must(t, coretest.Do(t, "POST", "/v1/admin/photos/"+bad, mod.Token, map[string]any{"decision": "reject"}), 422)
	coretest.Must(t, coretest.Do(t, "POST", "/v1/admin/photos/"+bad, mod.Token, map[string]any{"decision": "reject", "reason": "nudity"}), 200)
	coretest.Must(t, coretest.Do(t, "POST", "/v1/admin/photos/"+bad, mod.Token, map[string]any{"decision": "approve"}), 409)
	coretest.Must(t, coretest.Do(t, "POST", "/v1/admin/photos/"+good, mod.Token, map[string]any{"decision": "approve"}), 200)

	if s := strOf(t, `select avatar_status from users where id=$1`, owner.ID); s != "rejected" {
		t.Fatalf("avatar status = %s", s)
	}
	if s := strOf(t, `select status from photos where user_id=$1 and url='/media/review-good.jpg'`, owner.ID); s != "ok" {
		t.Fatalf("photo status = %s", s)
	}
	if n := intOf(t, `select count(*) from audit_log where actor_id=$1 and action like 'photo.%'`, mod.ID); n != 2 {
		t.Fatalf("audit rows = %d", n)
	}
	coretest.App().Wait()
	if n := intOf(t, `select count(*) from activity where user_id=$1 and kind='moderation'`, owner.ID); n != 2 {
		t.Fatalf("owner notices = %d", n)
	}
}

func TestLegalNoticeDeadlineAndClose(t *testing.T) {
	mod := moderator(t, "ModLegal")
	author := coretest.NewUser(t, "LegalAuthor")
	topic := newTopic(t, author, "A topic a court order names")
	body := map[string]any{"reference": "ORD/2026/17", "authority": "District Court", "summary": "Remove the named post.",
		"targetType": "topic", "targetId": topic}

	coretest.Must(t, coretest.Do(t, "POST", "/v1/admin/legal", author.Token, body), 403)
	coretest.Must(t, coretest.Do(t, "POST", "/v1/admin/legal", mod.Token, map[string]any{"reference": "x", "authority": "y"}), 422)
	n := coretest.Must(t, coretest.Do(t, "POST", "/v1/admin/legal", mod.Token, body), 200).Map(t)
	id := n["id"].(string)
	hours := coretest.App().Limits().LegalNoticeHours
	if got := intOf(t, `select round(extract(epoch from due_at - received_at) / 3600)::int from legal_notices where id=$1`, id); got != hours {
		t.Fatalf("deadline = %d hours, want %d", got, hours)
	}

	// Past its deadline it counts as overdue, in the list and in the hourly alert.
	exec(t, `update legal_notices set received_at = now() - interval '5 hours', due_at = now() - interval '2 hours' where id=$1`, id)
	list := coretest.Must(t, coretest.Do(t, "GET", "/v1/admin/legal", mod.Token, nil), 200).Map(t)
	if list["overdue"].(float64) < 1 {
		t.Fatalf("overdue = %v", list["overdue"])
	}

	coretest.Must(t, coretest.Do(t, "POST", "/v1/admin/legal/"+id+"/close", mod.Token, map[string]any{"actionTaken": ""}), 422)
	done := coretest.Must(t, coretest.Do(t, "POST", "/v1/admin/legal/"+id+"/close", mod.Token,
		map[string]any{"actionTaken": "Post removed and the court informed.", "removeContent": true}), 200).Map(t)
	if done["status"] != "done" {
		t.Fatalf("status = %v", done["status"])
	}
	if s := strOf(t, `select status from topics where id=$1`, topic); s != "rejected" {
		t.Fatalf("topic status = %s", s)
	}
	coretest.Must(t, coretest.Do(t, "POST", "/v1/admin/legal/"+id+"/close", mod.Token, map[string]any{"actionTaken": "Again."}), 409)
	// The audit log names the reference, never the notice text.
	if n := intOf(t, `select count(*) from audit_log where target_id=$1 and data::text like '%Remove the named%'`, id); n != 0 {
		t.Fatal("notice text reached the audit log")
	}
}

func TestClubOversight(t *testing.T) {
	mod, adm := moderator(t, "ModClubs"), admin(t, "AdminClubs")
	leader, reporter := coretest.NewUser(t, "ClubLeaderX"), coretest.NewUser(t, "ClubReporterX")
	club := strOf(t, `insert into clubs(name, leader_id, member_count) values('Oversight Club', $1, 1) returning id::text`, leader.ID)
	exec(t, `insert into club_members(club_id, user_id, role) values($1,$2,'leader')`, club, leader.ID)
	room := strOf(t, `insert into rooms(club_id, title, started_by) values($1,'Live',$2) returning id::text`, club, leader.ID)
	exec(t, `insert into room_people(room_id, user_id, role) values($1,$2,'speaker')`, room, leader.ID)
	exec(t, `insert into reports(reporter_id, target_type, target_id, club_id, reason) values($1,'club',$2::text,$3::uuid,'hate')`, reporter.ID, club, club)

	m := coretest.Must(t, coretest.Do(t, "GET", "/v1/admin/clubs?q=Oversight", mod.Token, nil), 200).Map(t)
	items := m["items"].([]any)
	if len(items) != 1 || items[0].(map[string]any)["openReports"].(float64) != 1 || items[0].(map[string]any)["liveRoom"] != true {
		t.Fatalf("clubs = %v", items)
	}
	coretest.Must(t, coretest.Do(t, "GET", "/v1/admin/clubs", leader.Token, nil), 403)

	// Removing a club is for admins.
	reason := map[string]any{"reason": "Repeated hate speech."}
	coretest.Must(t, coretest.Do(t, "POST", "/v1/admin/clubs/"+club+"/remove", mod.Token, reason), 403)
	coretest.Must(t, coretest.Do(t, "POST", "/v1/admin/clubs/"+club+"/remove", adm.Token, map[string]any{}), 422)
	coretest.Must(t, coretest.Do(t, "POST", "/v1/admin/clubs/"+club+"/remove", adm.Token, reason), 200)
	coretest.Must(t, coretest.Do(t, "POST", "/v1/admin/clubs/"+club+"/remove", adm.Token, reason), 404)

	if s := strOf(t, `select status from clubs where id=$1`, club); s != "deleting" {
		t.Fatalf("club status = %s", s)
	}
	if s := strOf(t, `select status from rooms where id=$1`, room); s != "ended" {
		t.Fatalf("room status = %s", s)
	}
	if n := intOf(t, `select count(*) from reports where club_id=$1 and status='open'`, club); n != 0 {
		t.Fatalf("open reports = %d", n)
	}
	coretest.App().Wait()
	if n := intOf(t, `select count(*) from activity where user_id=$1 and kind='moderation'`, leader.ID); n != 1 {
		t.Fatalf("leader notices = %d", n)
	}
}

// Behaviour signals put a person in the queue once, with counts only (PRD §10).
func TestBehaviourSignalsFileOneReport(t *testing.T) {
	a := coretest.App()
	lim := a.Limits()
	s := &service{app: a}
	run := func() {
		t.Helper()
		if err := s.detectBehaviour(context.Background()); err != nil {
			t.Fatal(err)
		}
	}
	open := func(u coretest.User) int {
		return intOf(t, `select count(*) from reports where reporter_id is null and target_user_id=$1 and evidence->>'kind'='behaviour'`, u.ID)
	}
	peer := coretest.NewUser(t, "SignalPeer")

	// Many very short calls.
	hopper, steady := coretest.NewUser(t, "CallHopper"), coretest.NewUser(t, "SteadyCaller")
	for range lim.SignalCallsMin {
		exec(t, `insert into calls(user_a, user_b, room, status, connected_at, ended_at, end_reason)
			values($1,$2,'sig','ended', now() - interval '1 hour', now() - interval '1 hour' + interval '5 seconds','hangup')`, hopper.ID, coretest.NewUser(t, "HopPeer").ID)
		exec(t, `insert into calls(user_a, user_b, room, status, connected_at, ended_at, end_reason)
			values($1,$2,'sig','ended', now() - interval '1 hour', now() - interval '50 minutes','hangup')`, steady.ID, peer.ID)
	}
	// The same message pasted into many chats.
	paster := coretest.NewUser(t, "CopyPaster")
	for range lim.SignalPastedChats {
		conv := strOf(t, `insert into conversations(user_a, user_b, requested_by, status) values(least($1::uuid,$2::uuid), greatest($1::uuid,$2::uuid), $1::uuid, 'active') returning id::text`,
			paster.ID, coretest.NewUser(t, "PasteTarget").ID)
		exec(t, `insert into messages(conversation_id, sender_id, body) values($1,$2,'Join my channel for daily tips and offers')`, conv, paster.ID)
	}

	run()
	run() // a second run does not file again
	if open(hopper) != 1 || open(paster) != 1 {
		t.Fatalf("reports: hopper %d, paster %d", open(hopper), open(paster))
	}
	if open(steady) != 0 || open(peer) != 0 {
		t.Fatalf("ordinary callers were flagged: %d %d", open(steady), open(peer))
	}
	// Counts only: the pasted text is not in the report.
	if n := intOf(t, `select count(*) from reports where target_user_id=$1 and (details like '%channel%' or evidence::text like '%channel%')`, paster.ID); n != 0 {
		t.Fatal("message text reached the report")
	}
	// Nobody is restricted by the job.
	if n := intOf(t, `select count(*) from restrictions where user_id = any($1::uuid[])`, []string{hopper.ID, paster.ID}); n != 0 {
		t.Fatalf("restrictions = %d", n)
	}
}

// An admin can store a different limit; it is in force at once and is audited.
func TestAdminStoresLimits(t *testing.T) {
	mod, adm := moderator(t, "ModLimits"), admin(t, "AdminLimits")
	coretest.Must(t, coretest.Do(t, "GET", "/v1/admin/limits", mod.Token, nil), 403)
	find := func(m map[string]any, key string) map[string]any {
		for _, it := range m["items"].([]any) {
			if it.(map[string]any)["key"] == key {
				return it.(map[string]any)
			}
		}
		t.Fatalf("limit %s not listed", key)
		return nil
	}
	before := find(coretest.Must(t, coretest.Do(t, "GET", "/v1/admin/limits", adm.Token, nil), 200).Map(t), "favesMax")
	if before["stored"] != nil {
		t.Fatalf("before = %v", before)
	}
	put := func(body map[string]any, status int) map[string]any {
		return coretest.Must(t, coretest.Do(t, "PUT", "/v1/admin/limits", adm.Token, map[string]any{"limits": body}), status).Map(t)
	}
	put(map[string]any{"noSuchLimit": 3}, 422)
	put(map[string]any{"favesMax": -1}, 422)
	put(map[string]any{"favesMax": 2.5}, 422)
	after := find(put(map[string]any{"favesMax": before["value"].(float64) + 1}, 200), "favesMax")
	want := before["value"].(float64) + 1
	if after["value"] != want || after["stored"] != want || after["default"] != before["value"] {
		t.Fatalf("after = %v", after)
	}
	if got := coretest.App().Limits().FavesMax; float64(got) != want {
		t.Fatalf("limit in force = %d, want %v without a restart", got, want)
	}
	if n := intOf(t, `select count(*) from audit_log where actor_id=$1 and action='limits.set'`, adm.ID); n != 1 {
		t.Fatalf("audit rows = %d", n)
	}
	// Clearing it puts the default back.
	if cleared := find(put(map[string]any{"favesMax": nil}, 200), "favesMax"); cleared["stored"] != nil || cleared["value"] != before["value"] {
		t.Fatalf("cleared = %v", cleared)
	}
}

// An admin can replace a price list; the app sees it at once (issue 074).
func TestAdminStoresPrices(t *testing.T) {
	mod, adm := moderator(t, "ModPrices"), admin(t, "AdminPrices")
	coretest.Must(t, coretest.Do(t, "GET", "/v1/admin/prices", mod.Token, nil), 403)
	put := func(body map[string]any, status int) map[string]any {
		return coretest.Must(t, coretest.Do(t, "PUT", "/v1/admin/prices", adm.Token, map[string]any{"prices": body}), status).Map(t)
	}
	row := func(id string, coins, inr int) map[string]any {
		return map[string]any{"productId": id, "coins": coins, "inr": inr}
	}
	for name, bad := range map[string]map[string]any{
		"unknown list":   {"gifts": []any{}},
		"empty list":     {"coinPacks": []any{}},
		"zero price":     {"coinPacks": []any{row("coins_100", 100, 0)}},
		"repeated id":    {"coinPacks": []any{row("coins_100", 100, 89), row("coins_100", 200, 99)}},
		"bad product id": {"coinPacks": []any{row("Coins 100", 100, 89)}},
		"unknown field":  {"coinPacks": []any{map[string]any{"productId": "coins_100", "coins": 100, "inr": 89, "bonus": 5}}},
		"wrong shape":    {"spendLimits": []any{"100"}},
	} {
		if r := coretest.Do(t, "PUT", "/v1/admin/prices", adm.Token, map[string]any{"prices": bad}); r.Status != 422 {
			t.Fatalf("%s: status %d, want 422", name, r.Status)
		}
	}
	// What the app is sent (bootstrap config) comes from the same live list.
	packs := func() []config.CoinPack { return coretest.App().Prices().Coins }
	before := len(packs())
	put(map[string]any{"coinPacks": []any{row("coins_100", 100, 99)}}, 200)
	if got := packs(); len(got) != 1 || got[0].INR != 99 {
		t.Fatalf("coin packs after the change = %v", got)
	}
	if n := intOf(t, `select count(*) from audit_log where actor_id=$1 and action='prices.set'`, adm.ID); n != 1 {
		t.Fatalf("audit rows = %d", n)
	}
	// null puts the compiled list back.
	out := put(map[string]any{"coinPacks": nil}, 200)
	for _, it := range out["items"].([]any) {
		if v := it.(map[string]any); v["key"] == "coinPacks" && v["stored"] != false {
			t.Fatalf("cleared = %v", v)
		}
	}
	if len(packs()) != before {
		t.Fatalf("coin packs = %d, want %d", len(packs()), before)
	}
}

// The app reports crashes without a sign-in; the same crash is counted, not
// stored twice, ids in the message are blanked, and only staff can read them (issue 034).
func TestCrashReports(t *testing.T) {
	mod, user := moderator(t, "ModCrash"), coretest.NewUser(t, "Crasher")
	post := func(body map[string]any, status int) {
		t.Helper()
		coretest.Must(t, coretest.Do(t, "POST", "/v1/crashes", "", body), status)
	}
	stack := "TypeError: Cannot read property 'id' of undefined\n    at TopicCard (index.bundle:1234:56)\n    at renderWithHooks (index.bundle:99:1)"
	crash := func(msg string) map[string]any {
		return map[string]any{"message": msg, "stack": stack, "fatal": true, "platform": "android", "appVersion": "1.0.0"}
	}
	post(crash("Cannot read property 'id' of undefined (user 3f2b8a1e-7c4d-4e9a-b1a2-0123456789ab, row 17)"), 204)
	post(crash("Cannot read property 'id' of undefined (user 9a8b7c6d-1111-4222-8333-abcdefabcdef, row 204)"), 204)
	post(map[string]any{"message": "Network request failed", "platform": "ios", "appVersion": "1.0.1"}, 204)
	post(map[string]any{"message": "  "}, 422)
	post(map[string]any{"message": "x", "platform": "<script>"}, 422)

	coretest.Must(t, coretest.Do(t, "GET", "/v1/admin/crashes", user.Token, nil), 403)
	items := coretest.Must(t, coretest.Do(t, "GET", "/v1/admin/crashes", mod.Token, nil), 200).Map(t)["items"].([]any)
	var grouped map[string]any
	for _, it := range items {
		if m := it.(map[string]any); strings.HasPrefix(m["message"].(string), "Cannot read property") {
			if grouped != nil {
				t.Fatal("the same crash was stored twice")
			}
			grouped = m
		}
	}
	if grouped == nil || grouped["count"] != float64(2) || grouped["fatal"] != true || grouped["platform"] != "android" {
		t.Fatalf("grouped crash = %v", grouped)
	}
	if msg := grouped["message"].(string); strings.Contains(msg, "3f2b8a1e") || strings.Contains(msg, "17") {
		t.Fatalf("ids were kept in the message: %s", msg)
	}
	if n := intOf(t, `select count(*) from information_schema.columns where table_name='crash_groups' and column_name in ('user_id','ip')`); n != 0 {
		t.Fatal("crash reports must not identify the person")
	}
}
