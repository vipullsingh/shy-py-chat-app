package talk

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/realtime"
)

// startJobs wires presence, the presence.focus frame and the periodic sweep.
// Timers (request expiry, connect timeout, reconnect window, wake-up time) are
// only the fast path: the sweep reaches the same end state from the database,
// so a restart loses nothing.
func (s *service) startJobs() {
	s.app.Hub.OnPresence = s.onPresence
	s.app.Hub.Handle("presence.focus", s.onFocus)
	s.app.Every(s.ctx, "talk.sweep", sweepInterval, s.sweep)
	s.app.Every(s.ctx, "talk.promotions", promoSettleEvery, s.settlePromotions)
}

func (s *service) sweep(ctx context.Context) error {
	return errors.Join(s.sweepRequests(ctx), s.sweepCalls(ctx), s.sweepWake(ctx))
}

// ---------- live call registry ----------

// liveCall returns the in-memory state of a call, creating it when needed
// (for example after a restart).
func (s *service) liveCall(c callRow) *liveCall {
	s.mu.Lock()
	defer s.mu.Unlock()
	lc := s.live[c.ID]
	if lc == nil {
		lc = &liveCall{a: c.A, b: c.B}
		s.live[c.ID] = lc
	}
	return lc
}

// callStarted runs after the transaction that created a call has committed.
func (s *service) callStarted(c callRow) {
	s.liveCall(c)
	// If nobody reports audio in time, the call ends as failed (PRD C3).
	time.AfterFunc(s.connectTimeout(), func() {
		if s.ctx.Err() != nil {
			return
		}
		s.app.Go(func(ctx context.Context) {
			_, _, _ = s.endCall(ctx, c.ID, nil, "failed", "c.status = 'connecting'")
		})
	})
	s.presenceChanged(c.A, c.B)
}

func (s *service) connectTimeout() time.Duration {
	return secs(s.app.Cfg.Limits.ConnectTimeoutSec) + connectGrace
}

// callFinished runs once a call is known to have ended: it drops the game and
// video state and tells both people.
func (s *service) callFinished(c callRow) {
	s.mu.Lock()
	lc := s.live[c.ID]
	delete(s.live, c.ID)
	s.mu.Unlock()
	if lc != nil {
		lc.mu.Lock()
		lines := lc.chat
		lc.chat = nil
		lc.mu.Unlock()
		if len(lines) > 0 {
			s.app.Go(func(ctx context.Context) { s.keepCallChat(ctx, c, lines) })
		}
	}
	s.app.EndMedia(c.Room)
	s.callChanged(c)
	s.presenceChanged(c.A, c.B)
}

// sweepCalls fails calls that never connected, drops calls whose participant
// has been gone longer than the reconnect window, and announces calls that
// were ended elsewhere by SQL (a block or a moderator action).
func (s *service) sweepCalls(ctx context.Context) error {
	stuck, err := collect(ctx, s.app.DB, `select id::text from calls where status = 'connecting'
		and created_at < now() - make_interval(secs => $1)`, s.connectTimeout().Seconds())
	if err != nil {
		return err
	}
	for _, id := range stuck {
		if _, _, err := s.endCall(ctx, id, nil, "failed", "c.status = 'connecting'"); err != nil {
			return err
		}
	}

	open, err := queryCalls(ctx, s.app.DB, `where c.status <> 'ended'`)
	if err != nil {
		return err
	}
	reconnect := secs(s.app.Cfg.Limits.ReconnectSec)
	now := time.Now()
	stillOpen := make(map[string]bool, len(open))
	for _, c := range open {
		stillOpen[c.ID] = true
		s.liveCall(c)
		for _, u := range []string{c.A, c.B} {
			if s.app.Hub.Online(u) {
				continue
			}
			s.mu.Lock()
			since, known := s.offlineSince[u]
			s.mu.Unlock()
			// Without a recorded drop, only calls from before this process started are
			// judged (their reconnect timer was lost with the restart).
			if !known {
				if !c.CreatedAt.Before(s.boot) {
					continue
				}
				since = s.boot
			}
			// The app connection is gone, but while LiveKit still has the person in
			// the room the audio is fine: give it longer before ending the call.
			limit := reconnect
			if s.app.MediaPresent(c.Room, u) {
				limit = max(reconnect, secs(s.app.Cfg.Limits.MediaHoldSec))
			}
			if now.Sub(since) > limit {
				if _, _, err := s.endCall(ctx, c.ID, nil, "dropped", ""); err != nil {
					return err
				}
				break
			}
		}
	}

	s.mu.Lock()
	var gone []string
	for id := range s.live {
		if !stillOpen[id] {
			gone = append(gone, id)
		}
	}
	s.mu.Unlock()
	if len(gone) == 0 {
		return nil
	}
	ended, err := queryCalls(ctx, s.app.DB, `where c.id = any($1::uuid[]) and c.status = 'ended'`, gone)
	if err != nil {
		return err
	}
	for _, c := range ended {
		s.mu.Lock()
		_, tracked := s.live[c.ID]
		s.mu.Unlock()
		if tracked { // not already announced by endCall
			s.callFinished(c)
		}
	}
	return nil
}

// ---------- presence ----------

type presence struct {
	UserID    string `json:"userId"`
	Online    bool   `json:"online"`
	Available bool   `json:"available"`
	InCall    bool   `json:"inCall"`
}

// onPresence is the hub callback: first connection opened or last one closed.
func (s *service) onPresence(userID string, online bool) {
	s.mu.Lock()
	if online {
		s.online[userID] = struct{}{}
		delete(s.offlineSince, userID)
	} else {
		delete(s.online, userID)
		delete(s.focusAt, userID)
		s.offlineSince[userID] = time.Now()
	}
	s.mu.Unlock()
	s.presenceChanged(userID)
	if !online {
		// Reconnect for up to 20 seconds, then the call ends (PRD C4).
		time.AfterFunc(secs(s.app.Cfg.Limits.ReconnectSec), func() { s.dropIfStillOffline(userID) })
	}
}

func (s *service) dropIfStillOffline(userID string) {
	if s.ctx.Err() != nil || s.app.Hub.Online(userID) {
		return
	}
	s.mu.Lock()
	since, gone := s.offlineSince[userID]
	if gone && time.Since(since) >= secs(s.app.Cfg.Limits.ReconnectSec) {
		delete(s.offlineSince, userID)
	} else {
		gone = false // they came back and left again: a newer timer owns this
	}
	s.mu.Unlock()
	if !gone {
		return
	}
	s.app.Go(func(ctx context.Context) {
		open, err := queryCalls(ctx, s.app.DB, `where c.status <> 'ended' and (c.user_a = $1 or c.user_b = $1)`, userID)
		if err != nil {
			return
		}
		for _, c := range open {
			if s.app.MediaPresent(c.Room, userID) {
				// Still in the media room: leave the call up. The sweep ends it if
				// the app connection stays away past Limits.MediaHoldSec.
				s.mu.Lock()
				if _, set := s.offlineSince[userID]; !set && !s.app.Hub.Online(userID) {
					s.offlineSince[userID] = since
				}
				s.mu.Unlock()
				continue
			}
			_, _, _ = s.endCall(ctx, c.ID, nil, "dropped", "")
		}
	})
}

// presenceChanged tells the online people who have each user in their Faves.
func (s *service) presenceChanged(users ...string) {
	s.app.Go(func(ctx context.Context) {
		for _, u := range users {
			s.broadcastPresence(ctx, u)
		}
	})
}

func (s *service) broadcastPresence(ctx context.Context, userID string) {
	p := presence{UserID: userID}
	var showOnline bool
	err := s.app.DB.QueryRow(ctx, `select coalesce((st.privacy->>'showOnline')::boolean, true), coalesce(u.available_until > now(), false),
			exists(select 1 from calls c where c.status <> 'ended' and (c.user_a = u.id or c.user_b = u.id))
		from users u left join user_settings st on st.user_id = u.id where u.id = $1 and u.status = 'active'`, userID).
		Scan(&showOnline, &p.Available, &p.InCall)
	if err != nil {
		return
	}
	p.Online = showOnline && s.app.Hub.Online(userID)
	fans, err := collect(ctx, s.app.DB, `select f.user_id::text from faves f where f.fave_id = $1 and `+core.NotBlockedSQL("f.user_id", "$1"), userID)
	if err != nil {
		return
	}
	s.mu.Lock()
	to := fans[:0]
	for _, f := range fans {
		if _, ok := s.online[f]; ok {
			to = append(to, f)
		}
	}
	s.mu.Unlock()
	if len(to) > 0 {
		s.app.Hub.SendMany(to, "presence", p)
	}
}

// onFocus handles the client frame presence.focus {screen}: the app is in the
// foreground, which counts as activity for "active in the last 5 minutes" and
// keeps the Available switch alive.
func (s *service) onFocus(c *realtime.Conn, _ json.RawMessage) {
	now := time.Now()
	s.mu.Lock()
	recent := now.Sub(s.focusAt[c.UserID]) < focusThrottle
	if !recent {
		s.focusAt[c.UserID] = now
	}
	s.mu.Unlock()
	if recent {
		return
	}
	userID := c.UserID
	s.app.Go(func(ctx context.Context) {
		_, _ = s.app.DB.Exec(ctx, `update users set last_seen_at = now(),
			available_until = case when available_until > now() then now() + make_interval(mins => $2) else available_until end
			where id = $1`, userID, s.app.Cfg.Limits.AvailableIdleMin)
	})
}

func (s *service) onlineUsers() []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]string, 0, len(s.online))
	for id := range s.online {
		out = append(out, id)
	}
	return out
}

// ---------- topic.new and Wake me up ----------

// announceNewTopic debounces the "N new topics" pill: one frame for a burst of posts.
func (s *service) announceNewTopic() {
	s.mu.Lock()
	s.newTopics++
	start := !s.newTopicsOn
	s.newTopicsOn = true
	s.mu.Unlock()
	if !start {
		return
	}
	time.AfterFunc(newTopicDelay, func() {
		s.mu.Lock()
		n := s.newTopics
		s.newTopics, s.newTopicsOn = 0, false
		s.mu.Unlock()
		if to := s.onlineUsers(); n > 0 && len(to) > 0 {
			s.app.Hub.SendMany(to, "topic.new", map[string]int{"count": n})
		}
	})
}

// scheduleWake fires the wake sweep right at a topic's wake time.
func (s *service) scheduleWake(_ string, in time.Duration) {
	time.AfterFunc(in+time.Second, func() {
		if s.ctx.Err() != nil {
			return
		}
		s.app.Go(func(ctx context.Context) { _ = s.sweepWake(ctx) })
	})
}

// sweepWake announces "Wake me up" topics whose time has come. From then on
// the feed shows them, at the top for people who are available to talk, and
// the first one to answer (a request with source "wake") rings the author.
func (s *service) sweepWake(ctx context.Context) error {
	due, err := collect(ctx, s.app.DB, `update topics set wake_fired_at = now()
		where wake_at is not null and wake_at <= now() and wake_fired_at is null and status = 'active' returning id::text`)
	if err != nil || len(due) == 0 {
		return err
	}
	available, err := collect(ctx, s.app.DB, `select id::text from users where id = any($1::uuid[]) and available_until > now()`, s.onlineUsers())
	if err != nil {
		return err
	}
	if len(available) > 0 {
		s.app.Hub.SendMany(available, "topic.new", map[string]int{"count": len(due)})
	}
	return nil
}

// keepCallChat carries the in-call chat over into the two people's chat, but
// only when they are chat contacts (an accepted conversation, no block) at the
// moment the call ends. Otherwise the lines are dropped and were never stored.
// Both people already saw the lines, so nothing is counted unread or pushed.
func (s *service) keepCallChat(ctx context.Context, c callRow, lines []chatLine) {
	var conv string
	err := s.app.Tx(ctx, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `select id::text from conversations where user_a = least($1::uuid, $2::uuid) and user_b = greatest($1::uuid, $2::uuid)
			and status = 'active' and not exists(select 1 from blocks b where (b.user_id = $1 and b.blocked_id = $2) or (b.user_id = $2 and b.blocked_id = $1))
			for update`, c.A, c.B).Scan(&conv)
		if core.IsNoRows(err) {
			return nil
		}
		if err != nil {
			return err
		}
		var last string
		for _, l := range lines {
			if err := tx.QueryRow(ctx, `insert into messages(conversation_id, sender_id, kind, body, status, created_at)
				values($1,$2,'text',$3,'read',$4) returning id::text`, conv, l.from, l.text, l.at).Scan(&last); err != nil {
				return err
			}
		}
		if _, err := tx.Exec(ctx, `update conversations set updated_at = now(), last_message_id = $2 where id = $1`, conv, last); err != nil {
			return err
		}
		// The chat comes back for either person who had removed it.
		_, err = tx.Exec(ctx, `insert into conversation_state(conversation_id, user_id) values($1,$2),($1,$3)
			on conflict (conversation_id, user_id) do update set deleted_at = null`, conv, c.A, c.B)
		return err
	})
	if err != nil {
		slog.Error("keep call chat", "call", c.ID, "err", err)
		return
	}
	if conv != "" {
		s.app.Hub.SendMany([]string{c.A, c.B}, "call.chat.kept", map[string]string{"callId": c.ID, "conversationId": conv})
	}
}
