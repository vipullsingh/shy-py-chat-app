package talk

import (
	"context"
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// TalkRequest matches the TalkRequest object in docs/api.md. It never carries
// why a request closed: the requester only sees a neutral state.
type TalkRequest struct {
	ID            string         `json:"id"`
	From          core.UserBrief `json:"from"`
	To            core.UserBrief `json:"to"`
	Topic         *topicRef      `json:"topic"`
	Note          string         `json:"note"`
	Source        string         `json:"source"`
	Status        string         `json:"status"`
	FromIsFave    bool           `json:"fromIsFave"`
	FromLanguages []core.Lang    `json:"fromLanguages"`
	CreatedAt     time.Time      `json:"createdAt"`
	ExpiresAt     time.Time      `json:"expiresAt"`
	CallID        *string        `json:"callId"`
}

var requestSources = map[string]bool{"feed": true, "topic": true, "carousel": true, "profile": true, "chat": true, "wake": true}

// queryRequests runs the request select with the given tail (`where … order by …`).
// Requests whose sender or receiver is unavailable are left out.
func (s *service) queryRequests(ctx context.Context, q core.Querier, tail string, args ...any) ([]TalkRequest, error) {
	rows, err := q.Query(ctx, `select r.id, r.from_id, r.to_id, r.topic_id, tp.body, r.note, r.source, r.status, r.created_at, r.expires_at, r.call_id,
			exists(select 1 from faves f where f.user_id = r.to_id and f.fave_id = r.from_id), fu.languages
		from talk_requests r join users fu on fu.id = r.from_id left join topics tp on tp.id = r.topic_id `+tail, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	now := s.app.Now()
	var list []TalkRequest
	var people []string
	for rows.Next() {
		var t TalkRequest
		var topicID, topicText *string
		var langs []byte
		if err := rows.Scan(&t.ID, &t.From.ID, &t.To.ID, &topicID, &topicText, &t.Note, &t.Source, &t.Status, &t.CreatedAt, &t.ExpiresAt, &t.CallID,
			&t.FromIsFave, &langs); err != nil {
			return nil, err
		}
		if topicID != nil && topicText != nil {
			t.Topic = &topicRef{ID: *topicID, Text: *topicText}
		}
		t.FromLanguages = []core.Lang{}
		_ = json.Unmarshal(langs, &t.FromLanguages)
		if t.Status == "waiting" && !t.ExpiresAt.After(now) {
			t.Status = "expired" // the sweep has not reached it yet
		}
		list = append(list, t)
		people = append(people, t.From.ID, t.To.ID)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	rows.Close()
	briefs, err := s.app.Briefs(ctx, q, people)
	if err != nil {
		return nil, err
	}
	out := list[:0]
	for _, t := range list {
		from, ok1 := briefs[t.From.ID]
		to, ok2 := briefs[t.To.ID]
		if !ok1 || !ok2 {
			continue
		}
		t.From, t.To = from, to
		out = append(out, t)
	}
	return out, nil
}

// requestsChanged tells both people of each request about its new state
// (request.updated) and refreshes the receivers' badges. Safe to call with nil.
func (s *service) requestsChanged(ids []string) {
	if len(ids) == 0 {
		return
	}
	s.app.Go(func(ctx context.Context) {
		list, err := s.queryRequests(ctx, s.app.DB, `where r.id = any($1::uuid[])`, ids)
		if err != nil {
			return
		}
		badges := map[string]bool{}
		for _, t := range list {
			s.app.Hub.SendMany([]string{t.From.ID, t.To.ID}, "request.updated", t)
			badges[t.To.ID] = true
		}
		for id := range badges {
			s.app.SendBadges(ctx, id)
		}
	})
}

func (s *service) createRequest(w http.ResponseWriter, r *http.Request) error {
	ctx, me := r.Context(), uid(r)
	var in struct {
		ToUserID string  `json:"toUserId"`
		TopicID  *string `json:"topicId"`
		Note     string  `json:"note"`
		Source   string  `json:"source"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	lim := s.app.Cfg.Limits
	if in.Source == "" {
		in.Source = "profile"
	}
	if !requestSources[in.Source] {
		return httpx.Validation("source", "Unknown source.")
	}
	if !core.IsUUID(in.ToUserID) || in.ToUserID == me {
		return httpx.Validation("toUserId", "Choose someone to talk to.")
	}
	if in.TopicID != nil && !core.IsUUID(*in.TopicID) {
		return httpx.Validation("topicId", "Unknown topic.")
	}
	in.Note = strings.TrimSpace(in.Note)
	if in.Note != "" {
		if err := core.CheckText(in.Note, core.TextRule{Field: "note", Max: lim.RequestNoteMax}); err != nil {
			return err
		}
	}
	if err := s.app.Require(ctx, s.app.DB, me, "calls"); err != nil {
		return err
	}
	to := in.ToUserID
	if _, ok, err := s.app.Brief(ctx, s.app.DB, to); err != nil {
		return err
	} else if !ok {
		return httpx.ErrNotFound
	}
	if blocked, err := s.app.Blocked(ctx, s.app.DB, me, to); err != nil {
		return err
	} else if blocked {
		return httpx.ErrBlocked
	}
	if in.Source == "wake" {
		return s.answerWake(w, r, to, in.TopicID)
	}

	// The other person's choices: who may ask them, and whether they can take calls at all.
	privacy, err := s.app.Privacy(ctx, s.app.DB, to)
	if err != nil {
		return err
	}
	switch privacy.WhoCanTalk {
	case "none":
		return errRequestsOff
	case "faves":
		if fave, err := s.app.IsFave(ctx, s.app.DB, to, me); err != nil {
			return err
		} else if !fave {
			return errRequestsOff
		}
	}
	if err := s.app.Require(ctx, s.app.DB, to, "calls"); err != nil {
		if _, expected := err.(*httpx.Error); expected {
			return errRequestsOff
		}
		return err
	}
	if in.TopicID != nil {
		t, err := s.topicFor(ctx, s.app.DB, me, *in.TopicID)
		if err != nil {
			return err
		}
		if t.Author.ID != to {
			return httpx.Validation("topicId", "This topic belongs to someone else.")
		}
		if t.Status != "active" || !t.CallsAllowed {
			return errRequestsOff
		}
	}

	var id string
	existing := false
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		// Serialise this person's requests so the "3 waiting" rule cannot be raced.
		if _, err := tx.Exec(ctx, `select 1 from users where id = $1 for no key update`, me); err != nil {
			return err
		}
		// A double tap returns the request that is already waiting.
		err := tx.QueryRow(ctx, `select id from talk_requests where from_id = $1 and to_id = $2 and status = 'waiting' and expires_at > now()
			order by created_at desc limit 1`, me, to).Scan(&id)
		if err == nil {
			existing = true
			return nil
		}
		if !core.IsNoRows(err) {
			return err
		}
		// After a decline or no answer, the same person can be asked again in an hour.
		var retryAt *time.Time
		if err := tx.QueryRow(ctx, `select max(coalesce(closed_at, expires_at)) + make_interval(secs => $3) from talk_requests
			where from_id = $1 and to_id = $2 and (status in ('declined','expired') or (status = 'waiting' and expires_at <= now()))
			  and coalesce(closed_at, expires_at) > now() - make_interval(secs => $3)`, me, to, lim.ReaskAfterSec).Scan(&retryAt); err != nil {
			return err
		}
		if retryAt != nil {
			return httpx.ErrD(http.StatusConflict, "asked_recently", "You asked recently. Try again later.", map[string]any{"retryAt": retryAt.UTC()})
		}
		var waiting int
		if err := tx.QueryRow(ctx, `select count(*) from talk_requests where from_id = $1 and status = 'waiting' and expires_at > now()`, me).Scan(&waiting); err != nil {
			return err
		}
		if waiting >= lim.MaxWaitingRequests {
			return httpx.ErrD(http.StatusConflict, "too_many_waiting", "Wait for one of your requests to close first.", map[string]any{"limit": lim.MaxWaitingRequests})
		}
		busy, err := inCall(ctx, tx, me, to)
		if err != nil {
			return err
		}
		if busy[me] {
			return errAlreadyInCall
		}
		if busy[to] {
			return errUserBusy
		}
		// Free limits: 20 requests a day overall, 10 of them from the Carousel.
		if in.Source == "carousel" {
			if err := s.app.Use(ctx, tx, me, usageCarouselRequests, lim.FreeCarouselRequests, true, "You've used today's Carousel requests."); err != nil {
				return err
			}
			if err := s.countCard(ctx, tx, me); err != nil {
				return err
			}
		}
		if err := s.app.Use(ctx, tx, me, usageRequests, lim.FreeRequestsPerDay, true, "You've used today's talk requests."); err != nil {
			return err
		}
		return tx.QueryRow(ctx, `insert into talk_requests(from_id, to_id, topic_id, note, source, expires_at)
			values($1,$2,$3,$4,$5, now() + make_interval(secs => $6)) returning id`, me, to, in.TopicID, in.Note, in.Source, lim.RequestTTLSec).Scan(&id)
	})
	if err != nil {
		return err
	}
	list, err := s.queryRequests(ctx, s.app.DB, `where r.id = $1`, id)
	if err != nil {
		return err
	}
	if len(list) == 0 {
		return httpx.ErrNotFound
	}
	req := list[0]
	if existing {
		return httpx.OK(w, req)
	}

	if in.Source == "carousel" {
		s.app.Track(me, core.EventCardRequest, r)
	}
	// A request lasts two minutes: a timer closes it on time and the sweep covers restarts.
	time.AfterFunc(secs(lim.RequestTTLSec), func() { s.expireRequest(id) })
	s.app.Hub.Send(to, "request.incoming", req)
	s.app.Go(func(ctx context.Context) {
		s.app.SendBadges(ctx, to)
		// The first waiting request gets its own push. Later ones are grouped:
		// one push with the count, carrying the same collapse key, so the
		// device shows a single notification that is replaced, not a stack.
		var waiting int
		if err := s.app.DB.QueryRow(ctx, `select count(*) from talk_requests where to_id = $1 and status = 'waiting' and expires_at > now()`, to).Scan(&waiting); err != nil || waiting < 1 {
			return
		}
		data := map[string]string{"kind": "talk_request", "collapseKey": pushGroupRequests}
		body := req.From.Nickname + " wants to talk"
		hindi := s.app.UserLanguage(ctx, to) == "hi"
		if hindi {
			body = req.From.Nickname + " आपसे बात करना चाहते हैं"
		}
		if waiting == 1 {
			data["requestId"] = id
		} else {
			data["count"] = strconv.Itoa(waiting)
			body = strconv.Itoa(waiting) + " people want to talk"
			if hindi {
				body = strconv.Itoa(waiting) + " लोग आपसे बात करना चाहते हैं"
			}
		}
		s.app.PushIfAllowed(ctx, to, "talkRequests", "ShyPy", body, data)
	})
	return httpx.OK(w, req)
}

// pushGroupRequests is the collapse key shared by talk-request pushes.
const pushGroupRequests = "talk_requests"

const (
	usageRequests         = "talk_requests"
	usageCarouselRequests = "carousel_requests"
	usageCarouselCards    = "carousel_cards"
	usageTopics           = "topics"
)

// inCall reports which of the given users are in a call that has not ended.
func inCall(ctx context.Context, q core.Querier, users ...string) (map[string]bool, error) {
	rows, err := q.Query(ctx, `select user_a::text, user_b::text from calls
		where status <> 'ended' and (user_a = any($1::uuid[]) or user_b = any($1::uuid[]))`, users)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	busy := map[string]bool{}
	for rows.Next() {
		var a, b string
		if err := rows.Scan(&a, &b); err != nil {
			return nil, err
		}
		busy[a], busy[b] = true, true
	}
	return busy, rows.Err()
}

func (s *service) listRequests(w http.ResponseWriter, r *http.Request) error {
	ctx, me := r.Context(), uid(r)
	box := r.URL.Query().Get("box")
	if box == "" {
		box = "incoming"
	}
	var tail string
	switch box {
	case "incoming":
		// Newest on top, with Faves pinned first (PRD C2).
		tail = `where r.to_id = $1 and r.status = 'waiting' and r.expires_at > now() and ` + core.NotBlockedSQL("r.from_id", "$1") + `
			order by exists(select 1 from faves f where f.user_id = $1 and f.fave_id = r.from_id) desc, r.created_at desc, r.id`
	case "outgoing":
		tail = `where r.from_id = $1 and r.status = 'waiting' and r.expires_at > now() order by r.created_at desc, r.id`
	default:
		return httpx.Validation("box", "Use incoming or outgoing.")
	}
	items, err := s.queryRequests(ctx, s.app.DB, tail, me)
	if err != nil {
		return err
	}
	return httpx.OK(w, httpx.NewList(items, ""))
}

// closeOwnRequest moves a waiting request to a final state on behalf of one side.
func (s *service) closeOwnRequest(w http.ResponseWriter, r *http.Request, sideCol, status string) error {
	ctx, me := r.Context(), uid(r)
	id, err := core.PathID(r, "id")
	if err != nil {
		return err
	}
	var owner string
	err = s.app.DB.QueryRow(ctx, `select `+sideCol+`::text from talk_requests where id = $1`, id).Scan(&owner)
	if core.IsNoRows(err) || (err == nil && owner != me) {
		return httpx.ErrNotFound
	}
	if err != nil {
		return err
	}
	// Guarded: a request that already reached a final state never changes.
	tag, err := s.app.DB.Exec(ctx, `update talk_requests set status = $2, closed_at = now() where id = $1 and status = 'waiting'`, id, status)
	if err != nil {
		return err
	}
	if tag.RowsAffected() > 0 {
		s.requestsChanged([]string{id})
	}
	return httpx.NoContent(w)
}

// skipRequest declines quietly: the requester sees the request close, never a reason.
func (s *service) skipRequest(w http.ResponseWriter, r *http.Request) error {
	return s.closeOwnRequest(w, r, "to_id", "declined")
}

func (s *service) cancelRequest(w http.ResponseWriter, r *http.Request) error {
	return s.closeOwnRequest(w, r, "from_id", "cancelled")
}

// expireRequest is the timer path; sweepRequests is the restart-safe path.
func (s *service) expireRequest(id string) {
	if s.ctx.Err() != nil {
		return
	}
	s.app.Go(func(ctx context.Context) {
		tag, err := s.app.DB.Exec(ctx, `update talk_requests set status = 'expired', closed_at = now() where id = $1 and status = 'waiting'`, id)
		if err == nil && tag.RowsAffected() > 0 {
			s.requestsChanged([]string{id})
			s.trackExpired(ctx, []string{id})
		}
	})
}

func (s *service) sweepRequests(ctx context.Context) error {
	ids, err := collect(ctx, s.app.DB, `update talk_requests set status = 'expired', closed_at = now()
		where status = 'waiting' and expires_at <= now() returning id`)
	if err != nil {
		return err
	}
	s.requestsChanged(ids)
	s.trackExpired(ctx, ids)
	return nil
}

// trackExpired records request_expire for the people whose requests ran out.
func (s *service) trackExpired(ctx context.Context, ids []string) {
	if len(ids) == 0 {
		return
	}
	senders, err := collect(ctx, s.app.DB, `select from_id::text from talk_requests where id = any($1::uuid[])`, ids)
	if err != nil {
		return
	}
	for _, u := range senders {
		s.app.Track(u, core.EventRequestExpire, nil)
	}
}

// acceptRequest is the one atomic step of the product: it locks both people,
// closes the request, checks neither is in a call, creates the call and
// cancels every other waiting request of both — all in one transaction, so a
// second acceptance fails cleanly and nobody lands in two calls.
func (s *service) acceptRequest(w http.ResponseWriter, r *http.Request) error {
	ctx, me := r.Context(), uid(r)
	id, err := core.PathID(r, "id")
	if err != nil {
		return err
	}
	if err := s.app.Require(ctx, s.app.DB, me, "calls"); err != nil {
		return err
	}
	var from, to string
	var topicID *string
	err = s.app.DB.QueryRow(ctx, `select from_id, to_id, topic_id from talk_requests where id = $1`, id).Scan(&from, &to, &topicID)
	if core.IsNoRows(err) || (err == nil && to != me) {
		return httpx.ErrNotFound
	}
	if err != nil {
		return err
	}

	var call callRow
	var cancelled []string
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		if err := lockUsers(ctx, tx, from, to); err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `update talk_requests set status = 'accepted', closed_at = now()
			where id = $1 and status = 'waiting' and expires_at > now()`, id)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return errRequestClosed
		}
		if blocked, err := s.app.Blocked(ctx, tx, from, to); err != nil {
			return err
		} else if blocked {
			return errRequestClosed
		}
		if call, err = s.startCall(ctx, tx, from, to, topicID, false); err != nil {
			if err == errPeerBusy {
				return errAlreadyInCall
			}
			return err
		}
		if _, err := tx.Exec(ctx, `update talk_requests set call_id = $2 where id = $1`, id, call.ID); err != nil {
			return err
		}
		// The first acceptance cancels the other requests of both people.
		cancelled, err = collect(ctx, tx, `update talk_requests set status = 'cancelled', closed_at = now()
			where status = 'waiting' and id <> $1 and (from_id in ($2,$3) or to_id in ($2,$3)) returning id`, id, from, to)
		return err
	})
	if err != nil {
		return err
	}

	s.callStarted(call)
	s.requestsChanged(append(cancelled, id))
	s.callChanged(call)
	join, err := s.callJoin(ctx, call, me)
	if err != nil {
		return err
	}
	return httpx.OK(w, join)
}

// answerWake handles a request with source "wake": the first available person
// who answers a due "Wake me up" topic calls the author straight away — the
// author asked for this ring when they scheduled it.
func (s *service) answerWake(w http.ResponseWriter, r *http.Request, author string, topicID *string) error {
	ctx, me := r.Context(), uid(r)
	if topicID == nil {
		return httpx.Validation("topicId", "Choose the wake-up topic.")
	}
	if _, err := s.topicFor(ctx, s.app.DB, me, *topicID); err != nil {
		return err
	}
	var call callRow
	var id string
	err := s.app.Tx(ctx, func(tx pgx.Tx) error {
		if err := lockUsers(ctx, tx, me, author); err != nil {
			return err
		}
		var open bool
		err := tx.QueryRow(ctx, `select `+wakeOpenSQL+` from topics t where t.id = $1 and t.author_id = $2 for update`, *topicID, author).Scan(&open)
		if core.IsNoRows(err) {
			return httpx.ErrNotFound
		}
		if err != nil {
			return err
		}
		if !open {
			return errRequestClosed
		}
		if call, err = s.startCall(ctx, tx, me, author, topicID, false); err != nil {
			if err == errPeerBusy {
				return errUserBusy
			}
			return err
		}
		if _, err := tx.Exec(ctx, `update topics set wake_call_id = $2 where id = $1`, *topicID, call.ID); err != nil {
			return err
		}
		return tx.QueryRow(ctx, `insert into talk_requests(from_id, to_id, topic_id, source, status, call_id, expires_at, closed_at)
			values($1,$2,$3,'wake','accepted',$4, now(), now()) returning id`, me, author, *topicID, call.ID).Scan(&id)
	})
	if err != nil {
		return err
	}
	s.callStarted(call)
	s.ringPeer(call, author, "Your wake-up call is here")
	list, err := s.queryRequests(ctx, s.app.DB, `where r.id = $1`, id)
	if err != nil {
		return err
	}
	if len(list) == 0 {
		return httpx.ErrNotFound
	}
	return httpx.OK(w, list[0])
}
