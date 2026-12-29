package talk

import (
	"context"
	"errors"
	"net/http"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// Call matches the Call object in docs/api.md, from one participant's point of view.
type Call struct {
	ID                string          `json:"id"`
	Type              string          `json:"type"`
	Peer              *core.UserBrief `json:"peer"` // null → "Unavailable user"
	Topic             *topicRef       `json:"topic"`
	Status            string          `json:"status"`
	StartedAt         *time.Time      `json:"startedAt"`
	EndedAt           *time.Time      `json:"endedAt"`
	DurationSec       int             `json:"durationSec"`
	EndReason         *string         `json:"endReason"`
	FirstCallWithPeer bool            `json:"firstCallWithPeer"`
	PeerIsFave        bool            `json:"peerIsFave"`
	RatedByMe         bool            `json:"ratedByMe"`
}

// CallJoin is a call plus the media token to join it.
type CallJoin struct {
	Call  Call       `json:"call"`
	Media core.Media `json:"media"`
}

// callRow is a row of the calls table.
type callRow struct {
	ID          string
	Video       bool
	A, B        string // A asked or rang, B accepted or was rung
	TopicID     *string
	TopicText   *string
	Status      string
	Room        string
	FirstCall   bool
	CreatedAt   time.Time
	ConnectedAt *time.Time
	EndedAt     *time.Time
	EndedBy     *string
	EndReason   *string
}

const callCols = `c.id, c.video, c.user_a, c.user_b, c.topic_id, c.topic_text, c.status, c.room, c.first_call,
	c.created_at, c.connected_at, c.ended_at, c.ended_by::text, c.end_reason`

func scanCall(row pgx.Row) (callRow, error) {
	var c callRow
	err := row.Scan(&c.ID, &c.Video, &c.A, &c.B, &c.TopicID, &c.TopicText, &c.Status, &c.Room, &c.FirstCall,
		&c.CreatedAt, &c.ConnectedAt, &c.EndedAt, &c.EndedBy, &c.EndReason)
	return c, err
}

func queryCalls(ctx context.Context, q core.Querier, tail string, args ...any) ([]callRow, error) {
	rows, err := q.Query(ctx, `select `+callCols+` from calls c `+tail, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []callRow
	for rows.Next() {
		c, err := scanCall(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

func (c callRow) has(user string) bool { return c.A == user || c.B == user }

func (c callRow) peerOf(user string) string {
	if c.A == user {
		return c.B
	}
	return c.A
}

// errPeerBusy is startCall's internal signal that the other person is in a
// call; each caller turns it into the error its endpoint promises.
var errPeerBusy = errors.New("peer is in another call")

// lockUsers takes row locks on both people in a fixed order, so two
// transactions that involve the same person queue up instead of deadlocking.
// "No key update" is enough to serialise and does not block unrelated inserts
// that merely reference the user.
func lockUsers(ctx context.Context, tx pgx.Tx, x, y string) error {
	ids := []string{x, y}
	sort.Strings(ids)
	_, err := tx.Exec(ctx, `select 1 from users where id = any($1::uuid[]) order by id for no key update`, ids)
	return err
}

// startCall creates a call between caller and callee inside tx. Both user rows
// must already be locked with lockUsers. It fails with errAlreadyInCall when
// the caller of the endpoint is busy and errPeerBusy when the other person is.
func (s *service) startCall(ctx context.Context, tx pgx.Tx, caller, callee string, topicID *string, video bool) (callRow, error) {
	me := httpx.UserID(ctx)
	busy, err := inCall(ctx, tx, caller, callee)
	if err != nil {
		return callRow{}, err
	}
	if busy[me] {
		return callRow{}, errAlreadyInCall
	}
	if busy[caller] || busy[callee] {
		return callRow{}, errPeerBusy
	}
	id := uuid.NewString()
	typ := "voice"
	if video {
		typ = "video"
	}
	row := tx.QueryRow(ctx, `insert into calls as c (id, type, user_a, user_b, topic_id, topic_text, room, video, first_call)
		values($1, $2, $3, $4, $5, (select body from topics where id = $5), $6, $7,
			not exists(select 1 from calls p where p.connected_at is not null
				and ((p.user_a = $3 and p.user_b = $4) or (p.user_a = $4 and p.user_b = $3))))
		returning `+callCols, id, typ, caller, callee, topicID, "call_"+id, video)
	return scanCall(row)
}

// ---------- views ----------

// callViews renders calls for one viewer, loading peers, Faves and ratings in batches.
func (s *service) callViews(ctx context.Context, rows []callRow, viewerID string) ([]Call, error) {
	if len(rows) == 0 {
		return []Call{}, nil
	}
	peers := make([]string, 0, len(rows))
	ids := make([]string, 0, len(rows))
	for _, c := range rows {
		peers = append(peers, c.peerOf(viewerID))
		ids = append(ids, c.ID)
	}
	briefs, err := s.app.Briefs(ctx, s.app.DB, peers)
	if err != nil {
		return nil, err
	}
	set := func(sql string, arg any) (map[string]bool, error) {
		list, err := collect(ctx, s.app.DB, sql, viewerID, arg)
		m := make(map[string]bool, len(list))
		for _, v := range list {
			m[v] = true
		}
		return m, err
	}
	blocked, err := set(`select blocked_id::text from blocks where user_id = $1 and blocked_id = any($2::uuid[])
		union select user_id::text from blocks where blocked_id = $1 and user_id = any($2::uuid[])`, peers)
	if err != nil {
		return nil, err
	}
	faves, err := set(`select fave_id::text from faves where user_id = $1 and fave_id = any($2::uuid[])`, peers)
	if err != nil {
		return nil, err
	}
	rated, err := set(`select call_id::text from ratings where from_id = $1 and call_id = any($2::uuid[])`, ids)
	if err != nil {
		return nil, err
	}
	now := s.app.Now()
	out := make([]Call, 0, len(rows))
	for _, c := range rows {
		peer := c.peerOf(viewerID)
		v := Call{ID: c.ID, Type: "voice", Status: c.Status, StartedAt: c.ConnectedAt, EndedAt: c.EndedAt,
			FirstCallWithPeer: c.FirstCall, PeerIsFave: faves[peer], RatedByMe: rated[c.ID]}
		if c.Video {
			v.Type = "video"
		}
		if !blocked[peer] {
			v.Peer = core.BriefPtr(briefs, peer)
		}
		if c.TopicID != nil && c.TopicText != nil {
			v.Topic = &topicRef{ID: *c.TopicID, Text: *c.TopicText}
		}
		if c.ConnectedAt != nil {
			end := now
			if c.EndedAt != nil {
				end = *c.EndedAt
			}
			v.DurationSec = max(int(end.Sub(*c.ConnectedAt).Seconds()), 0)
		}
		if c.EndReason != nil {
			reason := *c.EndReason
			// "hangup" is told from each side: the one who did not hang up sees peer_hangup.
			if reason == "hangup" && (c.EndedBy == nil || *c.EndedBy != viewerID) {
				reason = "peer_hangup"
			}
			// A block is known only to the person who blocked (PRD R2): to the other it is an ordinary hang-up.
			if reason == "blocked" && (c.EndedBy == nil || *c.EndedBy != viewerID) {
				reason = "peer_hangup"
			}
			v.EndReason = &reason
		}
		out = append(out, v)
	}
	return out, nil
}

func (s *service) callView(ctx context.Context, c callRow, viewerID string) (Call, error) {
	list, err := s.callViews(ctx, []callRow{c}, viewerID)
	if err != nil {
		return Call{}, err
	}
	return list[0], nil
}

// callJoin renders the call and issues a media token for one participant.
func (s *service) callJoin(ctx context.Context, c callRow, userID string) (CallJoin, error) {
	view, err := s.callView(ctx, c, userID)
	if err != nil {
		return CallJoin{}, err
	}
	media, err := s.app.MediaToken(c.Room, userID, s.nickname(ctx, userID), true, mediaTokenTTL)
	if err != nil {
		return CallJoin{}, err
	}
	return CallJoin{Call: view, Media: media}, nil
}

// callChanged sends call.updated to both people, each with their own view.
func (s *service) callChanged(c callRow) {
	s.app.Go(func(ctx context.Context) {
		for _, u := range []string{c.A, c.B} {
			if !s.app.Hub.Online(u) {
				continue
			}
			if v, err := s.callView(ctx, c, u); err == nil {
				s.app.Hub.Send(u, "call.updated", v)
			}
		}
	})
}

// ringPeer sends call.ringing to the person being called (Faves ring, Wake me up)
// and a push when their app is closed.
func (s *service) ringPeer(c callRow, callee, pushText string) {
	s.app.Go(func(ctx context.Context) {
		if v, err := s.callView(ctx, c, callee); err == nil {
			s.app.Hub.Send(callee, "call.ringing", map[string]any{"call": v})
		}
		s.app.PushIfAllowed(ctx, callee, "", "ShyPy", pushText, map[string]string{"kind": "call", "callId": c.ID})
	})
}

// participantCall loads a call the user takes part in, or 404.
func (s *service) participantCall(ctx context.Context, q core.Querier, r *http.Request) (callRow, error) {
	id, err := core.PathID(r, "id")
	if err != nil {
		return callRow{}, err
	}
	c, err := scanCall(q.QueryRow(ctx, `select `+callCols+` from calls c where c.id = $1`, id))
	if core.IsNoRows(err) || (err == nil && !c.has(uid(r))) {
		return callRow{}, httpx.ErrNotFound
	}
	return c, err
}

// ---------- handlers ----------

func (s *service) getCall(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	c, err := s.participantCall(ctx, s.app.DB, r)
	if err != nil {
		return err
	}
	v, err := s.callView(ctx, c, uid(r))
	if err != nil {
		return err
	}
	return httpx.OK(w, v)
}

func (s *service) joinCall(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	c, err := s.participantCall(ctx, s.app.DB, r)
	if err != nil {
		return err
	}
	if c.Status == "ended" {
		return errCallEnded
	}
	join, err := s.callJoin(ctx, c, uid(r))
	if err != nil {
		return err
	}
	return httpx.OK(w, join)
}

// ring starts a call directly, without a talk request. Only people who chose
// "Faves can ring me" can be rung, and only by someone in their Faves.
func (s *service) ring(w http.ResponseWriter, r *http.Request) error {
	ctx, me := r.Context(), uid(r)
	var in struct {
		UserID string `json:"userId"`
		Type   string `json:"type"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if !core.IsUUID(in.UserID) || in.UserID == me {
		return httpx.Validation("userId", "Choose someone to call.")
	}
	if in.Type != "" && in.Type != "voice" && in.Type != "video" {
		return httpx.Validation("type", "Use voice or video.")
	}
	if err := s.app.Require(ctx, s.app.DB, me, "calls"); err != nil {
		return err
	}
	to := in.UserID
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
	notAllowed := httpx.Conflict("ring_not_allowed", "Send a talk request instead.")
	privacy, err := s.app.Privacy(ctx, s.app.DB, to)
	if err != nil {
		return err
	}
	if privacy.WhoCanRing != "faves" {
		return notAllowed
	}
	if fave, err := s.app.IsFave(ctx, s.app.DB, to, me); err != nil {
		return err
	} else if !fave {
		return notAllowed
	}
	if s.app.Require(ctx, s.app.DB, to, "calls") != nil {
		return notAllowed
	}
	// A call may start on video only between people who already chat with each other.
	video := false
	if in.Type == "video" && s.app.Cfg.Features.Video {
		if video, err = s.areContacts(ctx, me, to); err != nil {
			return err
		}
	}
	var call callRow
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		if err := lockUsers(ctx, tx, me, to); err != nil {
			return err
		}
		var err error
		if call, err = s.startCall(ctx, tx, me, to, nil, video); err == errPeerBusy {
			return errUserBusy
		}
		return err
	})
	if err != nil {
		return err
	}
	s.callStarted(call)
	s.ringPeer(call, to, s.nickname(ctx, me)+" is calling")
	join, err := s.callJoin(ctx, call, me)
	if err != nil {
		return err
	}
	return httpx.OK(w, join)
}

// areContacts reports whether two people have an open private chat.
func (s *service) areContacts(ctx context.Context, x, y string) (bool, error) {
	var ok bool
	err := s.app.DB.QueryRow(ctx, `select exists(select 1 from conversations where status = 'active'
		and ((user_a = $1 and user_b = $2) or (user_a = $2 and user_b = $1)))`, x, y).Scan(&ok)
	return ok, err
}

// callConnected marks the call active; the first report sets the start time.
func (s *service) callConnected(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	c, err := s.participantCall(ctx, s.app.DB, r)
	if err != nil {
		return err
	}
	if c.Status == "ended" {
		return errCallEnded
	}
	if c.Status == "connecting" {
		up, err := scanCall(s.app.DB.QueryRow(ctx, `update calls c set status = 'active', connected_at = coalesce(c.connected_at, now())
			where c.id = $1 and c.status = 'connecting' returning `+callCols, c.ID))
		switch {
		case err == nil:
			c = up
			s.callChanged(c)
		case core.IsNoRows(err):
			// The other side got there first, or the call just ended: report what is true now.
			if c, err = scanCall(s.app.DB.QueryRow(ctx, `select `+callCols+` from calls c where c.id = $1`, c.ID)); err != nil {
				return err
			}
			if c.Status == "ended" {
				return errCallEnded
			}
		default:
			return err
		}
	}
	v, err := s.callView(ctx, c, uid(r))
	if err != nil {
		return err
	}
	return httpx.OK(w, v)
}

func (s *service) endCallHandler(w http.ResponseWriter, r *http.Request) error {
	ctx, me := r.Context(), uid(r)
	var in struct {
		Reason string `json:"reason"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	reason := "hangup" // "report" (Report and leave) ends like a hang-up; the report itself goes to /reports
	switch in.Reason {
	case "", "hangup", "report":
	case "failed":
		reason = "failed"
	default:
		return httpx.Validation("reason", "Unknown reason.")
	}
	c, err := s.participantCall(ctx, s.app.DB, r)
	if err != nil {
		return err
	}
	if c.Status != "ended" {
		ended, ok, err := s.endCall(ctx, c.ID, &me, reason, "")
		if err != nil {
			return err
		}
		if ok {
			c = ended
		} else if c, err = scanCall(s.app.DB.QueryRow(ctx, `select `+callCols+` from calls c where c.id = $1`, c.ID)); err != nil {
			return err
		}
	}
	v, err := s.callView(ctx, c, me)
	if err != nil {
		return err
	}
	return httpx.OK(w, v)
}

// endCall moves a call to its final state exactly once. guard is an optional
// extra SQL condition (e.g. only while still connecting). ok is false when the
// call had already ended or the guard did not hold.
func (s *service) endCall(ctx context.Context, id string, by *string, reason, guard string) (c callRow, ok bool, err error) {
	if guard != "" {
		guard = " and " + guard
	}
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		var err error
		c, err = scanCall(tx.QueryRow(ctx, `update calls c set status = 'ended', ended_at = now(), ended_by = $2, end_reason = $3
			where c.id = $1 and c.status <> 'ended'`+guard+` returning `+callCols, id, by, reason))
		if core.IsNoRows(err) {
			return nil
		}
		if err != nil {
			return err
		}
		ok = true
		if c.ConnectedAt != nil { // only calls that really happened count on profiles
			_, err = tx.Exec(ctx, `update users set call_count = call_count + 1 where id in ($1, $2)`, c.A, c.B)
		}
		return err
	})
	if err != nil || !ok {
		return c, false, err
	}
	s.callFinished(c)
	return c, true, nil
}

func (s *service) callVideo(w http.ResponseWriter, r *http.Request) error {
	ctx, me := r.Context(), uid(r)
	var in struct {
		Action string `json:"action"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if !s.app.Cfg.Features.Video {
		return httpx.Err(http.StatusForbidden, "feature_off", "This isn't available yet.")
	}
	c, err := s.participantCall(ctx, s.app.DB, r)
	if err != nil {
		return err
	}
	if c.Status != "active" {
		return httpx.Conflict("call_not_active", "The call isn't connected.")
	}
	lc := s.liveCall(c)
	video := c.Video
	switch in.Action {
	case "request":
		// Video needs two minutes of voice first, unless the two already chat with each other.
		if c.ConnectedAt == nil || s.app.Now().Sub(*c.ConnectedAt) < secs(s.app.Limits().VideoMinVoiceSec) {
			contacts, err := s.areContacts(ctx, c.A, c.B)
			if err != nil {
				return err
			}
			if !contacts {
				return httpx.Conflict("video_too_early", "Video can start after two minutes of talking.")
			}
		}
		lc.mu.Lock()
		lc.videoBy = me
		lc.mu.Unlock()
	case "accept":
		lc.mu.Lock()
		asked := lc.videoBy != "" && lc.videoBy != me
		if asked {
			lc.videoBy = ""
		}
		lc.mu.Unlock()
		if !asked {
			return httpx.Conflict("no_video_request", "There's no video request to accept.")
		}
		video = true
	case "decline", "off":
		lc.mu.Lock()
		lc.videoBy = ""
		lc.mu.Unlock()
		video = video && in.Action != "off"
	default:
		return httpx.Validation("action", "Unknown action.")
	}
	if video != c.Video {
		up, err := scanCall(s.app.DB.QueryRow(ctx, `update calls c set video = $2, type = case when $2 then 'video' else c.type end
			where c.id = $1 and c.status = 'active' returning `+callCols, c.ID, video))
		if core.IsNoRows(err) {
			return errCallEnded
		}
		if err != nil {
			return err
		}
		s.callChanged(up)
	}
	s.app.Hub.SendMany([]string{c.A, c.B}, "call.video", map[string]string{"callId": c.ID, "action": in.Action, "fromUserId": me})
	return httpx.NoContent(w)
}

// callHold tells the other person that this one took an ordinary phone call
// and the ShyPy call is waiting, or that they are back (C4 "on hold"). Nothing
// is stored: the state lives for the length of the phone call.
func (s *service) callHold(w http.ResponseWriter, r *http.Request) error {
	ctx, me := r.Context(), uid(r)
	var in struct {
		Held *bool `json:"held"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if in.Held == nil {
		return httpx.Validation("held", "Send true or false.")
	}
	c, err := s.participantCall(ctx, s.app.DB, r)
	if err != nil {
		return err
	}
	if c.Status != "active" {
		return httpx.Conflict("call_not_active", "The call isn't connected.")
	}
	s.app.Hub.SendMany([]string{c.A, c.B}, "call.hold", map[string]any{"callId": c.ID, "fromUserId": me, "held": *in.Held})
	return httpx.NoContent(w)
}

// callChat relays in-call text. It is held in memory for the length of the
// call and disappears with it, unless the two are chat contacts by then (PRD C4).
func (s *service) callChat(w http.ResponseWriter, r *http.Request) error {
	ctx, me := r.Context(), uid(r)
	var in struct {
		Text string `json:"text"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	in.Text = strings.TrimSpace(in.Text)
	if err := core.CheckText(in.Text, core.TextRule{Field: "text", Min: 1, Max: s.app.Limits().MessageMax}); err != nil {
		return err
	}
	c, err := s.participantCall(ctx, s.app.DB, r)
	if err != nil {
		return err
	}
	if c.Status == "ended" {
		return errCallEnded
	}
	at := s.app.Now().UTC()
	lc := s.liveCall(c)
	lc.mu.Lock()
	if len(lc.chat) < callChatKeep {
		lc.chat = append(lc.chat, chatLine{from: me, text: in.Text, at: at})
	}
	lc.mu.Unlock()
	s.app.Hub.SendMany([]string{c.A, c.B}, "call.chat", map[string]any{"callId": c.ID, "fromUserId": me, "text": in.Text, "at": at})
	return httpx.NoContent(w)
}

func (s *service) rateCall(w http.ResponseWriter, r *http.Request) error {
	ctx, me := r.Context(), uid(r)
	var in struct {
		Stars int      `json:"stars"`
		Tags  []string `json:"tags"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if in.Stars < 1 || in.Stars > 5 {
		return httpx.Validation("stars", "Give 1 to 5 stars.")
	}
	if len(in.Tags) > maxRatingTags {
		return httpx.Validation("tags", "Too many tags.")
	}
	tags := []string{}
	for _, t := range in.Tags {
		if t = strings.TrimSpace(t); t == "" || len(t) > maxRatingTagLen {
			return httpx.Validation("tags", "Unknown tag.")
		}
		tags = append(tags, t)
	}
	c, err := s.participantCall(ctx, s.app.DB, r)
	if err != nil {
		return err
	}
	lim := s.app.Limits()
	// Only finished calls that lasted over a minute can be rated.
	if c.Status != "ended" || c.ConnectedAt == nil || c.EndedAt == nil || c.EndedAt.Sub(*c.ConnectedAt) < secs(lim.RateMinCallSec) {
		return httpx.Conflict("call_too_short", "Only calls over a minute can be rated.")
	}
	peer := c.peerOf(me)
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		// Serialise ratings of the same person so the average is recomputed consistently.
		if _, err := tx.Exec(ctx, `select 1 from users where id = $1 for no key update`, peer); err != nil {
			return err
		}
		// Ratings from people who rate nearly everyone 1 star count for less.
		var given, ones int
		if err := tx.QueryRow(ctx, `select count(*), count(*) filter (where stars = 1) from
			(select stars from ratings where from_id = $1 order by created_at desc limit $2) x`, me, raterWindow).Scan(&given, &ones); err != nil {
			return err
		}
		weight := 1.0
		if given >= raterMinSample && ones*10 >= given*9 {
			weight = lowRaterWeight
		}
		// So do ratings that look arranged: the same person rating someone again
		// and again, or a circle of people who follow each other all giving one
		// person the same extreme rating.
		var repeats, circle int
		if err := tx.QueryRow(ctx, `select
				(select count(*) from ratings where from_id = $1 and to_id = $2 and created_at > now() - make_interval(days => $3)),
				(select count(*) from ratings g where g.to_id = $2 and g.from_id <> $1 and g.stars = $4
					and g.created_at > now() - make_interval(days => $3)
					and exists(select 1 from faves f where (f.user_id = $1 and f.fave_id = g.from_id) or (f.user_id = g.from_id and f.fave_id = $1)))`,
			me, peer, groupRatingDays, in.Stars).Scan(&repeats, &circle); err != nil {
			return err
		}
		if repeats >= repeatRatingFree || ((in.Stars == 1 || in.Stars == 5) && circle >= groupRatingLinks) {
			weight = lowRaterWeight
		}
		tag, err := tx.Exec(ctx, `insert into ratings(call_id, from_id, to_id, stars, tags, weight) values($1,$2,$3,$4,$5,$6)
			on conflict (call_id, from_id) do nothing`, c.ID, me, peer, in.Stars, tags, weight)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return httpx.Conflict("already_rated", "You already rated this call.")
		}
		// The profile rating is the weighted mean of the last RatingWindow ratings.
		_, err = tx.Exec(ctx, `update users set
				rating_avg = (select round((sum(x.stars * x.weight) / nullif(sum(x.weight), 0))::numeric, 2)
					from (select stars, weight from ratings where to_id = $1 order by created_at desc limit $2) x),
				rating_count = (select count(*) from ratings where to_id = $1)
			where id = $1`, peer, lim.RatingWindow)
		return err
	})
	if err != nil {
		return err
	}
	return httpx.NoContent(w)
}

func (s *service) callHistory(w http.ResponseWriter, r *http.Request) error {
	ctx, me := r.Context(), uid(r)
	rows, err := queryCalls(ctx, s.app.DB, `where (c.user_a = $1 or c.user_b = $1)
		and not exists(select 1 from call_hidden h where h.call_id = c.id and h.user_id = $1)
		order by c.created_at desc, c.id limit $2`, me, s.app.Limits().CallHistoryMax)
	if err != nil {
		return err
	}
	items, err := s.callViews(ctx, rows, me)
	if err != nil {
		return err
	}
	return httpx.OK(w, httpx.NewList(items, ""))
}

func (s *service) hideCall(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	c, err := s.participantCall(ctx, s.app.DB, r)
	if err != nil {
		return err
	}
	if _, err := s.app.DB.Exec(ctx, `insert into call_hidden(call_id, user_id) values($1,$2) on conflict do nothing`, c.ID, uid(r)); err != nil {
		return err
	}
	return httpx.NoContent(w)
}
