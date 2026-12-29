package talk

import (
	"context"
	"fmt"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/coretest"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

var svc *service

func TestMain(m *testing.M) {
	os.Exit(coretest.Main(m, func(ctx context.Context, a *core.App) { svc = register(ctx, a) }))
}

// ---------- helpers ----------

var seq atomic.Int64

// category returns a category no other test uses, so feed assertions are isolated.
func category() string { return fmt.Sprintf("cat_%d", seq.Add(1)) }

func exec(t testing.TB, sql string, args ...any) {
	t.Helper()
	if _, err := coretest.App().DB.Exec(context.Background(), sql, args...); err != nil {
		t.Fatalf("exec %s: %v", sql, err)
	}
}

func scalar[T any](t testing.TB, sql string, args ...any) T {
	t.Helper()
	var v T
	if err := coretest.App().DB.QueryRow(context.Background(), sql, args...).Scan(&v); err != nil {
		t.Fatalf("query %s: %v", sql, err)
	}
	return v
}

func wantErr(t testing.TB, r coretest.Resp, status int, code string) {
	t.Helper()
	if r.Status != status || r.ErrCode() != code {
		t.Fatalf("want %d %s, got %d %s", status, code, r.Status, r.Body)
	}
}

func postTopic(t testing.TB, u coretest.User, text, cat string) Topic {
	t.Helper()
	var tp Topic
	coretest.Must(t, coretest.Do(t, "POST", "/v1/topics", u.Token,
		map[string]any{"text": text, "language": "hi", "category": cat, "audience": "everyone", "callsAllowed": true}), 200).JSON(t, &tp)
	return tp
}

func feed(t testing.TB, u coretest.User, query string) httpx.List[Topic] {
	t.Helper()
	var l httpx.List[Topic]
	coretest.Must(t, coretest.Do(t, "GET", "/v1/feed?"+query, u.Token, nil), 200).JSON(t, &l)
	return l
}

func ask(t testing.TB, from, to coretest.User, extra ...string) coretest.Resp {
	t.Helper()
	body := map[string]any{"toUserId": to.ID, "source": "profile"}
	for i := 0; i+1 < len(extra); i += 2 {
		body[extra[i]] = extra[i+1]
	}
	return coretest.Do(t, "POST", "/v1/talk-requests", from.Token, body)
}

func mustAsk(t testing.TB, from, to coretest.User, extra ...string) TalkRequest {
	t.Helper()
	var req TalkRequest
	coretest.Must(t, ask(t, from, to, extra...), 200).JSON(t, &req)
	return req
}

// startCall runs the real flow: request, accept and (optionally) connect.
func startCall(t testing.TB, from, to coretest.User, connect bool) CallJoin {
	t.Helper()
	req := mustAsk(t, from, to)
	var join CallJoin
	coretest.Must(t, coretest.Do(t, "POST", "/v1/talk-requests/"+req.ID+"/accept", to.Token, nil), 200).JSON(t, &join)
	if connect {
		coretest.Must(t, coretest.Do(t, "POST", "/v1/calls/"+join.Call.ID+"/connected", from.Token, nil), 200)
	}
	return join
}

func endCall(t testing.TB, u coretest.User, callID string) Call {
	t.Helper()
	var c Call
	coretest.Must(t, coretest.Do(t, "POST", "/v1/calls/"+callID+"/end", u.Token, nil), 200).JSON(t, &c)
	return c
}

// ---------- topics ----------

func TestTopicValidationAndContactDetails(t *testing.T) {
	u := coretest.NewUser(t, "Meera")
	cat := category()
	cases := []struct {
		name, text, lang string
		status           int
		code             string
	}{
		{"too short", "hey", "hi", 422, "validation"},
		{"too long", strings.Repeat("a", 281), "hi", 422, "validation"},
		{"phone number", "call me on 98765 43210 anytime", "hi", 422, "content_rejected"},
		{"link", "see www.example.com for my story", "hi", 422, "content_rejected"},
		{"email", "write to me at a@b.com please", "hi", 422, "content_rejected"},
		{"social handle", "my insta id cool_guy99 follow", "hi", 422, "content_rejected"},
		{"unknown language", "Anyone up for chai and old songs?", "xx", 422, "validation"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			r := coretest.Do(t, "POST", "/v1/topics", u.Token, map[string]any{"text": c.text, "language": c.lang, "category": cat, "audience": "everyone"})
			wantErr(t, r, c.status, c.code)
		})
	}
	tp := postTopic(t, u, "Anyone up for chai and old Hindi songs at 11?", cat)
	if !tp.Mine || tp.Status != "active" || !tp.CallsAllowed || tp.Author.ID != u.ID || tp.Promoted {
		t.Fatalf("topic = %+v", tp)
	}
	if got := tp.ExpiresAt.Sub(tp.CreatedAt).Round(time.Hour); got != 24*time.Hour {
		t.Fatalf("topic should live 24 h, got %v", got)
	}
	// Only the author can change or delete it.
	other := coretest.NewUser(t, "Kabir")
	wantErr(t, coretest.Do(t, "PATCH", "/v1/topics/"+tp.ID, other.Token, map[string]any{"callsAllowed": false}), 403, "forbidden")
	wantErr(t, coretest.Do(t, "DELETE", "/v1/topics/"+tp.ID, other.Token, nil), 403, "forbidden")
	coretest.Must(t, coretest.Do(t, "DELETE", "/v1/topics/"+tp.ID, u.Token, nil), 204)
	wantErr(t, coretest.Do(t, "GET", "/v1/topics/"+tp.ID, other.Token, nil), 404, "not_found")
}

func TestDailyTopicLimitAndOneTopicWithCalls(t *testing.T) {
	cat := category()
	free := coretest.NewUser(t, "Arjun")
	var first, last Topic
	for i := 0; i < 5; i++ {
		last = postTopic(t, free, fmt.Sprintf("Free topic number %d about cricket", i), cat)
		if i == 0 {
			first = last
		}
	}
	r := coretest.Do(t, "POST", "/v1/topics", free.Token, map[string]any{"text": "One topic too many today", "language": "hi", "category": cat})
	wantErr(t, r, 429, "limit_reached")
	if d, _ := r.Map(t)["error"].(map[string]any)["details"].(map[string]any); d["plusRemoves"] != true || d["limit"] != float64(5) {
		t.Fatalf("limit details = %v", d)
	}
	// The composer reads today's count from the server; Plus has no limit.
	if q := coretest.Must(t, coretest.Do(t, "GET", "/v1/topics/quota", free.Token, nil), 200).Map(t); q["used"] != float64(5) || q["limit"] != float64(5) || q["remaining"] != float64(0) || q["resetsAt"] == nil {
		t.Fatalf("quota = %v", q)
	}
	plus := coretest.NewUser(t, "Zoya", "plan_tier='plus'")
	if q := coretest.Must(t, coretest.Do(t, "GET", "/v1/topics/quota", plus.Token, nil), 200).Map(t); q["limit"] != nil || q["remaining"] != nil {
		t.Fatalf("plus quota = %v", q)
	}
	for i := 0; i < 7; i++ {
		postTopic(t, plus, fmt.Sprintf("Plus topic number %d about films", i), cat)
	}

	// Only the newest topic keeps taking calls.
	var got Topic
	coretest.Must(t, coretest.Do(t, "GET", "/v1/topics/"+first.ID, free.Token, nil), 200).JSON(t, &got)
	if got.CallsAllowed {
		t.Fatal("an older topic must stop taking calls when a new one is posted")
	}
	coretest.Must(t, coretest.Do(t, "GET", "/v1/topics/"+last.ID, free.Token, nil), 200).JSON(t, &got)
	if !got.CallsAllowed {
		t.Fatal("the newest topic takes calls")
	}
}

func TestNewTopicClosesRequestsOnTheOldOne(t *testing.T) {
	cat := category()
	author := coretest.NewUser(t, "Priya")
	asker := coretest.NewUser(t, "Rohan")
	old := postTopic(t, author, "Tell me about your favourite train journey", cat)
	req := mustAsk(t, asker, author, "topicId", old.ID, "source", "topic")
	if req.Topic == nil || req.Topic.ID != old.ID || req.Status != "waiting" {
		t.Fatalf("request = %+v", req)
	}
	postTopic(t, author, "Actually, let's talk about monsoon food", cat)
	if st := scalar[string](t, `select status from talk_requests where id=$1`, req.ID); st != "expired" {
		t.Fatalf("request on the old topic should be closed, is %s", st)
	}
	// And the old topic no longer accepts requests.
	other := coretest.NewUser(t, "Dev")
	wantErr(t, ask(t, other, author, "topicId", old.ID), 409, "requests_off")
}

func TestFeedVisibilityRules(t *testing.T) {
	cat := category()
	viewer := coretest.NewUser(t, "Viewer")
	good := coretest.NewUser(t, "Good")
	blockedAuthor := coretest.NewUser(t, "Blocked")
	blocksMe := coretest.NewUser(t, "BlocksMe")
	favesOnly := coretest.NewUser(t, "FavesOnly")
	banned := coretest.NewUser(t, "Banned")

	keep := postTopic(t, good, "Which street food would you defend forever?", cat)
	postTopic(t, blockedAuthor, "Topic from someone the viewer blocked", cat)
	postTopic(t, blocksMe, "Topic from someone who blocked the viewer", cat)
	postTopic(t, banned, "Topic from a suspended account here", cat)
	hidden := postTopic(t, good, "A second topic the viewer will hide", cat)
	expired := postTopic(t, good, "A third topic that is older than a day", cat)
	var fo Topic
	coretest.Must(t, coretest.Do(t, "POST", "/v1/topics", favesOnly.Token,
		map[string]any{"text": "Only my Faves should see this one", "language": "hi", "category": cat, "audience": "faves"}), 200).JSON(t, &fo)

	exec(t, `insert into blocks(user_id, blocked_id) values($1,$2),($3,$1)`, viewer.ID, blockedAuthor.ID, blocksMe.ID)
	exec(t, `insert into restrictions(user_id, level, rule) values($1,'suspension','spam')`, banned.ID)
	exec(t, `update topics set expires_at = now() - interval '1 minute' where id=$1`, expired.ID)
	coretest.Must(t, coretest.Do(t, "POST", "/v1/topics/"+hidden.ID+"/hide", viewer.Token, nil), 204)

	for _, tab := range []string{"foryou", "new"} {
		l := feed(t, viewer, "tab="+tab+"&category="+cat)
		if len(l.Items) != 1 || l.Items[0].ID != keep.ID {
			t.Fatalf("%s: want only %s, got %d items %+v", tab, keep.ID, len(l.Items), l.Items)
		}
	}
	// A blocked author's topic cannot be opened directly either.
	bt := scalar[string](t, `select id::text from topics where author_id=$1`, blockedAuthor.ID)
	wantErr(t, coretest.Do(t, "GET", "/v1/topics/"+bt, viewer.Token, nil), 404, "not_found")

	// Faves-only topics appear once the author adds the viewer to Faves; the Faves tab lists the viewer's own Faves.
	exec(t, `insert into faves(user_id, fave_id) values($1,$2),($2,$1)`, favesOnly.ID, viewer.ID)
	if l := feed(t, viewer, "tab=new&category="+cat); len(l.Items) != 2 {
		t.Fatalf("faves-only topic should now be visible: %d items", len(l.Items))
	}
	if l := feed(t, viewer, "tab=faves&category="+cat); len(l.Items) != 1 || l.Items[0].ID != fo.ID {
		t.Fatalf("faves tab = %+v", l.Items)
	}

	// The author's "topic states" privacy rule hides topics by the viewer's state.
	exec(t, `update user_settings set privacy = '{"topicStates":{"mode":"exclude","states":["Goa"]}}' where user_id=$1`, good.ID)
	exec(t, `update users set state='Goa' where id=$1`, viewer.ID)
	if l := feed(t, viewer, "tab=new&category="+cat); len(l.Items) != 1 || l.Items[0].ID != fo.ID {
		t.Fatalf("excluded state should hide the topic: %+v", l.Items)
	}
	exec(t, `update user_settings set privacy = '{}' where user_id=$1`, good.ID)

	// countOnly, and Plus-only filters.
	if n := coretest.Must(t, coretest.Do(t, "GET", "/v1/feed?countOnly=1&category="+cat, viewer.Token, nil), 200).Map(t)["count"]; n != float64(2) {
		t.Fatalf("count = %v", n)
	}
	wantErr(t, coretest.Do(t, "GET", "/v1/feed?state=Goa&category="+cat, viewer.Token, nil), 402, "plus_required")
	wantErr(t, coretest.Do(t, "GET", "/v1/feed?ageMin=20&category="+cat, viewer.Token, nil), 402, "plus_required")
	plus := coretest.NewUser(t, "PlusViewer", "plan_tier='plus'")
	if l := feed(t, plus, "ageMin=20&ageMax=40&category="+cat); len(l.Items) == 0 {
		t.Fatal("plus member can filter by age")
	}
	since := time.Now().Add(-time.Hour).UTC().Format(time.RFC3339)
	if n := coretest.Must(t, coretest.Do(t, "GET", "/v1/feed/new-count?since="+since, viewer.Token, nil), 200).Map(t)["count"].(float64); n < 2 {
		t.Fatalf("new-count = %v", n)
	}
	// The count follows the tab and filters, so the pill never announces topics the list will not show.
	for query, want := range map[string]float64{"tab=new&category=" + cat: 2, "tab=faves&category=" + cat: 1, "category=none-such": 0} {
		if n := coretest.Must(t, coretest.Do(t, "GET", "/v1/feed/new-count?since="+since+"&"+query, viewer.Token, nil), 200).Map(t)["count"]; n != want {
			t.Fatalf("new-count for %s = %v, want %v", query, n, want)
		}
	}
	wantErr(t, coretest.Do(t, "GET", "/v1/feed/new-count?since="+since+"&state=Goa", viewer.Token, nil), 402, "plus_required")
}

func TestFeedPromotedAtMostOneInEight(t *testing.T) {
	cat := category()
	viewer := coretest.NewUser(t, "Viewer")
	author := coretest.NewUser(t, "Author")
	for i := 0; i < 30; i++ {
		exec(t, `insert into topics(author_id, body, language, category, expires_at, created_at)
			values($1,$2,'hi',$3, now() + interval '1 day', now() - make_interval(secs => $4))`, author.ID, fmt.Sprintf("Organic topic %d", i), cat, i)
	}
	for i := 0; i < 6; i++ {
		exec(t, `insert into topics(author_id, body, language, category, expires_at, promoted_until, promo_design)
			values($1,$2,'hi',$3, now() + interval '1 day', now() + interval '1 hour', 'classic')`, author.ID, fmt.Sprintf("Promoted topic %d", i), cat)
	}
	every := coretest.App().Limits().PromotedEvery
	for _, tab := range []string{"foryou", "new"} {
		var all []Topic
		cursor := ""
		for page := 0; page < 5; page++ {
			l := feed(t, viewer, "tab="+tab+"&category="+cat+"&cursor="+cursor)
			if len(l.Items) > 20 {
				t.Fatalf("page of %d", len(l.Items))
			}
			all = append(all, l.Items...)
			if l.NextCursor == nil {
				break
			}
			cursor = *l.NextCursor
		}
		seen := map[string]bool{}
		promoted, organic := 0, 0
		for i, tp := range all {
			if seen[tp.ID] {
				t.Fatalf("%s: duplicate topic at %d", tab, i)
			}
			seen[tp.ID] = true
			if tp.Promoted {
				promoted++
			} else {
				organic++
			}
			inWindow := 0
			for j := i; j < min(i+every, len(all)); j++ {
				if all[j].Promoted {
					inWindow++
				}
			}
			if inWindow > 1 {
				t.Fatalf("%s: %d promoted topics within %d positions from %d", tab, inWindow, every, i)
			}
		}
		if organic != 30 || promoted < 3 {
			t.Fatalf("%s: organic=%d promoted=%d", tab, organic, promoted)
		}
	}
}

func TestPromoteChargesOnce(t *testing.T) {
	u := coretest.NewUser(t, "Promo", "coins=200")
	tp := postTopic(t, u, "Promote me please, I love long chats", category())
	wantErr(t, coretest.Do(t, "POST", "/v1/topics/"+tp.ID+"/promote", u.Token, map[string]any{"hours": 2, "design": "sun"}, "Idempotency-Key", "k0"), 422, "validation")
	// A spend without an Idempotency-Key is refused (issue 089).
	wantErr(t, coretest.Do(t, "POST", "/v1/topics/"+tp.ID+"/promote", u.Token, map[string]any{"hours": 1, "design": "sun"}), 422, "validation")
	for i := 0; i < 2; i++ { // a retry with the same key must not charge twice
		m := coretest.Must(t, coretest.Do(t, "POST", "/v1/topics/"+tp.ID+"/promote", u.Token,
			map[string]any{"hours": 1, "design": "sun"}, "Idempotency-Key", "k1"), 200).Map(t)
		if m["balance"] != float64(150) || m["topic"].(map[string]any)["promoted"] != true {
			t.Fatalf("promote %d = %v", i, m)
		}
	}
	wantErr(t, coretest.Do(t, "POST", "/v1/topics/"+tp.ID+"/promote", u.Token, map[string]any{"hours": 12, "design": "sun"}, "Idempotency-Key", "k2"), 402, "insufficient_coins")
	other := coretest.NewUser(t, "NotAuthor", "coins=200")
	wantErr(t, coretest.Do(t, "POST", "/v1/topics/"+tp.ID+"/promote", other.Token, map[string]any{"hours": 1}, "Idempotency-Key", "k3"), 403, "forbidden")
}

// "If ShyPy fails to deliver the promotion, coins return automatically" (H5, issue 090).
func TestUnshownPromotionIsRefundedOnce(t *testing.T) {
	a := coretest.App()
	s := &service{app: a}
	promote := func(u coretest.User, topicID, key string) {
		t.Helper()
		coretest.Must(t, coretest.Do(t, "POST", "/v1/topics/"+topicID+"/promote", u.Token, map[string]any{"hours": 1, "design": "sun"}, "Idempotency-Key", key), 200)
	}
	end := func(topicID string) {
		t.Helper()
		exec(t, `update topics set promoted_until = now() - interval '1 minute' where id = $1`, topicID)
		if err := s.settlePromotions(context.Background()); err != nil {
			t.Fatal(err)
		}
		a.Wait()
	}
	coins := func(u coretest.User) int { return scalar[int](t, `select coins from users where id = $1`, u.ID) }
	refunds := func(u coretest.User) int {
		return scalar[int](t, `select count(*)::int from coin_ledger where user_id = $1 and reason = 'promo_refund'`, u.ID)
	}

	// Never shown: both spends on the promotion come back, once.
	unseen := coretest.NewUser(t, "Unseen", "coins=200")
	tp := postTopic(t, unseen, "Nobody will get to see this promoted topic", category())
	promote(unseen, tp.ID, "p1")
	promote(unseen, tp.ID, "p2") // extends the same promotion
	if coins(unseen) != 100 {
		t.Fatalf("after two promotions: %d", coins(unseen))
	}
	end(tp.ID)
	end(tp.ID) // a second pass must not refund again
	if coins(unseen) != 200 || refunds(unseen) != 2 {
		t.Fatalf("unshown promotion: coins=%d refunds=%d", coins(unseen), refunds(unseen))
	}
	if n := scalar[int](t, `select count(*)::int from activity where user_id = $1 and kind = 'account' and target_type = 'coins'`, unseen.ID); n != 1 {
		t.Fatalf("refund notices = %d", n)
	}

	// Shown in a promoted feed slot: delivered, so no refund.
	seen := coretest.NewUser(t, "SeenPromo", "coins=200")
	tp2 := postTopic(t, seen, "This promoted topic is shown in the feed", category())
	promote(seen, tp2.ID, "p1")
	coretest.Must(t, coretest.Do(t, "GET", "/v1/feed?tab=new", coretest.NewUser(t, "Viewer").Token, nil), 200)
	a.Wait()
	if n := scalar[int](t, `select promo_shown from topics where id = $1`, tp2.ID); n < 1 {
		t.Fatalf("promo_shown = %d", n)
	}
	end(tp2.ID)
	if coins(seen) != 150 || refunds(seen) != 0 {
		t.Fatalf("shown promotion: coins=%d refunds=%d", coins(seen), refunds(seen))
	}

	// Removed by moderators: coins are not returned.
	removed := coretest.NewUser(t, "RemovedPromo", "coins=200")
	tp3 := postTopic(t, removed, "This promoted topic gets taken down", category())
	promote(removed, tp3.ID, "p1")
	exec(t, `update topics set status = 'rejected', promo_shown = 0 where id = $1`, tp3.ID)
	end(tp3.ID)
	if coins(removed) != 150 || refunds(removed) != 0 {
		t.Fatalf("removed topic: coins=%d refunds=%d", coins(removed), refunds(removed))
	}
}

func TestCommentsRepliesAndRemovedParent(t *testing.T) {
	author := coretest.NewUser(t, "Author")
	b := coretest.NewUser(t, "Bela")
	c := coretest.NewUser(t, "Chirag")
	d := coretest.NewUser(t, "Divya")
	tp := postTopic(t, author, "What is the best advice you ever got?", category())
	path := "/v1/topics/" + tp.ID + "/comments"

	wantErr(t, coretest.Do(t, "POST", path, b.Token, map[string]any{"text": ""}), 422, "validation")
	wantErr(t, coretest.Do(t, "POST", path, b.Token, map[string]any{"text": strings.Repeat("x", 501)}), 422, "validation")
	wantErr(t, coretest.Do(t, "POST", path, b.Token, map[string]any{"text": "ping me on 98765 43210"}), 422, "content_rejected")

	var parent, reply, nested Comment
	coretest.Must(t, coretest.Do(t, "POST", path, b.Token, map[string]any{"text": "Sleep on big decisions."}), 200).JSON(t, &parent)
	coretest.Must(t, coretest.Do(t, "POST", path, c.Token, map[string]any{"text": "So true!", "parentId": parent.ID}), 200).JSON(t, &reply)
	// A reply to a reply stays on the single reply level.
	coretest.Must(t, coretest.Do(t, "POST", path, d.Token, map[string]any{"text": "Agreed.", "parentId": reply.ID}), 200).JSON(t, &nested)
	if nested.ParentID == nil || *nested.ParentID != parent.ID {
		t.Fatalf("nested reply parent = %v", nested.ParentID)
	}

	list := func() []Comment {
		var l httpx.List[Comment]
		coretest.Must(t, coretest.Do(t, "GET", path, author.Token, nil), 200).JSON(t, &l)
		return l.Items
	}
	if got := list(); len(got) != 1 || len(got[0].Replies) != 2 || got[0].Text == nil || got[0].Author == nil {
		t.Fatalf("comments = %+v", got)
	}

	// Only the comment's author or the topic's author can remove it.
	wantErr(t, coretest.Do(t, "DELETE", "/v1/comments/"+parent.ID, d.Token, nil), 403, "forbidden")
	coretest.Must(t, coretest.Do(t, "DELETE", "/v1/comments/"+parent.ID, b.Token, nil), 204)
	got := list()
	if len(got) != 1 || got[0].Text != nil || got[0].Author != nil || len(got[0].Replies) != 2 {
		t.Fatalf("removed parent must keep its replies with text null: %+v", got)
	}
	coretest.Must(t, coretest.Do(t, "DELETE", "/v1/comments/"+reply.ID, author.Token, nil), 204)
	if got := list(); len(got[0].Replies) != 1 {
		t.Fatalf("topic author can remove a reply: %+v", got)
	}
	if n := scalar[int](t, `select comment_count from topics where id=$1`, tp.ID); n != 1 {
		t.Fatalf("comment_count = %d", n)
	}

	// Likes, and comments turned off.
	m := coretest.Must(t, coretest.Do(t, "PUT", "/v1/comments/"+nested.ID+"/like", b.Token, nil), 200).Map(t)
	if m["likeCount"] != float64(1) || m["likedByMe"] != true {
		t.Fatalf("comment like = %v", m)
	}
	coretest.Must(t, coretest.Do(t, "PUT", "/v1/topics/"+tp.ID+"/like", b.Token, nil), 200)
	m = coretest.Must(t, coretest.Do(t, "PUT", "/v1/topics/"+tp.ID+"/like", b.Token, nil), 200).Map(t)
	if m["likeCount"] != float64(1) {
		t.Fatalf("liking twice counts once: %v", m)
	}
	coretest.Must(t, coretest.Do(t, "PATCH", "/v1/topics/"+tp.ID, author.Token, map[string]any{"commentsAllowed": false}), 200)
	wantErr(t, coretest.Do(t, "POST", path, b.Token, map[string]any{"text": "Too late?"}), 409, "comments_off")

	coretest.App().Wait()
	if n := scalar[int](t, `select count(*) from activity where user_id=$1 and kind in ('comment','like')`, author.ID); n < 2 {
		t.Fatalf("author should be notified about comments and likes, got %d rows", n)
	}
}

func TestSearch(t *testing.T) {
	me := coretest.NewUser(t, "Searcher")
	word := fmt.Sprintf("zebracrossing%d", seq.Add(1))
	visible := coretest.NewUser(t, word+"A")
	hiddenUser := coretest.NewUser(t, word+"B")
	blocked := coretest.NewUser(t, word+"C")
	exec(t, `update user_settings set privacy='{"appearInSearch":false}' where user_id=$1`, hiddenUser.ID)
	exec(t, `insert into blocks(user_id, blocked_id) values($1,$2)`, blocked.ID, me.ID)
	tp := postTopic(t, visible, "Let us talk about "+word+" today", category())
	postTopic(t, blocked, "Blocked person also likes "+word, category())

	var people httpx.List[core.UserBrief]
	coretest.Must(t, coretest.Do(t, "GET", "/v1/search?type=people&q="+word, me.Token, nil), 200).JSON(t, &people)
	if len(people.Items) != 1 || people.Items[0].ID != visible.ID {
		t.Fatalf("people = %+v", people.Items)
	}
	var topics httpx.List[Topic]
	coretest.Must(t, coretest.Do(t, "GET", "/v1/search?type=topics&q="+word, me.Token, nil), 200).JSON(t, &topics)
	if len(topics.Items) != 1 || topics.Items[0].ID != tp.ID {
		t.Fatalf("topics = %+v", topics.Items)
	}
	// Search starts at two characters.
	coretest.Must(t, coretest.Do(t, "GET", "/v1/search?type=topics&q=z", me.Token, nil), 200).JSON(t, &topics)
	if len(topics.Items) != 0 {
		t.Fatal("one character must not search")
	}
	coretest.Must(t, coretest.Do(t, "GET", "/v1/search?type=clubs&q="+word, me.Token, nil), 200)

	coretest.App().Wait()
	var sug struct{ Recent, Trending []string }
	coretest.Must(t, coretest.Do(t, "GET", "/v1/search/suggest", me.Token, nil), 200).JSON(t, &sug)
	if len(sug.Recent) != 1 || sug.Recent[0] != word || sug.Trending == nil {
		t.Fatalf("suggest = %+v", sug)
	}
}

// ---------- carousel ----------

func TestCarouselEligibilitySkipAndUndo(t *testing.T) {
	const on = "available_until = now() + interval '30 minutes'"
	me := coretest.NewUser(t, "Me")
	wantErr(t, coretest.Do(t, "GET", "/v1/carousel", me.Token, nil), 409, "switch_off")
	exec(t, `update users set `+on+` where id=$1`, me.ID)

	ok := coretest.NewUser(t, "Eligible", on)
	switchOff := coretest.NewUser(t, "SwitchOff")
	blocked := coretest.NewUser(t, "Blocked", on)
	busy := coretest.NewUser(t, "Busy", on)
	otherLang := coretest.NewUser(t, "Tamil", on, `languages='[{"code":"ta","level":"fluent"}]'`)
	idle := coretest.NewUser(t, "Idle", on, "last_seen_at = now() - interval '10 minutes'")
	exec(t, `insert into blocks(user_id, blocked_id) values($1,$2)`, blocked.ID, me.ID)
	exec(t, `insert into calls(user_a, user_b, room, status) values($1,$2,'call_x','active')`, busy.ID, switchOff.ID)
	defer exec(t, `update calls set status='ended', ended_at=now() where user_a=$1`, busy.ID)
	tp := postTopic(t, ok, "Looking for someone to practise Hindi with", category())

	type deck struct {
		Cards []struct {
			ID              string
			Age             *int
			SharedInterests []string
			Topic           *topicRef
			Relation        relation
		}
		RemainingCards, RemainingRequests *int
		ResetsAt                          time.Time
	}
	load := func(u coretest.User) (deck, map[string]bool) {
		var d deck
		coretest.Must(t, coretest.Do(t, "GET", "/v1/carousel", u.Token, nil), 200).JSON(t, &d)
		ids := map[string]bool{}
		for _, c := range d.Cards {
			ids[c.ID] = true
		}
		return d, ids
	}
	d, ids := load(me)
	if !ids[ok.ID] {
		t.Fatalf("eligible person missing: %+v", d.Cards)
	}
	for name, u := range map[string]coretest.User{"switch off": switchOff, "blocked": blocked, "in a call": busy, "no shared language": otherLang, "idle": idle, "self": me} {
		if ids[u.ID] {
			t.Errorf("%s must not appear in the Carousel", name)
		}
	}
	for _, c := range d.Cards {
		if c.ID == ok.ID {
			if c.Topic == nil || c.Topic.ID != tp.ID || len(c.SharedInterests) != 3 || c.Age == nil || !c.Relation.CanTalk {
				t.Fatalf("card = %+v", c)
			}
		}
	}
	if d.RemainingCards == nil || *d.RemainingCards != 50 || d.RemainingRequests == nil || *d.RemainingRequests != 10 || !d.ResetsAt.After(time.Now()) {
		t.Fatalf("limits = %v %v %v", d.RemainingCards, d.RemainingRequests, d.ResetsAt)
	}

	// Skipped people do not come back, and a skip uses up one card.
	coretest.Must(t, coretest.Do(t, "POST", "/v1/carousel/skip", me.Token, map[string]any{"userId": ok.ID}), 204)
	d, ids = load(me)
	if ids[ok.ID] || *d.RemainingCards != 49 {
		t.Fatalf("after skip: present=%v remaining=%d", ids[ok.ID], *d.RemainingCards)
	}
	// Undo needs Plus.
	wantErr(t, coretest.Do(t, "POST", "/v1/carousel/undo", me.Token, nil), 402, "plus_required")
	exec(t, `update users set plan_tier='plus' where id=$1`, me.ID)
	m := coretest.Must(t, coretest.Do(t, "POST", "/v1/carousel/undo", me.Token, nil), 200).Map(t)
	if m["card"].(map[string]any)["id"] != ok.ID {
		t.Fatalf("undo = %v", m)
	}
	wantErr(t, coretest.Do(t, "POST", "/v1/carousel/undo", me.Token, nil), 409, "nothing_to_undo")
	d, ids = load(me)
	if !ids[ok.ID] || d.RemainingCards != nil {
		t.Fatalf("after undo: present=%v, plus has no limit (%v)", ids[ok.ID], d.RemainingCards)
	}

	// A Carousel request counts against the free Carousel limit; the 11th is refused.
	free := coretest.NewUser(t, "Free", on)
	mustAsk(t, free, ok, "source", "carousel")
	d, ids = load(free)
	if *d.RemainingRequests != 9 || *d.RemainingCards != 49 || ids[ok.ID] {
		t.Fatalf("after carousel request: %d requests, %d cards, still shown=%v", *d.RemainingRequests, *d.RemainingCards, ids[ok.ID])
	}
	exec(t, `update usage_counters set count = 10 where user_id=$1 and key=$2`, free.ID, usageCarouselRequests)
	wantErr(t, ask(t, free, idle, "source", "carousel"), 429, "limit_reached")
}

// ---------- talk requests ----------

func TestRequestRules(t *testing.T) {
	me := coretest.NewUser(t, "Asker")

	t.Run("validation", func(t *testing.T) {
		to := coretest.NewUser(t, "Target")
		wantErr(t, ask(t, me, me), 422, "validation")
		wantErr(t, ask(t, me, to, "note", strings.Repeat("n", 101)), 422, "validation")
		wantErr(t, ask(t, me, to, "note", "my number is 98765 43210"), 422, "content_rejected")
		wantErr(t, coretest.Do(t, "POST", "/v1/talk-requests", me.Token, map[string]any{"toUserId": "00000000-0000-4000-8000-000000000000"}), 404, "not_found")
	})

	t.Run("blocked", func(t *testing.T) {
		to := coretest.NewUser(t, "Blocker")
		exec(t, `insert into blocks(user_id, blocked_id) values($1,$2)`, to.ID, me.ID)
		wantErr(t, ask(t, me, to), 403, "blocked")
	})

	t.Run("requests off", func(t *testing.T) {
		to := coretest.NewUser(t, "Quiet")
		exec(t, `update user_settings set privacy='{"whoCanTalk":"none"}' where user_id=$1`, to.ID)
		wantErr(t, ask(t, me, to), 409, "requests_off")
		exec(t, `update user_settings set privacy='{"whoCanTalk":"faves"}' where user_id=$1`, to.ID)
		wantErr(t, ask(t, me, to), 409, "requests_off")
		exec(t, `insert into faves(user_id, fave_id) values($1,$2)`, to.ID, me.ID)
		req := mustAsk(t, me, to, "note", "Hi! Chai and cricket?")
		if !req.FromIsFave || req.Note != "Hi! Chai and cricket?" || len(req.FromLanguages) != 2 || req.From.ID != me.ID || req.To.ID != to.ID {
			t.Fatalf("request = %+v", req)
		}
		if ttl := req.ExpiresAt.Sub(req.CreatedAt).Round(time.Second); ttl != 2*time.Minute {
			t.Fatalf("a request lasts 2 minutes, got %v", ttl)
		}
		coretest.Must(t, coretest.Do(t, "POST", "/v1/talk-requests/"+req.ID+"/cancel", me.Token, nil), 204)
	})

	t.Run("busy", func(t *testing.T) {
		to, third := coretest.NewUser(t, "Busy"), coretest.NewUser(t, "Third")
		call := startCall(t, third, to, true)
		wantErr(t, ask(t, me, to), 409, "user_busy")
		wantErr(t, ask(t, third, me), 409, "already_in_call")
		endCall(t, to, call.Call.ID)
		coretest.Must(t, coretest.Do(t, "POST", "/v1/talk-requests/"+mustAsk(t, me, to).ID+"/cancel", me.Token, nil), 204)
	})

	t.Run("three waiting, then ask again only after an hour", func(t *testing.T) {
		u := coretest.NewUser(t, "Eager")
		var targets []coretest.User
		var reqs []TalkRequest
		for i := 0; i < 3; i++ {
			targets = append(targets, coretest.NewUser(t, fmt.Sprintf("T%d", i)))
			reqs = append(reqs, mustAsk(t, u, targets[i]))
		}
		fourth := coretest.NewUser(t, "T4")
		wantErr(t, ask(t, u, fourth), 409, "too_many_waiting")
		// Asking the same person twice returns the waiting request instead of a new one.
		if again := mustAsk(t, u, targets[0]); again.ID != reqs[0].ID {
			t.Fatal("double tap must return the waiting request")
		}
		var out httpx.List[TalkRequest]
		coretest.Must(t, coretest.Do(t, "GET", "/v1/talk-requests?box=outgoing", u.Token, nil), 200).JSON(t, &out)
		if len(out.Items) != 3 {
			t.Fatalf("outgoing = %d", len(out.Items))
		}

		// Skip = declined. The requester sees a neutral closed state and must wait an hour.
		wantErr(t, coretest.Do(t, "POST", "/v1/talk-requests/"+reqs[0].ID+"/skip", u.Token, nil), 404, "not_found")
		coretest.Must(t, coretest.Do(t, "POST", "/v1/talk-requests/"+reqs[0].ID+"/skip", targets[0].Token, nil), 204)
		r := ask(t, u, targets[0])
		wantErr(t, r, 409, "asked_recently")
		d, _ := r.Map(t)["error"].(map[string]any)["details"].(map[string]any)
		retry, err := time.Parse(time.RFC3339, fmt.Sprint(d["retryAt"]))
		if err != nil || time.Until(retry) < 55*time.Minute || time.Until(retry) > 61*time.Minute {
			t.Fatalf("retryAt = %v (%v)", d["retryAt"], err)
		}
		// A slot is free again.
		mustAsk(t, u, fourth)

		// Expiry: no answer in two minutes closes the request, and the same wait applies.
		exec(t, `update talk_requests set expires_at = now() - interval '1 second' where id=$1`, reqs[1].ID)
		if err := svc.sweepRequests(context.Background()); err != nil {
			t.Fatal(err)
		}
		if st := scalar[string](t, `select status from talk_requests where id=$1`, reqs[1].ID); st != "expired" {
			t.Fatalf("status = %s", st)
		}
		wantErr(t, ask(t, u, targets[1]), 409, "asked_recently")
		wantErr(t, coretest.Do(t, "POST", "/v1/talk-requests/"+reqs[1].ID+"/accept", targets[1].Token, nil), 409, "request_closed")
		// A final state never changes.
		coretest.Must(t, coretest.Do(t, "POST", "/v1/talk-requests/"+reqs[1].ID+"/cancel", u.Token, nil), 204)
		if st := scalar[string](t, `select status from talk_requests where id=$1`, reqs[1].ID); st != "expired" {
			t.Fatalf("final state changed to %s", st)
		}
		// After the hour has passed, asking works again.
		exec(t, `update talk_requests set closed_at = now() - interval '61 minutes' where id=$1`, reqs[0].ID)
		mustAsk(t, u, targets[0])
	})

	t.Run("free daily limit", func(t *testing.T) {
		u, to := coretest.NewUser(t, "Limited"), coretest.NewUser(t, "Target")
		exec(t, `insert into usage_counters(user_id, key, day, count) values($1,$2,$3,20)`, u.ID, usageRequests, coretest.App().Today())
		wantErr(t, ask(t, u, to), 429, "limit_reached")
		exec(t, `update users set plan_tier='plus' where id=$1`, u.ID)
		mustAsk(t, u, to)
	})

	t.Run("incoming: faves pinned, newest first", func(t *testing.T) {
		to := coretest.NewUser(t, "Popular")
		fave, a, b := coretest.NewUser(t, "Fave"), coretest.NewUser(t, "A"), coretest.NewUser(t, "B")
		exec(t, `insert into faves(user_id, fave_id) values($1,$2)`, to.ID, fave.ID)
		r1 := mustAsk(t, fave, to)
		r2 := mustAsk(t, a, to)
		r3 := mustAsk(t, b, to)
		exec(t, `update talk_requests set created_at = now() - interval '20 seconds' where id=$1`, r1.ID)
		exec(t, `update talk_requests set created_at = now() - interval '10 seconds' where id=$1`, r2.ID)
		var in httpx.List[TalkRequest]
		coretest.Must(t, coretest.Do(t, "GET", "/v1/talk-requests?box=incoming", to.Token, nil), 200).JSON(t, &in)
		if len(in.Items) != 3 || in.Items[0].ID != r1.ID || in.Items[1].ID != r3.ID || in.Items[2].ID != r2.ID {
			t.Fatalf("incoming order wrong: %+v", in.Items)
		}
	})
}

func TestAcceptIsAtomicUnderConcurrency(t *testing.T) {
	ctx := context.Background()
	accept := func(id string, u coretest.User) coretest.Resp {
		return coretest.Do(t, "POST", "/v1/talk-requests/"+id+"/accept", u.Token, nil)
	}
	check := func(name string, results []coretest.Resp) {
		t.Helper()
		won := 0
		for _, r := range results {
			switch {
			case r.Status == 200:
				won++
			case r.Status == 409 && (r.ErrCode() == "request_closed" || r.ErrCode() == "already_in_call"):
			default:
				t.Errorf("%s: a losing accept must fail cleanly, got %d %s", name, r.Status, r.Body)
			}
		}
		if won != 1 {
			t.Errorf("%s: %d accepts succeeded, want exactly 1", name, won)
		}
	}

	// Eight people ask one person, who accepts all of them at once (each twice).
	target := coretest.NewUser(t, "Target")
	var ids []string
	for i := 0; i < 8; i++ {
		ids = append(ids, mustAsk(t, coretest.NewUser(t, fmt.Sprintf("R%d", i)), target).ID)
	}
	results := make([]coretest.Resp, 2*len(ids))
	var wg sync.WaitGroup
	for i := range results {
		wg.Add(1)
		go func() {
			defer wg.Done()
			results[i] = accept(ids[i%len(ids)], target)
		}()
	}
	wg.Wait()
	check("one accepter", results)
	if n := scalar[int](t, `select count(*) from calls where user_a=$1 or user_b=$1`, target.ID); n != 1 {
		t.Fatalf("target is in %d calls, want exactly 1", n)
	}
	if n := scalar[int](t, `select count(*) from talk_requests where to_id=$1 and status='accepted'`, target.ID); n != 1 {
		t.Fatalf("%d requests accepted", n)
	}
	if n := scalar[int](t, `select count(*) from talk_requests where to_id=$1 and status='waiting'`, target.ID); n != 0 {
		t.Fatalf("%d requests still waiting after an accept", n)
	}

	// One person asks three people, who all accept at the same moment.
	asker := coretest.NewUser(t, "Asker")
	type pair struct {
		id string
		u  coretest.User
	}
	var pairs []pair
	for i := 0; i < 3; i++ {
		u := coretest.NewUser(t, fmt.Sprintf("A%d", i))
		pairs = append(pairs, pair{mustAsk(t, asker, u).ID, u})
	}
	results = make([]coretest.Resp, len(pairs))
	for i, p := range pairs {
		wg.Add(1)
		go func() {
			defer wg.Done()
			results[i] = accept(p.id, p.u)
		}()
	}
	wg.Wait()
	check("one requester", results)
	if n := scalar[int](t, `select count(*) from calls where status <> 'ended' and (user_a=$1 or user_b=$1)`, asker.ID); n != 1 {
		t.Fatalf("asker is in %d live calls, want exactly 1", n)
	}
	// Nobody anywhere is in two live calls.
	var double int
	if err := coretest.App().DB.QueryRow(ctx, `select count(*) from (
		select u from (select user_a u from calls where status <> 'ended' union all select user_b from calls where status <> 'ended') x
		group by u having count(*) > 1) y`).Scan(&double); err != nil || double != 0 {
		t.Fatalf("%d people are in two calls (%v)", double, err)
	}
}

func TestAcceptCancelsOtherRequests(t *testing.T) {
	asker, target := coretest.NewUser(t, "Asker"), coretest.NewUser(t, "Target")
	rival, elsewhere := coretest.NewUser(t, "Rival"), coretest.NewUser(t, "Elsewhere")
	req := mustAsk(t, asker, target)
	rivalReq := mustAsk(t, rival, target)     // someone else asked the accepter
	otherReq := mustAsk(t, asker, elsewhere)  // the requester asked someone else too
	unrelated := mustAsk(t, rival, elsewhere) // must stay untouched
	wantErr(t, coretest.Do(t, "POST", "/v1/talk-requests/"+req.ID+"/accept", asker.Token, nil), 404, "not_found")

	var join CallJoin
	coretest.Must(t, coretest.Do(t, "POST", "/v1/talk-requests/"+req.ID+"/accept", target.Token, nil), 200).JSON(t, &join)
	if join.Call.Status != "connecting" || join.Call.Peer == nil || join.Call.Peer.ID != asker.ID || !join.Call.FirstCallWithPeer ||
		join.Media.Token == "" || join.Media.Room != "call_"+join.Call.ID {
		t.Fatalf("join = %+v", join)
	}
	for id, want := range map[string]string{req.ID: "accepted", rivalReq.ID: "cancelled", otherReq.ID: "cancelled", unrelated.ID: "waiting"} {
		if st := scalar[string](t, `select status from talk_requests where id=$1`, id); st != want {
			t.Errorf("request %s is %s, want %s", id, st, want)
		}
	}
	if cid := scalar[string](t, `select call_id::text from talk_requests where id=$1`, req.ID); cid != join.Call.ID {
		t.Fatalf("accepted request must carry the call id")
	}
	// A cancelled request is not held against the person who was bumped.
	coretest.Must(t, coretest.Do(t, "POST", "/v1/talk-requests/"+unrelated.ID+"/cancel", rival.Token, nil), 204)

	// The requester gets their own token from /join; strangers get nothing.
	var theirs CallJoin
	coretest.Must(t, coretest.Do(t, "POST", "/v1/calls/"+join.Call.ID+"/join", asker.Token, nil), 200).JSON(t, &theirs)
	if theirs.Media.Token == "" || theirs.Media.Token == join.Media.Token || theirs.Call.Peer.ID != target.ID {
		t.Fatalf("requester join = %+v", theirs)
	}
	wantErr(t, coretest.Do(t, "POST", "/v1/calls/"+join.Call.ID+"/join", rival.Token, nil), 404, "not_found")
	wantErr(t, coretest.Do(t, "GET", "/v1/calls/"+join.Call.ID, rival.Token, nil), 404, "not_found")
	endCall(t, asker, join.Call.ID)
	wantErr(t, coretest.Do(t, "POST", "/v1/calls/"+join.Call.ID+"/join", asker.Token, nil), 409, "call_ended")
}

// ---------- calls ----------

func TestCallConnectEndAndRate(t *testing.T) {
	a, b := coretest.NewUser(t, "Anu"), coretest.NewUser(t, "Bala")
	join := startCall(t, a, b, false)
	id := join.Call.ID

	var c Call
	coretest.Must(t, coretest.Do(t, "POST", "/v1/calls/"+id+"/connected", b.Token, nil), 200).JSON(t, &c)
	if c.Status != "active" || c.StartedAt == nil {
		t.Fatalf("connected = %+v", c)
	}
	started := *c.StartedAt
	coretest.Must(t, coretest.Do(t, "POST", "/v1/calls/"+id+"/connected", a.Token, nil), 200).JSON(t, &c)
	if !c.StartedAt.Equal(started) {
		t.Fatal("only the first connected report sets the start time")
	}

	// End: each side sees who hung up; ending twice changes nothing.
	mine := endCall(t, a, id)
	if mine.Status != "ended" || mine.EndReason == nil || *mine.EndReason != "hangup" {
		t.Fatalf("end = %+v", mine)
	}
	theirs := endCall(t, b, id)
	if theirs.EndReason == nil || *theirs.EndReason != "peer_hangup" {
		t.Fatalf("peer view = %+v", theirs)
	}
	// A block is known only to the person who blocked: the other sees an ordinary hang-up (PRD R2).
	exec(t, `update calls set end_reason='blocked', ended_by=$2 where id=$1`, id, a.ID)
	coretest.Must(t, coretest.Do(t, "GET", "/v1/calls/"+id, b.Token, nil), 200).JSON(t, &c)
	if c.EndReason == nil || *c.EndReason != "peer_hangup" {
		t.Fatalf("the blocked person sees end reason %v", c.EndReason)
	}
	coretest.Must(t, coretest.Do(t, "GET", "/v1/calls/"+id, a.Token, nil), 200).JSON(t, &c)
	if c.EndReason == nil || *c.EndReason != "blocked" {
		t.Fatalf("the blocker sees end reason %v", c.EndReason)
	}
	exec(t, `update calls set end_reason='hangup' where id=$1`, id)
	// Hanging up closes the media room, so a token that is still valid carries no audio.
	coretest.App().Wait()
	if !coretest.RoomClosed(join.Media.Room) {
		t.Fatal("media room left open after the call ended")
	}
	if n := scalar[int](t, `select call_count from users where id=$1`, b.ID); n != 1 {
		t.Fatalf("call_count = %d", n)
	}
	wantErr(t, coretest.Do(t, "POST", "/v1/calls/"+id+"/connected", a.Token, nil), 409, "call_ended")

	// Rating: only calls over 60 seconds, only participants, once.
	rate := func(u coretest.User, stars int) coretest.Resp {
		return coretest.Do(t, "POST", "/v1/calls/"+id+"/rate", u.Token, map[string]any{"stars": stars, "tags": []string{"great_listener"}})
	}
	wantErr(t, rate(a, 5), 409, "call_too_short")
	exec(t, `update calls set connected_at = ended_at - interval '90 seconds' where id=$1`, id)
	wantErr(t, rate(a, 0), 422, "validation")
	wantErr(t, rate(coretest.NewUser(t, "Stranger"), 5), 404, "not_found")
	coretest.Must(t, rate(a, 5), 204)
	wantErr(t, rate(a, 4), 409, "already_rated")
	coretest.Must(t, coretest.Do(t, "GET", "/v1/calls/"+id, a.Token, nil), 200).JSON(t, &c)
	if !c.RatedByMe || c.DurationSec != 90 {
		t.Fatalf("after rating = %+v", c)
	}

	// History: listed for both, removable for one, peer hidden once blocked.
	var hist httpx.List[Call]
	coretest.Must(t, coretest.Do(t, "GET", "/v1/calls", b.Token, nil), 200).JSON(t, &hist)
	if len(hist.Items) != 1 || hist.Items[0].Peer == nil || hist.Items[0].Peer.ID != a.ID {
		t.Fatalf("history = %+v", hist.Items)
	}
	exec(t, `insert into blocks(user_id, blocked_id) values($1,$2)`, a.ID, b.ID)
	coretest.Must(t, coretest.Do(t, "GET", "/v1/calls", b.Token, nil), 200).JSON(t, &hist)
	if len(hist.Items) != 1 || hist.Items[0].Peer != nil {
		t.Fatal("a blocked peer shows as unavailable")
	}
	coretest.Must(t, coretest.Do(t, "DELETE", "/v1/calls/"+id, b.Token, nil), 204)
	coretest.Must(t, coretest.Do(t, "GET", "/v1/calls", b.Token, nil), 200).JSON(t, &hist)
	if len(hist.Items) != 0 {
		t.Fatal("deleted call still in history")
	}
	coretest.Must(t, coretest.Do(t, "GET", "/v1/calls", a.Token, nil), 200).JSON(t, &hist)
	if len(hist.Items) != 1 {
		t.Fatal("deleting from my history must not touch theirs")
	}
}

// ratedCall inserts a finished 2-minute call and rates `to` through the API.
func ratedCall(t testing.TB, from, to coretest.User, stars int) {
	t.Helper()
	id := scalar[string](t, `insert into calls(user_a, user_b, room, status, connected_at, ended_at, end_reason)
		values($1,$2,'call_t','ended', now() - interval '3 minutes', now() - interval '1 minute','hangup') returning id::text`, from.ID, to.ID)
	coretest.Must(t, coretest.Do(t, "POST", "/v1/calls/"+id+"/rate", from.Token, map[string]any{"stars": stars}), 204)
}

func TestRatingShownAfterFiveAndWeighted(t *testing.T) {
	a := coretest.App()
	ctx := context.Background()
	star := coretest.NewUser(t, "Star")
	for i, stars := range []int{5, 5, 4, 4} {
		ratedCall(t, coretest.NewUser(t, fmt.Sprintf("Rater%d", i)), star, stars)
	}
	if b, _, _ := a.Brief(ctx, a.DB, star.ID); b.Rating != nil {
		t.Fatalf("rating must stay hidden until 5 ratings, got %v", *b.Rating)
	}
	ratedCall(t, coretest.NewUser(t, "Rater5"), star, 2)
	b, _, _ := a.Brief(ctx, a.DB, star.ID)
	if b.Rating == nil || *b.Rating != 4.0 {
		t.Fatalf("rating after 5 = %v", b.Rating)
	}

	// Someone who rates everyone 1 star counts for less.
	grump := coretest.NewUser(t, "Grump")
	for i := 0; i < 10; i++ {
		ratedCall(t, grump, coretest.NewUser(t, fmt.Sprintf("Victim%d", i)), 1)
	}
	ratedCall(t, grump, star, 1)
	if w := scalar[float64](t, `select weight::float8 from ratings where from_id=$1 and to_id=$2`, grump.ID, star.ID); w != lowRaterWeight {
		t.Fatalf("weight = %v", w)
	}
	// (5+5+4+4+2 + 0.3×1) / 5.3 = 3.83 — far above the plain mean of 3.5.
	b, _, _ = a.Brief(ctx, a.DB, star.ID)
	if b.Rating == nil || *b.Rating != 3.83 {
		t.Fatalf("weighted rating = %v", *b.Rating)
	}
}

func TestCallSweeps(t *testing.T) {
	ctx := context.Background()
	a, b := coretest.NewUser(t, "Anu"), coretest.NewUser(t, "Bala")

	// Nobody connected in time → failed.
	join := startCall(t, a, b, false)
	exec(t, `update calls set created_at = now() - interval '5 minutes' where id=$1`, join.Call.ID)
	if err := svc.sweepCalls(ctx); err != nil {
		t.Fatal(err)
	}
	if got := scalar[string](t, `select status || ':' || end_reason from calls where id=$1`, join.Call.ID); got != "ended:failed" {
		t.Fatalf("stuck call = %s", got)
	}

	// A call ended elsewhere by SQL (block, moderation) is noticed and its live state dropped.
	exec(t, `update talk_requests set closed_at = now() - interval '2 hours' where from_id=$1`, a.ID)
	join = startCall(t, a, b, true)
	coretest.Must(t, coretest.Do(t, "POST", "/v1/calls/"+join.Call.ID+"/game", a.Token, map[string]any{"action": "invite", "game": "questions"}), 200)
	exec(t, `update calls set status='ended', ended_at=now(), end_reason='blocked', ended_by=$2 where id=$1`, join.Call.ID, a.ID)
	if err := svc.sweepCalls(ctx); err != nil {
		t.Fatal(err)
	}
	svc.mu.Lock()
	_, tracked := svc.live[join.Call.ID]
	svc.mu.Unlock()
	if tracked {
		t.Fatal("game and video state must be dropped when the call ends")
	}
	var c Call
	coretest.Must(t, coretest.Do(t, "GET", "/v1/calls/"+join.Call.ID, a.Token, nil), 200).JSON(t, &c)
	if c.EndReason == nil || *c.EndReason != "blocked" {
		t.Fatalf("call = %+v", c)
	}

	// Gone for longer than the reconnect window → dropped.
	join = startCall(t, coretest.NewUser(t, "Chand"), coretest.NewUser(t, "Dia"), true)
	gone := scalar[string](t, `select user_a::text from calls where id=$1`, join.Call.ID)
	svc.mu.Lock()
	svc.offlineSince[gone] = time.Now().Add(-time.Minute)
	svc.mu.Unlock()
	svc.dropIfStillOffline(gone)
	coretest.App().Wait()
	if got := scalar[string](t, `select status || ':' || end_reason from calls where id=$1`, join.Call.ID); got != "ended:dropped" {
		t.Fatalf("abandoned call = %s", got)
	}

	// The app connection is gone but LiveKit still has the person: the call stays
	// up, until the media goes too.
	join = startCall(t, coretest.NewUser(t, "Esha"), coretest.NewUser(t, "Firoz"), true)
	var room string
	if err := coretest.App().DB.QueryRow(ctx, `select user_a::text, room from calls where id=$1`, join.Call.ID).Scan(&gone, &room); err != nil {
		t.Fatal(err)
	}
	coretest.App().SetMediaPresent(room, gone, true)
	svc.mu.Lock()
	svc.offlineSince[gone] = time.Now().Add(-time.Minute)
	svc.mu.Unlock()
	svc.dropIfStillOffline(gone)
	coretest.App().Wait()
	if err := svc.sweepCalls(ctx); err != nil {
		t.Fatal(err)
	}
	if got := scalar[string](t, `select status from calls where id=$1`, join.Call.ID); got == "ended" {
		t.Fatal("a call with live media was ended because the app connection dropped")
	}
	coretest.App().SetMediaPresent(room, gone, false)
	if err := svc.sweepCalls(ctx); err != nil {
		t.Fatal(err)
	}
	if got := scalar[string](t, `select status || ':' || end_reason from calls where id=$1`, join.Call.ID); got != "ended:dropped" {
		t.Fatalf("call after media left = %s", got)
	}
}

func TestRingOnlyForFavesWhoAllowIt(t *testing.T) {
	caller, target := coretest.NewUser(t, "Caller"), coretest.NewUser(t, "Target")
	ring := func(u coretest.User) coretest.Resp {
		return coretest.Do(t, "POST", "/v1/calls/ring", u.Token, map[string]any{"userId": target.ID})
	}
	wantErr(t, ring(caller), 409, "ring_not_allowed")
	exec(t, `update user_settings set privacy='{"whoCanRing":"faves"}' where user_id=$1`, target.ID)
	wantErr(t, ring(caller), 409, "ring_not_allowed") // not in the target's Faves yet
	second := coretest.NewUser(t, "Second")
	exec(t, `insert into faves(user_id, fave_id) values($1,$2),($1,$3)`, target.ID, caller.ID, second.ID)

	var join CallJoin
	coretest.Must(t, ring(caller), 200).JSON(t, &join)
	if join.Call.Status != "connecting" || join.Call.Peer.ID != target.ID || join.Media.Token == "" {
		t.Fatalf("ring = %+v", join)
	}
	wantErr(t, ring(second), 409, "user_busy")
	wantErr(t, ring(caller), 409, "already_in_call")
	endCall(t, target, join.Call.ID) // the callee declines
	exec(t, `insert into blocks(user_id, blocked_id) values($1,$2)`, target.ID, second.ID)
	wantErr(t, ring(second), 403, "blocked")
}

func TestWakeMeUp(t *testing.T) {
	cat := category()
	author := coretest.NewUser(t, "Sleeper")
	early, late := coretest.NewUser(t, "EarlyBird"), coretest.NewUser(t, "LateBird")
	wantErr(t, coretest.Do(t, "POST", "/v1/topics", author.Token, map[string]any{"text": "Wake me up for my exam please", "language": "hi",
		"category": cat, "wakeAt": time.Now().Add(-time.Minute)}), 422, "validation")
	var tp Topic
	coretest.Must(t, coretest.Do(t, "POST", "/v1/topics", author.Token, map[string]any{"text": "Wake me up for my exam please", "language": "hi",
		"category": cat, "wakeAt": time.Now().Add(time.Hour)}), 200).JSON(t, &tp)
	if tp.WakeAt == nil {
		t.Fatal("wakeAt missing")
	}
	// Hidden until its time, and it cannot be answered early.
	if l := feed(t, early, "tab=new&category="+cat); len(l.Items) != 0 {
		t.Fatal("a wake-up topic must stay out of the feed until its time")
	}
	wantErr(t, ask(t, early, author, "source", "wake", "topicId", tp.ID), 409, "request_closed")

	exec(t, `update topics set wake_at = now() - interval '1 second' where id=$1`, tp.ID)
	if err := svc.sweepWake(context.Background()); err != nil {
		t.Fatal(err)
	}
	if !scalar[bool](t, `select wake_fired_at is not null from topics where id=$1`, tp.ID) {
		t.Fatal("wake not fired")
	}
	// For someone available it sits at the top of For you.
	exec(t, `update users set available_until = now() + interval '30 minutes' where id=$1`, early.ID)
	other := coretest.NewUser(t, "Other", "available_until = now() + interval '30 minutes'")
	postTopic(t, other, "A fresher topic from an available person", cat)
	if l := feed(t, early, "tab=foryou&category="+cat); len(l.Items) != 2 || l.Items[0].ID != tp.ID {
		t.Fatalf("due wake-up topic should lead the feed: %+v", l.Items)
	}

	// The first person to answer calls the author straight away; the second is too late.
	req := mustAsk(t, early, author, "source", "wake", "topicId", tp.ID)
	if req.Status != "accepted" || req.CallID == nil || req.Source != "wake" {
		t.Fatalf("wake answer = %+v", req)
	}
	wantErr(t, ask(t, late, author, "source", "wake", "topicId", tp.ID), 409, "request_closed")
	var c Call
	coretest.Must(t, coretest.Do(t, "GET", "/v1/calls/"+*req.CallID, author.Token, nil), 200).JSON(t, &c)
	if c.Status != "connecting" || c.Peer == nil || c.Peer.ID != early.ID || c.Topic == nil || c.Topic.ID != tp.ID {
		t.Fatalf("wake call = %+v", c)
	}
	// If that call never connects, the wake-up is open again.
	endCall(t, author, c.ID)
	if got := mustAsk(t, late, author, "source", "wake", "topicId", tp.ID); got.Status != "accepted" {
		t.Fatalf("second chance = %+v", got)
	}
}

func TestInCallVideoGamesAndChat(t *testing.T) {
	a, b := coretest.NewUser(t, "Anu"), coretest.NewUser(t, "Bala")
	id := startCall(t, a, b, true).Call.ID
	post := func(u coretest.User, what string, body map[string]any) coretest.Resp {
		return coretest.Do(t, "POST", "/v1/calls/"+id+"/"+what, u.Token, body)
	}

	// Video needs two minutes of voice and the other person's consent.
	wantErr(t, post(a, "video", map[string]any{"action": "request"}), 409, "video_too_early")
	exec(t, `update calls set connected_at = now() - interval '3 minutes' where id=$1`, id)
	wantErr(t, post(b, "video", map[string]any{"action": "accept"}), 409, "no_video_request")
	coretest.Must(t, post(a, "video", map[string]any{"action": "request"}), 204)
	wantErr(t, post(a, "video", map[string]any{"action": "accept"}), 409, "no_video_request") // cannot accept your own request
	coretest.Must(t, post(b, "video", map[string]any{"action": "decline"}), 204)
	if scalar[bool](t, `select video from calls where id=$1`, id) {
		t.Fatal("declined video must stay off")
	}
	coretest.Must(t, post(a, "video", map[string]any{"action": "request"}), 204)
	coretest.Must(t, post(b, "video", map[string]any{"action": "accept"}), 204)
	var c Call
	coretest.Must(t, coretest.Do(t, "GET", "/v1/calls/"+id, a.Token, nil), 200).JSON(t, &c)
	if c.Type != "video" || c.Status != "active" {
		t.Fatalf("call = %+v", c)
	}
	coretest.Must(t, post(b, "video", map[string]any{"action": "off"}), 204)
	if scalar[bool](t, `select video from calls where id=$1`, id) {
		t.Fatal("video off")
	}

	// Games: invite, accept by the other person, same card for both, turn-taking.
	game := func(u coretest.User, action, name string) *GameState {
		t.Helper()
		var out struct{ Game *GameState }
		coretest.Must(t, post(u, "game", map[string]any{"action": action, "game": name}), 200).JSON(t, &out)
		return out.Game
	}
	wantErr(t, post(a, "game", map[string]any{"action": "invite", "game": "poker"}), 422, "validation")
	wantErr(t, post(a, "game", map[string]any{"action": "next"}), 409, "no_game")
	if g := game(a, "invite", "rather"); g == nil || g.Status != "invited" || g.InvitedBy != a.ID || g.Card != nil {
		t.Fatalf("invite = %+v", g)
	}
	wantErr(t, post(a, "game", map[string]any{"action": "accept"}), 409, "no_game_invite")
	g := game(b, "accept", "")
	if g.Status != "active" || g.Card == nil || len(g.Card.Options) != 2 || g.TurnUserID != a.ID {
		t.Fatalf("accept = %+v", g)
	}
	first := g.Card.Text + g.Card.Options[0]
	g = game(a, "next", "")
	if g.TurnUserID != b.ID || g.Card.Index != 1 || g.Card.Text+g.Card.Options[0] == first {
		t.Fatalf("next = %+v", g)
	}
	if g = game(b, "skip", ""); g.TurnUserID != b.ID || g.Card.Index != 2 {
		t.Fatalf("skip keeps the turn: %+v", g)
	}
	if g = game(b, "end", ""); g != nil {
		t.Fatalf("end = %+v", g)
	}
	coretest.Must(t, coretest.Do(t, "GET", "/v1/calls/"+id, a.Token, nil), 200).JSON(t, &c)
	if c.Status != "active" {
		t.Fatal("leaving a game must not end the call")
	}

	// In-call chat is relayed, checked, and never stored.
	coretest.Must(t, post(a, "chat", map[string]any{"text": "Can you hear me?"}), 204)
	wantErr(t, post(a, "chat", map[string]any{"text": "text me on 98765 43210"}), 422, "content_rejected")
	wantErr(t, post(coretest.NewUser(t, "Stranger"), "chat", map[string]any{"text": "hello"}), 404, "not_found")
	endCall(t, a, id)
	wantErr(t, post(a, "chat", map[string]any{"text": "still there?"}), 409, "call_ended")
	wantErr(t, post(a, "game", map[string]any{"action": "invite", "game": "guess"}), 409, "call_ended")
}

func TestDecksAreBigEnoughAndClean(t *testing.T) {
	for _, name := range []string{"questions", "truths", "rather", "guess"} {
		deck := decks[name]
		if len(deck) < 20 {
			t.Errorf("%s has %d cards, want at least 20", name, len(deck))
		}
		seen := map[string]bool{}
		for _, c := range deck {
			key := c.text + strings.Join(c.options, "|")
			if seen[key] {
				t.Errorf("%s: duplicate card %q", name, key)
			}
			seen[key] = true
			if err := core.CheckText(key, core.TextRule{Min: 5}); err != nil {
				t.Errorf("%s: card %q fails the safety check: %v", name, key, err)
			}
		}
	}
}

// M3: likes on one topic are one Activity row that names the latest person and
// counts the rest, in the reader's app language.
func TestGroupedLikesNameTheOthersInTheReadersLanguage(t *testing.T) {
	a := coretest.App()
	author := coretest.NewUser(t, "Meera")
	tp := postTopic(t, author, "Which street food would you never give up?", category())
	body := func() string {
		a.Wait()
		if n := scalar[int](t, `select count(*) from activity where user_id=$1 and kind='like'`, author.ID); n != 1 {
			t.Fatalf("%d like rows, want one grouped row", n)
		}
		return scalar[string](t, `select body from activity where user_id=$1 and kind='like'`, author.ID)
	}
	like := func(name string) {
		coretest.Must(t, coretest.Do(t, "PUT", "/v1/topics/"+tp.ID+"/like", coretest.NewUser(t, name).Token, nil), 200)
	}
	like("Kabir")
	if got := body(); got != "Kabir liked your topic" {
		t.Fatalf("one like = %q", got)
	}
	like("Sana")
	if got := body(); got != "Sana and 1 other liked your topic" {
		t.Fatalf("two likes = %q", got)
	}
	exec(t, `insert into user_settings(user_id, app) values($1, '{"language":"hi"}')
		on conflict (user_id) do update set app = user_settings.app || '{"language":"hi"}'`, author.ID)
	like("Dev")
	if got := body(); got != "Dev और 2 अन्य लोगों को आपका टॉपिक पसंद आया" {
		t.Fatalf("three likes in Hindi = %q", got)
	}
}

// H3: borderline text is posted "held": the author sees it, nobody else does,
// and it waits in the moderator queue as a system report.
func TestBorderlineTopicIsHeldForReview(t *testing.T) {
	cat := category()
	author, other := coretest.NewUser(t, "Ishaan"), coretest.NewUser(t, "Tara")
	r := coretest.Must(t, coretest.Do(t, "POST", "/v1/topics", author.Token, map[string]any{"text": "Anyone here for a casual hookup chat tonight?", "language": "en", "category": cat}), 200).Map(t)
	id := r["id"].(string)
	if r["status"] != "held" {
		t.Fatalf("status = %v, want held", r["status"])
	}
	coretest.Must(t, coretest.Do(t, "GET", "/v1/topics/"+id, author.Token, nil), 200)
	wantErr(t, coretest.Do(t, "GET", "/v1/topics/"+id, other.Token, nil), 404, "not_found")
	for _, it := range feed(t, other, "tab=new&category="+cat).Items {
		if it.ID == id {
			t.Fatal("a held topic must not be in the feed")
		}
	}
	if n := scalar[int](t, `select count(*) from reports where target_type='topic' and target_id=$1 and reporter_id is null and status='open'`, id); n != 1 {
		t.Fatalf("%d system reports for the held topic", n)
	}
	// Ordinary text is not held.
	if tp := postTopic(t, author, "Which monsoon snack is the best one?", cat); tp.Status != "active" {
		t.Fatalf("ordinary topic status = %s", tp.Status)
	}
}

// Every game card has Hindi text, and as many Hindi options as English ones (issue 049).
func TestGameCardsHaveHindi(t *testing.T) {
	for name, deck := range decks {
		if len(deck) < 20 {
			t.Errorf("%s has only %d cards", name, len(deck))
		}
		for i, card := range deck {
			if card.text == "" || card.textHi == "" || len(card.options) != len(card.optionsHi) {
				t.Errorf("%s card %d is missing a language: %q", name, i, card.text)
			}
		}
	}
}

// Arranged ratings count for less (C7): the same person rating someone over
// and over, and a circle of people who follow each other piling on one person.
func TestArrangedRatingsCountForLess(t *testing.T) {
	weights := func(from, to coretest.User) []float64 {
		rows, err := coretest.App().DB.Query(context.Background(), `select weight::float8 from ratings where from_id=$1 and to_id=$2 order by created_at`, from.ID, to.ID)
		if err != nil {
			t.Fatal(err)
		}
		defer rows.Close()
		var out []float64
		for rows.Next() {
			var w float64
			if err := rows.Scan(&w); err != nil {
				t.Fatal(err)
			}
			out = append(out, w)
		}
		return out
	}
	fan, idol := coretest.NewUser(t, "RepeatFan"), coretest.NewUser(t, "RepeatIdol")
	for range repeatRatingFree + 1 {
		ratedCall(t, fan, idol, 5)
	}
	if w := weights(fan, idol); w[repeatRatingFree-1] != 1 || w[repeatRatingFree] != lowRaterWeight {
		t.Fatalf("repeat weights = %v", w)
	}

	target := coretest.NewUser(t, "PiledOn")
	var ring []coretest.User
	for i := range groupRatingLinks + 1 {
		ring = append(ring, coretest.NewUser(t, fmt.Sprintf("Ring%d", i)))
	}
	last := ring[len(ring)-1]
	for _, u := range ring[:len(ring)-1] {
		exec(t, `insert into faves(user_id, fave_id) values($1,$2)`, u.ID, last.ID)
		ratedCall(t, u, target, 1)
	}
	ratedCall(t, last, target, 1)
	if w := weights(last, target); w[0] != lowRaterWeight {
		t.Fatalf("circle weight = %v", w)
	}
	// A stranger giving the same rating still counts in full.
	stranger := coretest.NewUser(t, "HonestStranger")
	ratedCall(t, stranger, target, 1)
	if w := weights(stranger, target); w[0] != 1 {
		t.Fatalf("stranger weight = %v", w)
	}
}

// In-call chat disappears with the call unless the two are chat contacts (C4).
func TestCallChatIsKeptOnlyForChatContacts(t *testing.T) {
	a := coretest.App()
	talk := func(from, to coretest.User) {
		t.Helper()
		join := startCall(t, from, to, true)
		coretest.Must(t, coretest.Do(t, "POST", "/v1/calls/"+join.Call.ID+"/chat", from.Token, map[string]any{"text": "what was that song called"}), 204)
		coretest.Must(t, coretest.Do(t, "POST", "/v1/calls/"+join.Call.ID+"/chat", to.Token, map[string]any{"text": "sending you the name"}), 204)
		endCall(t, from, join.Call.ID)
		a.Wait()
	}
	kept := func(x, y coretest.User) int {
		return scalar[int](t, `select count(*)::int from messages where sender_id = any($1::uuid[]) and body in ('what was that song called', 'sending you the name')`,
			[]string{x.ID, y.ID})
	}

	stranger1, stranger2 := coretest.NewUser(t, "ChatStrangerA"), coretest.NewUser(t, "ChatStrangerB")
	talk(stranger1, stranger2)
	if n := kept(stranger1, stranger2); n != 0 {
		t.Fatalf("strangers' in-call chat was stored: %d", n)
	}

	friend1, friend2 := coretest.NewUser(t, "ChatFriendA"), coretest.NewUser(t, "ChatFriendB")
	conv := scalar[string](t, `insert into conversations(user_a, user_b, requested_by, status)
		values(least($1::uuid,$2::uuid), greatest($1::uuid,$2::uuid), $1::uuid, 'active') returning id::text`, friend1.ID, friend2.ID)
	talk(friend1, friend2)
	if n := kept(friend1, friend2); n != 2 {
		t.Fatalf("contacts' in-call chat kept = %d, want 2", n)
	}
	if !scalar[bool](t, `select last_message_id is not null from conversations where id=$1`, conv) {
		t.Fatal("conversation does not show the carried-over chat")
	}
	if n := scalar[int](t, `select coalesce(sum(unread),0)::int from conversation_state where conversation_id=$1`, conv); n != 0 {
		t.Fatalf("carried-over lines counted unread: %d", n)
	}
}

// The first request gets its own push; later ones are grouped into one
// replaceable push with the count (C2).
func TestFollowUpRequestPushesAreGrouped(t *testing.T) {
	a := coretest.App()
	a.Wait()
	old := a.Push
	defer func() { a.Push = old }()
	var mu sync.Mutex
	var got []map[string]string
	host := coretest.NewUser(t, "PushHost")
	a.Push = func(_ context.Context, userID, _, _ string, data map[string]string) {
		if userID == host.ID {
			mu.Lock()
			got = append(got, data)
			mu.Unlock()
		}
	}
	for i := range 3 {
		mustAsk(t, coretest.NewUser(t, fmt.Sprintf("PushAsker%d", i)), host)
		a.Wait()
	}
	mu.Lock()
	defer mu.Unlock()
	if len(got) != 3 || got[0]["requestId"] == "" || got[0]["count"] != "" || got[1]["count"] != "2" || got[2]["count"] != "3" || got[2]["requestId"] != "" {
		t.Fatalf("pushes = %v", got)
	}
	for _, d := range got {
		if d["collapseKey"] != pushGroupRequests {
			t.Fatalf("push without the group key: %v", d)
		}
	}
}

// "On hold" (C4): only the two people in an active call can say they took a
// phone call; nothing is stored, the other side is told over the socket.
func TestCallHold(t *testing.T) {
	a, b, c := coretest.NewUser(t, "HoldA"), coretest.NewUser(t, "HoldB"), coretest.NewUser(t, "HoldOutsider")
	join := startCall(t, a, b, false)
	path := "/v1/calls/" + join.Call.ID + "/hold"
	held := map[string]any{"held": true}
	// Not connected yet.
	if r := coretest.Do(t, "POST", path, a.Token, held); r.Status != 409 || r.ErrCode() != "call_not_active" {
		t.Fatalf("hold before the call is active: %d %s", r.Status, r.Body)
	}
	coretest.Must(t, coretest.Do(t, "POST", "/v1/calls/"+join.Call.ID+"/connected", a.Token, nil), 200)
	coretest.Must(t, coretest.Do(t, "POST", "/v1/calls/"+join.Call.ID+"/connected", b.Token, nil), 200)
	coretest.Must(t, coretest.Do(t, "POST", path, a.Token, held), 204)
	coretest.Must(t, coretest.Do(t, "POST", path, a.Token, map[string]any{"held": false}), 204)
	coretest.Must(t, coretest.Do(t, "POST", path, a.Token, map[string]any{}), 422)
	// Someone who is not in the call cannot touch it.
	if r := coretest.Do(t, "POST", path, c.Token, held); r.Status != 404 && r.Status != 403 {
		t.Fatalf("outsider: %d %s", r.Status, r.Body)
	}
	endCall(t, a, join.Call.ID)
	if r := coretest.Do(t, "POST", path, b.Token, held); r.Status != 409 {
		t.Fatalf("hold after the call ended: %d %s", r.Status, r.Body)
	}
}
