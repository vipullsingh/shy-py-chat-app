package safety

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// reasonPriority maps the nine R1 reasons to the review deadline (PRD §10 "Priority"):
// 1 = child safety, threats, sexual content, impersonation (within 1 hour);
// 2 = harassment/hate and other content that may be unlawful or urgent (within 12 hours);
// 3 = everything else (within 48 hours).
var reasonPriority = map[string]int{
	"underage": 1, "sexual": 1, "threat": 1, "impersonation": 1,
	"harassment": 2, "self_harm": 2, "personal_data": 2,
	"scam": 3, "other": 3,
}

// skipsClubQueue: these go straight to ShyPy moderators, never to club leaders.
var skipsClubQueue = map[string]bool{"sexual": true, "threat": true, "underage": true}

var priorityHours = map[int]int{1: 1, 2: 12, 3: 48}

func dueAt(created time.Time, priority int) time.Time {
	h, ok := priorityHours[priority]
	if !ok {
		h = priorityHours[3]
	}
	return created.Add(time.Duration(h) * time.Hour).UTC()
}

type supportService struct {
	Name  string `json:"name"`
	Phone string `json:"phone"`
}

// supportServices are shown after a self-harm report (R1).
// IMPORTANT: these numbers must be verified before each release (PRD R1:
// "Indian support services, with numbers checked before each release").
var supportServices = []supportService{
	{"Tele-MANAS (Govt. of India, 24x7)", "14416"},
	{"KIRAN Mental Health Helpline (24x7)", "1800-599-0019"},
	{"iCall (TISS)", "9152987821"},
}

type reportReq struct {
	Target struct {
		Type string `json:"type"`
		ID   string `json:"id"`
	} `json:"target"`
	Reason    string `json:"reason"`
	Details   string `json:"details"`
	AlsoBlock bool   `json:"alsoBlock"`
}

// target is what a report points at, resolved from the database.
type target struct {
	UserID      *string        // the person responsible for the content
	ClubID      *string        // set for club content
	ClubContent bool           // true when club leaders may handle it first
	Evidence    map[string]any // snapshot kept with the report
}

func (s *service) postReport(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	uid := httpx.UserID(ctx)
	var in reportReq
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	id, tg, err := s.createReport(ctx, uid, in)
	if err != nil {
		return err
	}
	if in.AlsoBlock && tg.UserID != nil && *tg.UserID != uid {
		if err := s.block(ctx, uid, *tg.UserID); err != nil {
			return err
		}
	}
	out := map[string]any{"id": id}
	if in.Reason == "self_harm" {
		out["supportServices"] = supportServices
	}
	return httpx.OK(w, out)
}

// createReport validates and stores a report. A second report by the same
// person on the same target inside 24 hours is merged into the first.
// The reported person is never told who reported (nothing here notifies them).
func (s *service) createReport(ctx context.Context, reporter string, in reportReq) (string, target, error) {
	prio, ok := reasonPriority[in.Reason]
	if !ok {
		return "", target{}, httpx.Validation("reason", "Choose a reason.")
	}
	details := strings.TrimSpace(in.Details)
	if utf8.RuneCountInString(details) > reportDetailsMax {
		return "", target{}, httpx.Validation("details", "Too long.")
	}
	if !core.IsUUID(in.Target.ID) {
		return "", target{}, httpx.ErrNotFound
	}
	var id string
	var tg target
	err := s.app.Tx(ctx, func(tx pgx.Tx) error {
		var err error
		if tg, err = s.resolveTarget(ctx, tx, reporter, in.Target.Type, in.Target.ID); err != nil {
			return err
		}
		if tg.UserID != nil && *tg.UserID == reporter {
			return httpx.Validation("target", "You can't report yourself.")
		}
		// Serialise double taps so the merge check below cannot race.
		if _, err = tx.Exec(ctx, `select pg_advisory_xact_lock(hashtextextended($1, 0))`, "report:"+reporter+":"+in.Target.Type+":"+in.Target.ID); err != nil {
			return err
		}
		err = tx.QueryRow(ctx, `update reports set
				reason = case when $4 < priority then $5 else reason end,
				priority = least(priority, $4),
				details = case when $6 = '' or position($6 in details) > 0 then details when details = '' then $6 else left(details || E'\n' || $6, $7) end,
				club_status = case when $8 then null else club_status end
			where id = (select id from reports where reporter_id=$1 and target_type=$2 and target_id=$3 and status='open'
				and created_at > now() - make_interval(hours => $9) order by created_at desc limit 1)
			returning id`, reporter, in.Target.Type, in.Target.ID, prio, in.Reason, details, reportDetailsMax*2, skipsClubQueue[in.Reason], reportMergeHours).Scan(&id)
		if err == nil {
			return nil // merged
		}
		if !core.IsNoRows(err) {
			return err
		}
		var clubStatus *string
		if tg.ClubContent && tg.ClubID != nil && !skipsClubQueue[in.Reason] {
			open := "open"
			clubStatus = &open
		}
		if tg.Evidence == nil {
			tg.Evidence = map[string]any{}
		}
		if err = tx.QueryRow(ctx, `insert into reports(reporter_id, target_type, target_id, target_user_id, club_id, reason, details, evidence, priority, club_status)
			values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id`,
			reporter, in.Target.Type, in.Target.ID, tg.UserID, tg.ClubID, in.Reason, details, tg.Evidence, prio, clubStatus).Scan(&id); err != nil {
			return err
		}
		return s.raiseIfManyGoodReporters(ctx, tx, in.Target.Type, in.Target.ID)
	})
	return id, tg, err
}

// raiseIfManyGoodReporters is the only automatic signal: when several distinct
// reporters whose past reports were mostly upheld report one target inside 24
// hours, the open cases move to priority 1 so a person looks soon. Nobody is
// restricted automatically, and reporters without a track record do not count,
// so a group reporting together cannot push anything through by numbers.
func (s *service) raiseIfManyGoodReporters(ctx context.Context, q core.Querier, targetType, targetID string) error {
	_, err := q.Exec(ctx, `update reports set priority = 1
		where status='open' and priority > 1 and target_type=$1 and target_id=$2
		  and (select count(distinct r.reporter_id) from reports r
		       where r.target_type=$1 and r.target_id=$2 and r.reporter_id is not null
		         and r.created_at > now() - make_interval(hours => $3)
		         and (select count(*) filter (where p.status='actioned') >= 1
		                 and count(*) filter (where p.status='actioned') >= count(*) filter (where p.status='dismissed')
		              from reports p where p.reporter_id = r.reporter_id)) >= $4`,
		targetType, targetID, reportMergeHours, brigadeReporters)
	return err
}

// resolveTarget finds who and which club a report is about, and snapshots the evidence.
func (s *service) resolveTarget(ctx context.Context, q core.Querier, reporter, typ, id string) (target, error) {
	var t target
	var err error
	notFound := func(err error) (target, error) {
		if core.IsNoRows(err) {
			return target{}, httpx.ErrNotFound
		}
		return target{}, err
	}
	switch typ {
	case "profile":
		var uid string
		if err = q.QueryRow(ctx, `select id from users where id=$1`, id).Scan(&uid); err != nil {
			return notFound(err)
		}
		t.UserID = &uid
	case "photo":
		var uid, url string
		err = q.QueryRow(ctx, `select user_id, url from photos where id=$1`, id).Scan(&uid, &url)
		if core.IsNoRows(err) {
			// The profile picture is reported with the owner's user id.
			var avatar *string
			if err = q.QueryRow(ctx, `select id, avatar_url from users where id=$1`, id).Scan(&uid, &avatar); err != nil {
				return notFound(err)
			}
			t.Evidence = map[string]any{"avatar": true, "url": avatar}
		} else if err != nil {
			return target{}, err
		} else {
			t.Evidence = map[string]any{"url": url}
		}
		t.UserID = &uid
	case "topic":
		var body string
		if err = q.QueryRow(ctx, `select author_id, club_id, body from topics where id=$1`, id).Scan(&t.UserID, &t.ClubID, &body); err != nil {
			return notFound(err)
		}
		t.Evidence, t.ClubContent = map[string]any{"text": body}, t.ClubID != nil
	case "comment":
		var body, topicID string
		if err = q.QueryRow(ctx, `select c.author_id, t.club_id, c.body, c.topic_id from comments c join topics t on t.id = c.topic_id where c.id=$1`, id).
			Scan(&t.UserID, &t.ClubID, &body, &topicID); err != nil {
			return notFound(err)
		}
		t.Evidence, t.ClubContent = map[string]any{"text": body, "topicId": topicID}, t.ClubID != nil
	case "message":
		var sender *string
		var conv, a, b string
		if err = q.QueryRow(ctx, `select m.sender_id, m.conversation_id, c.user_a, c.user_b from messages m
			join conversations c on c.id = m.conversation_id where m.id=$1`, id).Scan(&sender, &conv, &a, &b); err != nil {
			return notFound(err)
		}
		if reporter != a && reporter != b {
			return target{}, httpx.ErrNotFound // only the people in a chat can report it
		}
		other := a
		if reporter == a {
			other = b
		}
		if sender == nil || *sender == reporter {
			sender = &other
		}
		t.UserID = sender
		msgs, err := s.lastMessages(ctx, q, conv)
		if err != nil {
			return target{}, err
		}
		t.Evidence = map[string]any{"conversationId": conv, "reportedMessageId": id, "messages": msgs}
	case "call":
		var a, b, kind string
		var created time.Time
		var connected, ended *time.Time
		if err = q.QueryRow(ctx, `select user_a, user_b, type, created_at, connected_at, ended_at from calls where id=$1`, id).
			Scan(&a, &b, &kind, &created, &connected, &ended); err != nil {
			return notFound(err)
		}
		if reporter != a && reporter != b {
			return target{}, httpx.ErrNotFound
		}
		over := created
		if ended != nil {
			over = *ended
		}
		if days := s.app.Cfg.Limits.CallReportDays; s.app.Now().Sub(over) > time.Duration(days)*24*time.Hour {
			return target{}, httpx.Conflict("report_window_closed", fmt.Sprintf("Calls can be reported for %d days.", days))
		}
		other := a
		if reporter == a {
			other = b
		}
		t.UserID = &other
		t.Evidence = map[string]any{"callType": kind, "createdAt": created.UTC(), "connectedAt": connected, "endedAt": ended}
	case "club":
		var name string
		if err = q.QueryRow(ctx, `select leader_id, name from clubs where id=$1`, id).Scan(&t.UserID, &name); err != nil {
			return notFound(err)
		}
		t.ClubID, t.Evidence = &id, map[string]any{"name": name}
	case "room":
		var title string
		if err = q.QueryRow(ctx, `select club_id, started_by, title from rooms where id=$1`, id).Scan(&t.ClubID, &t.UserID, &title); err != nil {
			return notFound(err)
		}
		t.Evidence, t.ClubContent = map[string]any{"title": title}, true
	case "gift_note":
		var to, note, giftID string
		if err = q.QueryRow(ctx, `select from_id, to_id, note, gift_id from user_gifts where id=$1`, id).Scan(&t.UserID, &to, &note, &giftID); err != nil {
			return notFound(err)
		}
		if to != reporter {
			return target{}, httpx.ErrNotFound
		}
		t.Evidence = map[string]any{"note": note, "giftId": giftID}
	case "club_message":
		var kind string
		var body, media *string
		var created time.Time
		if err = q.QueryRow(ctx, `select author_id, club_id, kind, body, media_url, created_at from club_messages where id=$1`, id).
			Scan(&t.UserID, &t.ClubID, &kind, &body, &media, &created); err != nil {
			return notFound(err)
		}
		t.ClubContent = true
		t.Evidence = map[string]any{"message": map[string]any{"id": id, "authorId": t.UserID, "kind": kind, "text": body, "mediaUrl": media, "createdAt": created.UTC()}}
	default:
		return target{}, httpx.Validation("target", "This can't be reported.")
	}
	return t, nil
}

// lastMessages snapshots the last 20 messages of a conversation, oldest first.
func (s *service) lastMessages(ctx context.Context, q core.Querier, conversationID string) ([]map[string]any, error) {
	rows, err := q.Query(ctx, `select id, sender_id::text, kind, body, media_url, status, created_at from messages
		where conversation_id=$1 order by created_at desc, id desc limit $2`, conversationID, evidenceMessages)
	if err != nil {
		return nil, err
	}
	msgs, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (map[string]any, error) {
		var id, kind, status string
		var sender, body, media *string
		var created time.Time
		err := row.Scan(&id, &sender, &kind, &body, &media, &status, &created)
		return map[string]any{"id": id, "senderId": sender, "kind": kind, "text": body, "mediaUrl": media, "status": status, "createdAt": created.UTC()}, err
	})
	if err != nil {
		return nil, err
	}
	for i, j := 0, len(msgs)-1; i < j; i, j = i+1, j-1 {
		msgs[i], msgs[j] = msgs[j], msgs[i]
	}
	return msgs, nil
}
