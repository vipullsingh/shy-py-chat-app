package community

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/realtime"
)

// conversation matches Conversation in docs/api.md.
type conversation struct {
	ID            string          `json:"id"`
	Peer          *core.UserBrief `json:"peer"`
	LastMessage   *message        `json:"lastMessage"`
	Unread        int             `json:"unread"`
	Pinned        bool            `json:"pinned"`
	Muted         bool            `json:"muted"`
	Status        string          `json:"status"`
	RequestFromMe bool            `json:"requestFromMe"`
	CanRing       bool            `json:"canRing"`
	UpdatedAt     time.Time       `json:"updatedAt"`
}

func (s *svc) chatRoutes() {
	a := s.app
	a.Route("GET /v1/conversations", s.listConversations)
	a.Route("POST /v1/conversations", s.openConversation)
	a.Route("POST /v1/conversations/{id}/accept", s.acceptRequest)
	a.Route("POST /v1/conversations/{id}/decline", s.declineRequest)
	a.Route("PATCH /v1/conversations/{id}", s.patchConversation)
	a.Route("DELETE /v1/conversations/{id}", s.deleteConversation)
	a.Route("POST /v1/conversations/{id}/clear", s.clearConversation)
	a.Route("POST /v1/conversations/{id}/restore", s.restoreConversation)
	a.Route("GET /v1/conversations/{id}/messages", s.listMessages)
	a.Route("POST /v1/conversations/{id}/messages", s.sendMessage)
	a.Route("POST /v1/conversations/{id}/read", s.readConversation)
	a.Route("DELETE /v1/messages/{id}", s.deleteMessage)
	a.Route("PUT /v1/messages/{id}/reaction", s.reactMessage)
	a.Route("POST /v1/messages/{id}/unblur", s.unblurMessage)
}

// conversations loads the viewer's conversations matching cond (args start at $2), in order.
//
// Status as the viewer sees it: "blocked" when either blocked the other,
// "unavailable" when the peer's account is gone, "active", otherwise "request".
// A declined request still reads "request" so the sender is never told.
func (s *svc) conversations(ctx context.Context, q core.Querier, viewer, cond, order string, args ...any) ([]conversation, error) {
	rows, err := q.Query(ctx, `select c.id, c.status, c.requested_by, c.updated_at, c.peer,
			coalesce(st.pinned, false), coalesce(st.muted, false), coalesce(st.unread, 0),
			exists(select 1 from blocks bl where (bl.user_id = $1 and bl.blocked_id = c.peer) or (bl.user_id = c.peer and bl.blocked_id = $1)),
			coalesce(ps.privacy->>'whoCanRing', 'none') = 'faves' and exists(select 1 from faves f where f.user_id = c.peer and f.fave_id = $1),
			lm.id
		from (select x.*, case when x.user_a = $1 then x.user_b else x.user_a end as peer from conversations x where x.user_a = $1 or x.user_b = $1) c
		left join conversation_state st on st.conversation_id = c.id and st.user_id = $1
		left join user_settings ps on ps.user_id = c.peer
		left join users pu on pu.id = c.peer
		left join lateral (select m.id from messages m
			where m.conversation_id = c.id and not ($1::uuid = any(m.deleted_for)) and m.created_at > coalesce(st.cleared_at, '-infinity')
			order by m.created_at desc, m.id desc limit 1) lm on true
		where `+cond+` order by `+order, append([]any{viewer}, args...)...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var list []conversation
	var peers, lastIDs []string
	var raw []struct {
		status, requestedBy, peer string
		blocked, canRing          bool
		last                      *string
	}
	for rows.Next() {
		var c conversation
		var x struct {
			status, requestedBy, peer string
			blocked, canRing          bool
			last                      *string
		}
		if err := rows.Scan(&c.ID, &x.status, &x.requestedBy, &c.UpdatedAt, &x.peer, &c.Pinned, &c.Muted, &c.Unread, &x.blocked, &x.canRing, &x.last); err != nil {
			return nil, err
		}
		list = append(list, c)
		raw = append(raw, x)
		peers = append(peers, x.peer)
		if x.last != nil {
			lastIDs = append(lastIDs, *x.last)
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	rows.Close()
	briefs, err := s.app.Briefs(ctx, q, peers)
	if err != nil {
		return nil, err
	}
	msgs, err := s.messages(ctx, q, viewer, lastIDs)
	if err != nil {
		return nil, err
	}
	for i := range list {
		x := raw[i]
		c := &list[i]
		c.Peer = core.BriefPtr(briefs, x.peer)
		if x.last != nil {
			if m, ok := msgs[*x.last]; ok {
				c.LastMessage = &m
			}
		}
		switch {
		case x.blocked:
			c.Status = "blocked"
		case c.Peer == nil:
			c.Status = "unavailable"
		case x.status == "active":
			c.Status = "active"
		default:
			c.Status = "request"
		}
		c.RequestFromMe = x.status != "active" && x.requestedBy == viewer
		c.CanRing = c.Status == "active" && x.canRing
	}
	return list, nil
}

// conversationFor returns one conversation as the viewer sees it, or 404.
func (s *svc) conversationFor(ctx context.Context, viewer, id string) (conversation, error) {
	list, err := s.conversations(ctx, s.app.DB, viewer, `c.id = $2`, `c.id`, id)
	if err != nil {
		return conversation{}, err
	}
	if len(list) == 0 {
		return conversation{}, httpx.ErrNotFound
	}
	return list[0], nil
}

// convRow is the raw state handlers check before changing anything.
type convRow struct {
	ID, Status, RequestedBy, Peer string
}

// convRow loads a conversation the user takes part in (404 otherwise).
func (s *svc) convRow(ctx context.Context, q core.Querier, id, userID string, lock bool) (convRow, error) {
	c := convRow{ID: id}
	sql := `select status, requested_by, case when user_a = $2 then user_b else user_a end from conversations where id = $1 and (user_a = $2 or user_b = $2)`
	if lock {
		sql += ` for update`
	}
	err := q.QueryRow(ctx, sql, id, userID).Scan(&c.Status, &c.RequestedBy, &c.Peer)
	if core.IsNoRows(err) {
		return c, httpx.ErrNotFound
	}
	return c, err
}

func (s *svc) listConversations(w http.ResponseWriter, r *http.Request) error {
	ctx, uid := r.Context(), me(r)
	tab := r.URL.Query().Get("tab")
	offset, limit := httpx.Page(r)
	search := ` and ($2 = '' or pu.nickname ilike $2)`
	var cond, order string
	switch tab {
	case "", "chats":
		cond = `c.status = 'active' and st.deleted_at is null`
		order = `coalesce(st.pinned, false) desc, c.updated_at desc, c.id`
	case "requests":
		// Incoming pending requests only; requests from blocked or unavailable people are not shown.
		cond = `c.status = 'request' and c.requested_by <> $1 and pu.status = 'active' and ` + core.NotBlockedSQL("c.peer", "$1")
		order = `c.updated_at desc, c.id`
	case "removed":
		// Chats the person deleted for themselves (P6). They can be put back; the messages cleared with them cannot.
		cond = `c.status = 'active' and st.deleted_at is not null and ` + core.NotBlockedSQL("c.peer", "$1")
		order = `st.deleted_at desc, c.id`
	default:
		return httpx.Validation("tab", "Unknown tab.")
	}
	list, err := s.conversations(ctx, s.app.DB, uid, cond+search, order+` limit $3 offset $4`, likePattern(r.URL.Query().Get("q")), limit, offset)
	if err != nil {
		return err
	}
	if (tab == "" || tab == "chats") && offset == 0 {
		s.app.Go(func(ctx context.Context) { s.markDelivered(ctx, uid) })
	}
	return httpx.OK(w, httpx.NewList(list, httpx.NextOffset(offset, limit, len(list))))
}

// markDelivered moves messages waiting for this user from sent to delivered
// (they were offline when the messages were sent) and tells the senders.
func (s *svc) markDelivered(ctx context.Context, userID string) {
	rows, err := s.app.DB.Query(ctx, `update messages m set status = 'delivered' from conversations c
		where c.id = m.conversation_id and (c.user_a = $1 or c.user_b = $1) and c.status = 'active'
		  and m.status = 'sent' and m.sender_id <> $1 returning m.id, m.sender_id`, userID)
	if err != nil {
		return
	}
	bySender := map[string][]string{}
	for rows.Next() {
		var id, sender string
		if rows.Scan(&id, &sender) == nil {
			bySender[sender] = append(bySender[sender], id)
		}
	}
	rows.Close()
	for sender, ids := range bySender {
		s.sendUpdated(ctx, sender, ids)
	}
}

// sendUpdated sends message.updated for each message, as that user sees it.
func (s *svc) sendUpdated(ctx context.Context, userID string, ids []string) {
	if len(ids) == 0 || !s.app.Hub.Online(userID) {
		return
	}
	msgs, err := s.messages(ctx, s.app.DB, userID, ids)
	if err != nil {
		return
	}
	for _, id := range ids {
		if m, ok := msgs[id]; ok {
			s.app.Hub.Send(userID, "message.updated", m)
		}
	}
}

// openConversation opens the chat with someone, or creates a message request (M1).
func (s *svc) openConversation(w http.ResponseWriter, r *http.Request) error {
	ctx, uid := r.Context(), me(r)
	var in struct {
		UserID string `json:"userId"`
		Text   string `json:"text"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if !core.IsUUID(in.UserID) || in.UserID == uid {
		return httpx.Validation("userId", "Choose a person.")
	}
	text := strings.TrimSpace(in.Text)
	l := s.app.Cfg.Limits
	if _, ok, err := s.app.Brief(ctx, s.app.DB, in.UserID); err != nil {
		return err
	} else if !ok {
		return httpx.ErrNotFound
	}
	if blocked, err := s.app.Blocked(ctx, s.app.DB, uid, in.UserID); err != nil {
		return err
	} else if blocked {
		return httpx.ErrBlocked
	}
	if err := s.app.Require(ctx, s.app.DB, uid, "messages"); err != nil {
		return err
	}
	pending := httpx.Conflict("request_pending", "Your request is waiting for a reply.")
	contactRule := core.TextRule{Min: 1, Max: l.MessageMax, AllowLinks: true, AllowContact: true}
	var convID, msgID string
	isRequest := false
	err := s.app.Tx(ctx, func(tx pgx.Tx) error {
		var status, requestedBy string
		err := tx.QueryRow(ctx, `select id, status, requested_by from conversations
			where user_a = least($1::uuid, $2::uuid) and user_b = greatest($1::uuid, $2::uuid) for update`, uid, in.UserID).Scan(&convID, &status, &requestedBy)
		exists := err == nil
		if err != nil && !core.IsNoRows(err) {
			return err
		}
		switch {
		case exists && status == "active":
			if text == "" {
				_, err := tx.Exec(ctx, `update conversation_state set deleted_at = null where conversation_id = $1 and user_id = $2`, convID, uid)
				return err
			}
			if err := core.CheckText(text, contactRule); err != nil {
				return err
			}
			msgID, _, err = s.insertMessage(ctx, tx, newMessage{ConvID: convID, Sender: uid, Peer: in.UserID, Kind: "text", Body: &text})
			return err
		case exists && requestedBy == uid:
			// Waiting, or declined — the sender is never told which.
			if text != "" {
				return pending
			}
			return nil
		case exists && status == "request":
			// They asked me first: I answer by accepting, not by sending.
			if text != "" {
				return httpx.Conflict("request_pending", "Accept their request to reply.")
			}
			return nil
		}
		// No conversation yet, or one I declined earlier and now want to start myself.
		privacy, err := s.app.Privacy(ctx, tx, in.UserID)
		if err != nil {
			return err
		}
		called, err := s.app.HaveCalled(ctx, tx, uid, in.UserID)
		if err != nil {
			return err
		}
		if privacy.WhoCanMessage == "none" || (privacy.WhoCanMessage == "called" && !called) {
			return forbidden("messages_off", "This person isn't accepting messages.")
		}
		newStatus := "active" // people who have talked on a call are contacts already
		if called {
			if text != "" {
				if err := core.CheckText(text, contactRule); err != nil {
					return err
				}
			}
		} else {
			// A message request: one text message, no links or contact details, 5 a day on the free plan.
			newStatus, isRequest = "request", true
			if err := core.CheckText(text, core.TextRule{Min: 1, Max: l.FirstMessageMax}); err != nil {
				return err
			}
			if err := s.app.Use(ctx, tx, uid, "message_requests", l.FreeMessageRequestsDay, true,
				fmt.Sprintf("You can send %d message requests a day.", l.FreeMessageRequestsDay)); err != nil {
				return err
			}
		}
		if exists {
			_, err = tx.Exec(ctx, `update conversations set status = $2, requested_by = $3, created_at = now(), updated_at = now() where id = $1`, convID, newStatus, uid)
		} else {
			err = tx.QueryRow(ctx, `insert into conversations(user_a, user_b, status, requested_by)
				values(least($1::uuid, $2::uuid), greatest($1::uuid, $2::uuid), $3, $1) returning id`, uid, in.UserID, newStatus).Scan(&convID)
		}
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `insert into conversation_state(conversation_id, user_id) values($1,$2),($1,$3)
			on conflict (conversation_id, user_id) do update set deleted_at = null`, convID, uid, in.UserID); err != nil {
			return err
		}
		if text != "" {
			msgID, _, err = s.insertMessage(ctx, tx, newMessage{ConvID: convID, Sender: uid, Peer: in.UserID, Kind: "text", Body: &text})
		}
		return err
	})
	if err != nil {
		return err
	}
	if msgID != "" {
		s.app.Go(func(ctx context.Context) { s.deliver(ctx, convID, msgID, uid, in.UserID, isRequest) })
	}
	c, err := s.conversationFor(ctx, uid, convID)
	if err != nil {
		return err
	}
	return httpx.OK(w, c)
}

func (s *svc) acceptRequest(w http.ResponseWriter, r *http.Request) error {
	ctx, uid := r.Context(), me(r)
	id, err := core.PathID(r, "id")
	if err != nil {
		return err
	}
	c, err := s.convRow(ctx, s.app.DB, id, uid, false)
	if err != nil {
		return err
	}
	if blocked, err := s.app.Blocked(ctx, s.app.DB, uid, c.Peer); err != nil {
		return err
	} else if blocked {
		return httpx.ErrBlocked
	}
	// Guarded update: only the receiver can accept, and only while it is still a request.
	tag, err := s.app.DB.Exec(ctx, `update conversations set status = 'active', updated_at = now() where id = $1 and status = 'request' and requested_by <> $2`, id, uid)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		if c.RequestedBy == uid {
			return httpx.ErrForbidden
		}
		return httpx.Conflict("request_closed", "This request is no longer open.")
	}
	s.app.Go(func(ctx context.Context) {
		if pc, err := s.conversationFor(ctx, c.Peer, id); err == nil {
			s.app.Hub.Send(c.Peer, "conversation.updated", pc)
		}
	})
	out, err := s.conversationFor(ctx, uid, id)
	if err != nil {
		return err
	}
	s.app.Hub.Send(uid, "conversation.updated", out)
	return httpx.OK(w, out)
}

// declineRequest closes a request quietly: nothing is sent to the person who asked.
func (s *svc) declineRequest(w http.ResponseWriter, r *http.Request) error {
	ctx, uid := r.Context(), me(r)
	id, err := core.PathID(r, "id")
	if err != nil {
		return err
	}
	c, err := s.convRow(ctx, s.app.DB, id, uid, false)
	if err != nil {
		return err
	}
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `update conversations set status = 'declined' where id = $1 and status = 'request' and requested_by <> $2`, id, uid)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			if c.RequestedBy == uid {
				return httpx.ErrForbidden
			}
			return httpx.Conflict("request_closed", "This request is no longer open.")
		}
		_, err = tx.Exec(ctx, `update conversation_state set unread = 0, deleted_at = now() where conversation_id = $1 and user_id = $2`, id, uid)
		return err
	})
	if err != nil {
		return err
	}
	s.app.SendBadges(ctx, uid)
	return httpx.NoContent(w)
}

func (s *svc) patchConversation(w http.ResponseWriter, r *http.Request) error {
	ctx, uid := r.Context(), me(r)
	id, err := core.PathID(r, "id")
	if err != nil {
		return err
	}
	var in struct {
		Pinned *bool `json:"pinned"`
		Muted  *bool `json:"muted"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if _, err := s.convRow(ctx, s.app.DB, id, uid, false); err != nil {
		return err
	}
	pinMax := s.app.Cfg.Limits.PinnedChatsMax
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `insert into conversation_state(conversation_id, user_id) values($1,$2) on conflict do nothing`, id, uid); err != nil {
			return err
		}
		if in.Pinned != nil && *in.Pinned {
			// Lock my pinned rows so two pins at once cannot both pass the limit.
			var pinned int
			if err := tx.QueryRow(ctx, `select count(*) from (select 1 from conversation_state
				where user_id = $1 and pinned and conversation_id <> $2 for update) x`, uid, id).Scan(&pinned); err != nil {
				return err
			}
			if pinned >= pinMax {
				return httpx.ErrD(http.StatusTooManyRequests, "limit_reached", fmt.Sprintf("You can pin up to %d chats.", pinMax),
					map[string]any{"limit": pinMax, "resetsAt": nil, "plusRemoves": false})
			}
		}
		_, err := tx.Exec(ctx, `update conversation_state set pinned = coalesce($3, pinned), muted = coalesce($4, muted)
			where conversation_id = $1 and user_id = $2`, id, uid, in.Pinned, in.Muted)
		return err
	})
	if err != nil {
		return err
	}
	c, err := s.conversationFor(ctx, uid, id)
	if err != nil {
		return err
	}
	return httpx.OK(w, c)
}

// hideConversation implements "delete for me" (also unpins) and "clear chat".
func (s *svc) hideConversation(w http.ResponseWriter, r *http.Request, remove bool) error {
	ctx, uid := r.Context(), me(r)
	id, err := core.PathID(r, "id")
	if err != nil {
		return err
	}
	if _, err := s.convRow(ctx, s.app.DB, id, uid, false); err != nil {
		return err
	}
	_, err = s.app.DB.Exec(ctx, `insert into conversation_state(conversation_id, user_id, cleared_at, deleted_at)
		values($1, $2, now(), case when $3::boolean then now() end)
		on conflict (conversation_id, user_id) do update set cleared_at = now(), unread = 0,
			deleted_at = case when $3::boolean then now() else conversation_state.deleted_at end,
			pinned = conversation_state.pinned and not $3::boolean`, id, uid, remove)
	if err != nil {
		return err
	}
	s.app.SendBadges(ctx, uid)
	return httpx.NoContent(w)
}

// restoreConversation puts a chat the person deleted for themselves back in
// their list. Messages cleared by the delete stay cleared.
func (s *svc) restoreConversation(w http.ResponseWriter, r *http.Request) error {
	ctx, uid := r.Context(), me(r)
	id, err := core.PathID(r, "id")
	if err != nil {
		return err
	}
	if _, err := s.convRow(ctx, s.app.DB, id, uid, false); err != nil {
		return err
	}
	if _, err := s.app.DB.Exec(ctx, `update conversation_state set deleted_at = null where conversation_id = $1 and user_id = $2`, id, uid); err != nil {
		return err
	}
	c, err := s.conversationFor(ctx, uid, id)
	if err != nil {
		return err
	}
	return httpx.OK(w, c)
}

func (s *svc) deleteConversation(w http.ResponseWriter, r *http.Request) error {
	return s.hideConversation(w, r, true)
}

func (s *svc) clearConversation(w http.ResponseWriter, r *http.Request) error {
	return s.hideConversation(w, r, false)
}

// onTyping relays the client frame `typing {conversationId}` to the other person.
func (s *svc) onTyping(c *realtime.Conn, data json.RawMessage) {
	var in struct {
		ConversationID string `json:"conversationId"`
	}
	if json.Unmarshal(data, &in) != nil || !core.IsUUID(in.ConversationID) {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	var peer string
	err := s.app.DB.QueryRow(ctx, `select x.peer from (select case when user_a = $2 then user_b else user_a end as peer, status
			from conversations where id = $1 and (user_a = $2 or user_b = $2)) x
		where x.status = 'active' and `+core.NotBlockedSQL("x.peer", "$2"), in.ConversationID, c.UserID).Scan(&peer)
	if err != nil {
		return
	}
	s.app.Hub.Send(peer, "typing", map[string]string{"conversationId": in.ConversationID, "userId": c.UserID})
}
