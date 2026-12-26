package community

import (
	"context"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"

	"fmt"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
	"strings"
	"unicode/utf8"
)

type messageReaction struct {
	Emoji string `json:"emoji"`
	Mine  bool   `json:"mine"`
}

// message matches Message in docs/api.md.
type message struct {
	ID             string            `json:"id"`
	ConversationID string            `json:"conversationId"`
	FromMe         bool              `json:"fromMe"`
	Kind           string            `json:"kind"`
	Text           *string           `json:"text"`
	MediaURL       *string           `json:"mediaUrl"`
	Blurred        bool              `json:"blurred"`
	DurationSec    *int              `json:"durationSec"`
	ReplyTo        *string           `json:"replyTo"`
	Reactions      []messageReaction `json:"reactions"`
	Status         string            `json:"status"`
	CreatedAt      time.Time         `json:"createdAt"`
}

// messages loads messages by id as the viewer sees them.
// A photo from someone the viewer has never called is blurred until they tap it (M2).
func (s *svc) messages(ctx context.Context, q core.Querier, viewer string, ids []string) (map[string]message, error) {
	out := make(map[string]message, len(ids))
	if len(ids) == 0 {
		return out, nil
	}
	rows, err := q.Query(ctx, `select m.id, m.conversation_id, m.sender_id, m.kind, m.body, m.media_url, m.duration_sec, m.reply_to, m.status, m.unblurred, m.created_at,
			exists(select 1 from calls k where k.connected_at is not null
				and ((k.user_a = c.user_a and k.user_b = c.user_b) or (k.user_a = c.user_b and k.user_b = c.user_a)))
		from messages m join conversations c on c.id = m.conversation_id where m.id = any($1::uuid[])`, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var m message
		var sender *string
		var unblurred, called bool
		if err := rows.Scan(&m.ID, &m.ConversationID, &sender, &m.Kind, &m.Text, &m.MediaURL, &m.DurationSec, &m.ReplyTo, &m.Status, &unblurred, &m.CreatedAt, &called); err != nil {
			return nil, err
		}
		m.FromMe = sender != nil && *sender == viewer
		m.Reactions = []messageReaction{}
		if m.Status == "deleted" {
			m.Text, m.MediaURL, m.DurationSec, m.ReplyTo = nil, nil, nil, nil
		}
		m.Blurred = m.Kind == "photo" && m.Status != "deleted" && !m.FromMe && !unblurred && !called
		out[m.ID] = m
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	rows.Close()
	rrows, err := q.Query(ctx, `select message_id, user_id, emoji from message_reactions where message_id = any($1::uuid[]) order by message_id, user_id`, ids)
	if err != nil {
		return nil, err
	}
	defer rrows.Close()
	for rrows.Next() {
		var id, user, emoji string
		if err := rrows.Scan(&id, &user, &emoji); err != nil {
			return nil, err
		}
		if m, ok := out[id]; ok && m.Status != "deleted" {
			m.Reactions = append(m.Reactions, messageReaction{Emoji: emoji, Mine: user == viewer})
			out[id] = m
		}
	}
	return out, rrows.Err()
}

func (s *svc) message(ctx context.Context, viewer, id string) (message, error) {
	msgs, err := s.messages(ctx, s.app.DB, viewer, []string{id})
	if err != nil {
		return message{}, err
	}
	m, ok := msgs[id]
	if !ok {
		return message{}, httpx.ErrNotFound
	}
	return m, nil
}

type newMessage struct {
	ConvID, Sender, Peer, Kind string
	Body, Media                *string
	Duration                   *int
	ReplyTo                    *string
	ClientID                   string
}

// insertMessage stores a message inside tx and updates the conversation and
// both people's state. clientId makes a retried send return the first message
// (dup = true) instead of creating a second one.
func (s *svc) insertMessage(ctx context.Context, tx pgx.Tx, m newMessage) (id string, dup bool, err error) {
	var clientID *string
	if m.ClientID != "" {
		clientID = &m.ClientID
	}
	status := "sent"
	if s.app.Hub.Online(m.Peer) {
		status = "delivered"
	}
	err = tx.QueryRow(ctx, `insert into messages(conversation_id, sender_id, kind, body, media_url, duration_sec, reply_to, client_id, status)
		values($1,$2,$3,$4,$5,$6,$7,$8,$9)
		on conflict (conversation_id, sender_id, client_id) where client_id is not null do nothing returning id`,
		m.ConvID, m.Sender, m.Kind, m.Body, m.Media, m.Duration, m.ReplyTo, clientID, status).Scan(&id)
	if core.IsNoRows(err) {
		err = tx.QueryRow(ctx, `select id from messages where conversation_id = $1 and sender_id = $2 and client_id = $3`, m.ConvID, m.Sender, m.ClientID).Scan(&id)
		return id, true, err
	}
	if err != nil {
		return "", false, err
	}
	if _, err = tx.Exec(ctx, `update conversations set updated_at = now(), last_message_id = $2 where id = $1`, m.ConvID, id); err != nil {
		return "", false, err
	}
	// The receiver gets an unread count; the chat comes back for both if either had deleted it.
	_, err = tx.Exec(ctx, `insert into conversation_state(conversation_id, user_id, unread) values($1,$2,1),($1,$3,0)
		on conflict (conversation_id, user_id) do update set unread = conversation_state.unread + excluded.unread, deleted_at = null`, m.ConvID, m.Peer, m.Sender)
	return id, false, err
}

// deliver runs after commit: realtime to the receiver, a push when they are offline, fresh badges.
func (s *svc) deliver(ctx context.Context, convID, msgID, sender, peer string, request bool) {
	conv, err := s.conversationFor(ctx, peer, convID)
	if err != nil {
		return
	}
	msg, err := s.message(ctx, peer, msgID)
	if err != nil {
		return
	}
	s.app.Hub.Send(peer, "message.new", map[string]any{"conversation": conv, "message": msg})
	if !conv.Muted {
		title := "ShyPy"
		if b, ok, _ := s.app.Brief(ctx, s.app.DB, sender); ok {
			title = b.Nickname
		}
		// The push never carries the message text.
		prefKey, body := "messages", "Sent you a message"
		if request {
			prefKey, body = "messageRequests", "Wants to chat with you"
		}
		s.app.PushIfAllowed(ctx, peer, prefKey, title, body, map[string]string{"kind": "message", "conversationId": convID})
	}
	s.app.SendBadges(ctx, peer)
}

func (s *svc) listMessages(w http.ResponseWriter, r *http.Request) error {
	ctx, uid := r.Context(), me(r)
	id, err := core.PathID(r, "id")
	if err != nil {
		return err
	}
	if _, err := s.convRow(ctx, s.app.DB, id, uid, false); err != nil {
		return err
	}
	// ?before=<messageId> pages back in time; nextCursor is the id to pass as `before` (or `cursor`).
	before := r.URL.Query().Get("before")
	if before == "" {
		before = r.URL.Query().Get("cursor")
	}
	var beforeID *string
	if before != "" {
		if !core.IsUUID(before) {
			return httpx.Validation("before", "Unknown message.")
		}
		beforeID = &before
	}
	// ?q= searches the text of the whole conversation (M2), not just what the app has loaded.
	// The term is matched literally and is never logged.
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	if n := utf8.RuneCountInString(q); q != "" && (n < searchMinLen || n > searchMaxLen) {
		return httpx.Validation("q", fmt.Sprintf("Search for %d to %d characters.", searchMinLen, searchMaxLen))
	}
	like := "%" + strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(q) + "%"
	_, limit := httpx.Page(r)
	ids, err := stringIDs(ctx, s.app.DB, `select m.id from messages m
		left join conversation_state st on st.conversation_id = m.conversation_id and st.user_id = $2
		where m.conversation_id = $1 and not ($2::uuid = any(m.deleted_for)) and m.created_at > coalesce(st.cleared_at, '-infinity')
		  and ($3::uuid is null or (m.created_at, m.id) < (select b.created_at, b.id from messages b where b.id = $3::uuid))
		  and ($5 = '' or (m.kind = 'text' and m.status <> 'deleted' and m.body ilike $6))
		order by m.created_at desc, m.id desc limit $4`, id, uid, beforeID, limit+1, q, like)
	if err != nil {
		return err
	}
	next := ""
	if len(ids) > limit {
		ids = ids[:limit]
		next = ids[limit-1]
	}
	msgs, err := s.messages(ctx, s.app.DB, uid, ids)
	if err != nil {
		return err
	}
	items := make([]message, 0, len(ids))
	for _, mid := range ids {
		if m, ok := msgs[mid]; ok {
			items = append(items, m)
		}
	}
	return httpx.OK(w, httpx.NewList(items, next))
}

func (s *svc) sendMessage(w http.ResponseWriter, r *http.Request) error {
	ctx, uid := r.Context(), me(r)
	id, err := core.PathID(r, "id")
	if err != nil {
		return err
	}
	var in messageInput
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if len(in.ClientID) > 64 {
		return httpx.Validation("clientId", "Too long.")
	}
	l := s.app.Cfg.Limits
	if err := s.app.Require(ctx, s.app.DB, uid, "messages"); err != nil {
		return err
	}
	body, media, err := s.content(ctx, uid, &in, l.VoiceMessageMaxSec)
	if err != nil {
		return err
	}
	if in.Kind == "text" {
		// Private chat between contacts allows links (the app warns) and contact details.
		if err := core.CheckText(in.Text, core.TextRule{Min: 1, Max: l.MessageMax, AllowLinks: true, AllowContact: true}); err != nil {
			return err
		}
	}
	var msgID, peer string
	dup := false
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		// The conversation row lock orders sends against accept/decline.
		c, err := s.convRow(ctx, tx, id, uid, true)
		if err != nil {
			return err
		}
		peer = c.Peer
		if in.ClientID != "" {
			err := tx.QueryRow(ctx, `select id from messages where conversation_id = $1 and sender_id = $2 and client_id = $3`, id, uid, in.ClientID).Scan(&msgID)
			if err == nil {
				dup = true
				return nil
			}
			if !core.IsNoRows(err) {
				return err
			}
		}
		if blocked, err := s.app.Blocked(ctx, tx, uid, peer); err != nil {
			return err
		} else if blocked {
			return httpx.ErrBlocked
		}
		var peerActive bool
		if err := tx.QueryRow(ctx, `select status = 'active' from users where id = $1`, peer).Scan(&peerActive); err != nil {
			return err
		}
		if !peerActive {
			return forbidden("unavailable", "This account is unavailable.")
		}
		if c.Status != "active" {
			// A request carries one message until the other person accepts.
			return httpx.Conflict("request_pending", "You can chat once the request is accepted.")
		}
		if in.ReplyTo != nil {
			var ok bool
			if err := tx.QueryRow(ctx, `select exists(select 1 from messages where id = $1 and conversation_id = $2)`, *in.ReplyTo, id).Scan(&ok); err != nil {
				return err
			}
			if !ok {
				return httpx.Validation("replyTo", "That message is gone.")
			}
		}
		msgID, dup, err = s.insertMessage(ctx, tx, newMessage{ConvID: id, Sender: uid, Peer: peer, Kind: in.Kind, Body: body, Media: media,
			Duration: in.DurationSec, ReplyTo: in.ReplyTo, ClientID: in.ClientID})
		return err
	})
	if err != nil {
		return err
	}
	msg, err := s.message(ctx, uid, msgID)
	if err != nil {
		return err
	}
	if !dup {
		s.app.Go(func(ctx context.Context) { s.deliver(ctx, id, msgID, uid, peer, false) })
	}
	return httpx.OK(w, msg)
}

// readConversation marks messages read up to a message. The sender sees
// "read" only when BOTH people have read receipts on; otherwise "delivered".
func (s *svc) readConversation(w http.ResponseWriter, r *http.Request) error {
	ctx, uid := r.Context(), me(r)
	id, err := core.PathID(r, "id")
	if err != nil {
		return err
	}
	var in struct {
		UpTo string `json:"upTo"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	c, err := s.convRow(ctx, s.app.DB, id, uid, false)
	if err != nil {
		return err
	}
	var upTo *time.Time
	if in.UpTo != "" {
		if !core.IsUUID(in.UpTo) {
			return httpx.Validation("upTo", "Unknown message.")
		}
		var at time.Time
		err := s.app.DB.QueryRow(ctx, `select created_at from messages where id = $1 and conversation_id = $2`, in.UpTo, id).Scan(&at)
		if core.IsNoRows(err) {
			return httpx.Validation("upTo", "Unknown message.")
		}
		if err != nil {
			return err
		}
		upTo = &at
	}
	mine, err := s.app.Privacy(ctx, s.app.DB, uid)
	if err != nil {
		return err
	}
	theirs, err := s.app.Privacy(ctx, s.app.DB, c.Peer)
	if err != nil {
		return err
	}
	status := "delivered"
	if mine.ReadReceipts && theirs.ReadReceipts && c.Status == "active" {
		status = "read"
	}
	var changed []string
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		var err error
		changed, err = stringIDs(ctx, tx, `update messages set status = $3
			where conversation_id = $1 and sender_id = $2 and status in ('sent','delivered') and status <> $3
			  and created_at <= coalesce($4::timestamptz, 'infinity') returning id`, id, c.Peer, status, upTo)
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `insert into conversation_state(conversation_id, user_id, last_read_at) values($1,$2,now())
			on conflict (conversation_id, user_id) do update set unread = 0, last_read_at = now()`, id, uid)
		return err
	})
	if err != nil {
		return err
	}
	s.app.Go(func(ctx context.Context) {
		s.sendUpdated(ctx, c.Peer, changed)
		s.app.SendBadges(ctx, uid)
	})
	return httpx.NoContent(w)
}

// messageRow is what message actions check first; 404 unless the user takes part in the conversation.
type messageRow struct {
	ConvID, Peer, Status, ConvStatus string
	Mine, TooLate                    bool
}

func (s *svc) messageRow(ctx context.Context, id, userID string) (messageRow, error) {
	var m messageRow
	err := s.app.DB.QueryRow(ctx, `select m.conversation_id, case when c.user_a = $2 then c.user_b else c.user_a end, m.status, c.status,
			coalesce(m.sender_id = $2, false), m.created_at < now() - make_interval(secs => $3)
		from messages m join conversations c on c.id = m.conversation_id
		where m.id = $1 and (c.user_a = $2 or c.user_b = $2) and not ($2::uuid = any(m.deleted_for))`,
		id, userID, float64(s.app.Cfg.Limits.DeleteForAllSec)).Scan(&m.ConvID, &m.Peer, &m.Status, &m.ConvStatus, &m.Mine, &m.TooLate)
	if core.IsNoRows(err) {
		return m, httpx.ErrNotFound
	}
	return m, err
}

func (s *svc) deleteMessage(w http.ResponseWriter, r *http.Request) error {
	ctx, uid := r.Context(), me(r)
	id, err := core.PathID(r, "id")
	if err != nil {
		return err
	}
	m, err := s.messageRow(ctx, id, uid)
	if err != nil {
		return err
	}
	switch r.URL.Query().Get("for") {
	case "", "me":
		if _, err := s.app.DB.Exec(ctx, `update messages set deleted_for = array_append(deleted_for, $2::uuid) where id = $1 and not ($2::uuid = any(deleted_for))`, id, uid); err != nil {
			return err
		}
	case "everyone":
		if !m.Mine {
			return httpx.ErrForbidden
		}
		if m.Status == "deleted" {
			break
		}
		if m.TooLate {
			return httpx.Conflict("too_late", "You can delete a message for everyone within 1 hour of sending it.")
		}
		err := s.app.Tx(ctx, func(tx pgx.Tx) error {
			if _, err := tx.Exec(ctx, `update messages set status = 'deleted', body = null, media_url = null, duration_sec = null where id = $1`, id); err != nil {
				return err
			}
			_, err := tx.Exec(ctx, `delete from message_reactions where message_id = $1`, id)
			return err
		})
		if err != nil {
			return err
		}
		s.app.Go(func(ctx context.Context) { s.sendUpdated(ctx, m.Peer, []string{id}) })
	default:
		return httpx.Validation("for", "Choose me or everyone.")
	}
	return httpx.NoContent(w)
}

func (s *svc) reactMessage(w http.ResponseWriter, r *http.Request) error {
	ctx, uid := r.Context(), me(r)
	id, err := core.PathID(r, "id")
	if err != nil {
		return err
	}
	var in struct {
		Emoji *string `json:"emoji"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if in.Emoji != nil && (*in.Emoji == "" || len(*in.Emoji) > emojiMaxBytes) {
		return httpx.Validation("emoji", "Choose an emoji.")
	}
	m, err := s.messageRow(ctx, id, uid)
	if err != nil {
		return err
	}
	if m.Status == "deleted" {
		return httpx.ErrNotFound
	}
	if blocked, err := s.app.Blocked(ctx, s.app.DB, uid, m.Peer); err != nil {
		return err
	} else if blocked {
		return httpx.ErrBlocked
	}
	if in.Emoji == nil {
		_, err = s.app.DB.Exec(ctx, `delete from message_reactions where message_id = $1 and user_id = $2`, id, uid)
	} else {
		_, err = s.app.DB.Exec(ctx, `insert into message_reactions(message_id, user_id, emoji) values($1,$2,$3)
			on conflict (message_id, user_id) do update set emoji = excluded.emoji`, id, uid, *in.Emoji)
	}
	if err != nil {
		return err
	}
	out, err := s.message(ctx, uid, id)
	if err != nil {
		return err
	}
	s.app.Go(func(ctx context.Context) { s.sendUpdated(ctx, m.Peer, []string{id}) })
	return httpx.OK(w, out)
}

// unblurMessage records that the receiver tapped a blurred photo.
func (s *svc) unblurMessage(w http.ResponseWriter, r *http.Request) error {
	ctx, uid := r.Context(), me(r)
	id, err := core.PathID(r, "id")
	if err != nil {
		return err
	}
	m, err := s.messageRow(ctx, id, uid)
	if err != nil {
		return err
	}
	if m.Mine {
		return httpx.ErrForbidden
	}
	if _, err := s.app.DB.Exec(ctx, `update messages set unblurred = true where id = $1`, id); err != nil {
		return err
	}
	return httpx.NoContent(w)
}
