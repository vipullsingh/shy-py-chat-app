package community

import (
	"context"
	"fmt"
	"log/slog"
	"net/http"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

type clubReaction struct {
	Emoji string `json:"emoji"`
	Count int    `json:"count"`
	Mine  bool   `json:"mine"`
}

// clubMessage matches ClubMessage in docs/api.md.
type clubMessage struct {
	ID          string          `json:"id"`
	ClubID      string          `json:"clubId"`
	Author      *core.UserBrief `json:"author"`
	Kind        string          `json:"kind"`
	Text        *string         `json:"text"`
	MediaURL    *string         `json:"mediaUrl"`
	DurationSec *int            `json:"durationSec"`
	ReplyTo     *string         `json:"replyTo"`
	Reactions   []clubReaction  `json:"reactions"`
	Hidden      bool            `json:"hidden"`
	CreatedAt   time.Time       `json:"createdAt"`
}

// clubMessages loads active messages matching cond (args start at $2) as the
// viewer sees them. viewer "" builds the broadcast form (nothing hidden, no "mine").
// Messages from someone blocked either way come back hidden with no content.
func (s *svc) clubMessages(ctx context.Context, viewer, cond string, args ...any) ([]clubMessage, error) {
	var v any
	if viewer != "" {
		v = viewer
	}
	rows, err := s.app.DB.Query(ctx, `select cm.id, cm.club_id, cm.author_id, cm.kind, cm.body, cm.media_url, cm.duration_sec, cm.reply_to, cm.created_at,
			cm.author_id is not null and not `+core.NotBlockedSQL("cm.author_id", "$1::uuid")+`
		from club_messages cm where cm.status = 'active' and `+cond, append([]any{v}, args...)...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var list []clubMessage
	var authors []*string
	var ids, authorIDs []string
	for rows.Next() {
		var m clubMessage
		var author *string
		if err := rows.Scan(&m.ID, &m.ClubID, &author, &m.Kind, &m.Text, &m.MediaURL, &m.DurationSec, &m.ReplyTo, &m.CreatedAt, &m.Hidden); err != nil {
			return nil, err
		}
		m.Reactions = []clubReaction{}
		list = append(list, m)
		authors = append(authors, author)
		ids = append(ids, m.ID)
		if author != nil {
			authorIDs = append(authorIDs, *author)
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(list) == 0 {
		return []clubMessage{}, nil
	}
	briefs, err := s.app.Briefs(ctx, s.app.DB, authorIDs)
	if err != nil {
		return nil, err
	}
	index := make(map[string]int, len(list))
	for i := range list {
		index[list[i].ID] = i
		if list[i].Hidden {
			list[i].Text, list[i].MediaURL, list[i].DurationSec, list[i].ReplyTo = nil, nil, nil, nil
			continue
		}
		if authors[i] != nil {
			list[i].Author = core.BriefPtr(briefs, *authors[i])
		}
	}
	rrows, err := s.app.DB.Query(ctx, `select message_id, emoji, count(*)::int, coalesce(bool_or(user_id = $1::uuid), false)
		from club_message_reactions where message_id = any($2::uuid[]) group by message_id, emoji order by count(*) desc, emoji`, v, ids)
	if err != nil {
		return nil, err
	}
	defer rrows.Close()
	for rrows.Next() {
		var id string
		var re clubReaction
		if err := rrows.Scan(&id, &re.Emoji, &re.Count, &re.Mine); err != nil {
			return nil, err
		}
		if i, ok := index[id]; ok && !list[i].Hidden {
			list[i].Reactions = append(list[i].Reactions, re)
		}
	}
	return list, rrows.Err()
}

func (s *svc) clubMessage(ctx context.Context, viewer, id string) (clubMessage, error) {
	list, err := s.clubMessages(ctx, viewer, `cm.id = $2`, id)
	if err != nil {
		return clubMessage{}, err
	}
	if len(list) == 0 {
		return clubMessage{}, httpx.ErrNotFound
	}
	return list[0], nil
}

// publishClubMessage sends the broadcast form to the club channel, skipping
// people who blocked the author or are blocked by them (they see it hidden on reload).
func (s *svc) publishClubMessage(ctx context.Context, id, authorID string) {
	m, err := s.clubMessage(ctx, "", id)
	if err != nil {
		return
	}
	var except []string
	if authorID != "" {
		except = s.blockedWith(ctx, authorID)
	}
	s.app.Hub.Publish("club:"+m.ClubID, "club.message", m, except...)
}

func (s *svc) listClubMessages(w http.ResponseWriter, r *http.Request) error {
	ctx, uid := r.Context(), me(r)
	c, err := s.clubFor(r)
	if err != nil {
		return err
	}
	if !c.canRead() {
		return httpx.ErrForbidden // private and request clubs show About only
	}
	offset, limit := httpx.Page(r)
	visitor := c.role() == ""
	if visitor {
		offset, limit = 0, s.app.Cfg.Limits.ClubVisitorMessages
	}
	list, err := s.clubMessages(ctx, uid, `cm.club_id = $2 order by cm.created_at desc, cm.id limit $3 offset $4`, c.ID, limit, offset)
	if err != nil {
		return err
	}
	next := ""
	if !visitor {
		next = httpx.NextOffset(offset, limit, len(list))
	}
	return httpx.OK(w, httpx.NewList(list, next))
}

var reMention = regexp.MustCompile(`@([^\s@]{2,20})`)

// mentions finds "@nickname" tokens that name members of the club. It returns
// the member IDs and the text with those tokens removed (so the automated check
// does not mistake a mention for a social handle).
func (s *svc) mentions(ctx context.Context, clubID, text string) (ids []string, stripped string, err error) {
	found := reMention.FindAllStringSubmatch(text, 10)
	if len(found) == 0 {
		return nil, text, nil
	}
	names := []string{}
	for _, f := range found {
		names = append(names, strings.ToLower(strings.TrimRight(f[1], ".,!?:;")))
	}
	rows, err := s.app.DB.Query(ctx, `select m.user_id, lower(u.nickname), m.notif_muted from club_members m join users u on u.id = m.user_id
		where m.club_id = $1 and m.status = 'member' and lower(u.nickname) = any($2::text[])`, clubID, names)
	if err != nil {
		return nil, text, err
	}
	defer rows.Close()
	stripped = text
	for rows.Next() {
		var id, nick string
		var muted bool
		if err := rows.Scan(&id, &nick, &muted); err != nil {
			return nil, text, err
		}
		if !muted {
			ids = append(ids, id)
		}
		stripped = regexp.MustCompile(`(?i)@`+regexp.QuoteMeta(nick)).ReplaceAllString(stripped, "")
	}
	return ids, stripped, rows.Err()
}

// chatUpload resolves a photo or voice upload that belongs to the sender.
func (s *svc) chatUpload(ctx context.Context, userID, uploadID, kind string) (string, error) {
	purpose := map[string]string{"photo": "chat_photo", "voice": "voice"}[kind]
	if !core.IsUUID(uploadID) {
		return "", httpx.Validation("uploadId", "Upload the file again.")
	}
	var url, status string
	err := s.app.DB.QueryRow(ctx, `select url, status from uploads where id = $1 and user_id = $2 and purpose = $3`, uploadID, userID, purpose).Scan(&url, &status)
	if core.IsNoRows(err) {
		return "", httpx.Validation("uploadId", "Upload the file again.")
	}
	if err != nil {
		return "", err
	}
	if status == "rejected" {
		return "", httpx.ContentRejected("This breaks our community rules.")
	}
	if status != "ok" {
		// Photos are scanned before delivery (M2): one still in review reaches nobody.
		return "", httpx.Conflict("in_review", "We're still checking this photo. Try again in a moment.")
	}
	return url, nil
}

// messageInput is the body of both "send a club message" and "send a private message".
type messageInput struct {
	Kind        string  `json:"kind"`
	Text        string  `json:"text"`
	UploadID    string  `json:"uploadId"`
	ReplyTo     *string `json:"replyTo"`
	StickerID   string  `json:"stickerId"`
	ClientID    string  `json:"clientId"`
	DurationSec *int    `json:"durationSec"`
}

// content validates everything except the text rule and returns what to store.
// A sticker is stored (and returned) with its id in the text field.
func (s *svc) content(ctx context.Context, userID string, in *messageInput, voiceMaxSec int) (body, media *string, err error) {
	if in.Kind == "" {
		in.Kind = "text"
	}
	if in.ReplyTo != nil && !core.IsUUID(*in.ReplyTo) {
		return nil, nil, httpx.Validation("replyTo", "That message is gone.")
	}
	if in.Kind != "voice" {
		in.DurationSec = nil
	}
	switch in.Kind {
	case "text":
		in.Text = strings.TrimSpace(in.Text)
		return &in.Text, nil, nil
	case "photo", "voice":
		// The length is required: without it the limit could be skipped by leaving the field out.
		if in.Kind == "voice" && (in.DurationSec == nil || *in.DurationSec < 1 || *in.DurationSec > voiceMaxSec) {
			return nil, nil, httpx.Validation("durationSec", fmt.Sprintf("Voice messages can be up to %d seconds.", voiceMaxSec))
		}
		url, err := s.chatUpload(ctx, userID, in.UploadID, in.Kind)
		if err != nil {
			return nil, nil, err
		}
		return nil, &url, nil
	case "sticker":
		if in.StickerID == "" || len(in.StickerID) > 64 {
			return nil, nil, httpx.Validation("stickerId", "Choose a sticker.")
		}
		return &in.StickerID, nil, nil
	}
	return nil, nil, httpx.Validation("kind", "Send text, a photo, a voice message or a sticker.")
}

func (s *svc) postClubMessage(w http.ResponseWriter, r *http.Request) error {
	ctx, uid := r.Context(), me(r)
	id, err := core.PathID(r, "id")
	if err != nil {
		return err
	}
	var in messageInput
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if err := s.app.Require(ctx, s.app.DB, uid, "messages"); err != nil {
		return err
	}
	body, media, err := s.content(ctx, uid, &in, s.app.Cfg.Limits.ClubVoiceMaxSec)
	if err != nil {
		return err
	}
	var mentioned []string
	if in.Kind == "text" {
		var stripped string
		if mentioned, stripped, err = s.mentions(ctx, id, in.Text); err != nil {
			return err
		}
		if n := utf8.RuneCountInString(in.Text); n < 1 || n > s.app.Cfg.Limits.MessageMax {
			return httpx.Validation("text", fmt.Sprintf("Write 1 to %d characters.", s.app.Cfg.Limits.MessageMax))
		}
		// Safety check on the text without the mentions; an empty rest (only mentions) is fine.
		if err := core.CheckText(stripped, core.TextRule{}); err != nil {
			return err
		}
	}
	var msgID, clubName string
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		var role, status string
		var mutedUntil, last *time.Time
		var slow int
		var now time.Time
		// The membership row lock makes slow mode exact under concurrent sends.
		err := tx.QueryRow(ctx, `select m.role, m.status, m.muted_until, m.last_message_at, c.slow_mode_sec, c.name, now()
			from club_members m join clubs c on c.id = m.club_id
			where m.club_id = $1 and m.user_id = $2 and c.status = 'active' for update of m`, id, uid).Scan(&role, &status, &mutedUntil, &last, &slow, &clubName, &now)
		if core.IsNoRows(err) {
			var exists bool
			if err := tx.QueryRow(ctx, `select exists(select 1 from clubs where id = $1 and status = 'active')`, id).Scan(&exists); err != nil {
				return err
			}
			if !exists {
				return httpx.ErrNotFound
			}
			return httpx.ErrForbidden
		}
		if err != nil {
			return err
		}
		if status != "member" || !can(role, permChat) {
			return httpx.ErrForbidden
		}
		if mutedUntil != nil && mutedUntil.After(now) {
			return httpx.ErrD(http.StatusForbidden, "muted", "You're muted in this club for now.", map[string]any{"until": mutedUntil.UTC()})
		}
		// Slow mode applies to members; leaders and admins moderate and are exempt.
		if slow > 0 && role == "member" && last != nil {
			if wait := time.Duration(slow)*time.Second - now.Sub(*last); wait > 0 {
				retry := int((wait + time.Second - 1) / time.Second)
				return httpx.ErrD(http.StatusTooManyRequests, "slow_mode", fmt.Sprintf("Slow mode is on. Try again in %d seconds.", retry), map[string]int{"retryInSec": retry})
			}
		}
		if in.ReplyTo != nil {
			var ok bool
			if err := tx.QueryRow(ctx, `select exists(select 1 from club_messages where id = $1 and club_id = $2 and status = 'active')`, *in.ReplyTo, id).Scan(&ok); err != nil {
				return err
			}
			if !ok {
				return httpx.Validation("replyTo", "That message is gone.")
			}
		}
		if err := tx.QueryRow(ctx, `insert into club_messages(club_id, author_id, kind, body, media_url, duration_sec, reply_to)
			values($1,$2,$3,$4,$5,$6,$7) returning id`, id, uid, in.Kind, body, media, in.DurationSec, in.ReplyTo).Scan(&msgID); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `update club_members set last_message_at = now() where club_id = $1 and user_id = $2`, id, uid); err != nil {
			return err
		}
		if role == "leader" {
			_, err = tx.Exec(ctx, `update clubs set leader_active_at = now() where id = $1`, id)
		}
		return err
	})
	if err != nil {
		return err
	}
	msg, err := s.clubMessage(ctx, uid, msgID)
	if err != nil {
		return err
	}
	s.app.Go(func(ctx context.Context) {
		s.publishClubMessage(ctx, msgID, uid)
		for _, target := range mentioned {
			s.app.Notify(ctx, core.Notice{UserID: target, Kind: "reply", ActorID: uid, Text: "mentioned you in " + clubName + ".", TextHI: "ने " + clubName + " में आपका ज़िक्र किया।",
				Target: &core.Target{Type: "club", ID: id}, PrefKey: "clubMentions"})
		}
	})
	return httpx.OK(w, msg)
}

// postClubGift adds a "gift" line to a club's chat when one member sends
// another a gift from the club (core.App.ClubGift). body names the gift and
// the receiver; the sender is the author. Mute and slow mode do not apply: it
// is not a message the sender typed.
func (s *svc) postClubGift(ctx context.Context, clubID, fromID, body string) {
	var msgID string
	err := s.app.DB.QueryRow(ctx, `insert into club_messages(club_id, author_id, kind, body)
		select $1, $2, 'gift', $3 where exists(select 1 from club_members where club_id = $1 and user_id = $2 and status = 'member')
		returning id`, clubID, fromID, body).Scan(&msgID)
	if err != nil {
		if !core.IsNoRows(err) {
			slog.Warn("club gift line not posted", "club", clubID, "err", err)
		}
		return
	}
	s.publishClubMessage(ctx, msgID, fromID)
}

// removeClubMessage marks a message removed inside tx; ok is false when it was already gone.
func removeClubMessage(ctx context.Context, q core.Querier, clubID, msgID string) (bool, error) {
	tag, err := q.Exec(ctx, `update club_messages set status = 'removed' where id = $1 and club_id = $2 and status = 'active'`, msgID, clubID)
	return err == nil && tag.RowsAffected() > 0, err
}

func (s *svc) deleteClubMessage(w http.ResponseWriter, r *http.Request) error {
	ctx, uid := r.Context(), me(r)
	c, err := s.clubFor(r)
	if err != nil {
		return err
	}
	mid, err := core.PathID(r, "mid")
	if err != nil {
		return err
	}
	var author *string
	err = s.app.DB.QueryRow(ctx, `select author_id from club_messages where id = $1 and club_id = $2 and status = 'active'`, mid, c.ID).Scan(&author)
	if core.IsNoRows(err) {
		return httpx.ErrNotFound
	}
	if err != nil {
		return err
	}
	own := author != nil && *author == uid && c.role() != ""
	if !own && !can(c.role(), permModerate) {
		return httpx.ErrForbidden
	}
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		ok, err := removeClubMessage(ctx, tx, c.ID, mid)
		if err != nil || !ok || own {
			return err
		}
		return audit(ctx, tx, uid, "club.message.delete", "club_message", mid, map[string]any{"clubId": c.ID})
	})
	if err != nil {
		return err
	}
	s.app.Hub.Publish("club:"+c.ID, "club.message.removed", map[string]string{"id": mid, "clubId": c.ID})
	return httpx.NoContent(w)
}

func (s *svc) reactClubMessage(w http.ResponseWriter, r *http.Request) error {
	ctx, uid := r.Context(), me(r)
	c, err := s.clubFor(r)
	if err != nil {
		return err
	}
	mid, err := core.PathID(r, "mid")
	if err != nil {
		return err
	}
	if !can(c.role(), permChat) {
		return httpx.ErrForbidden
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
	var author *string
	err = s.app.DB.QueryRow(ctx, `select author_id from club_messages where id = $1 and club_id = $2 and status = 'active'`, mid, c.ID).Scan(&author)
	if core.IsNoRows(err) {
		return httpx.ErrNotFound
	}
	if err != nil {
		return err
	}
	if in.Emoji == nil {
		_, err = s.app.DB.Exec(ctx, `delete from club_message_reactions where message_id = $1 and user_id = $2`, mid, uid)
	} else {
		_, err = s.app.DB.Exec(ctx, `insert into club_message_reactions(message_id, user_id, emoji) values($1,$2,$3)
			on conflict (message_id, user_id) do update set emoji = excluded.emoji`, mid, uid, *in.Emoji)
	}
	if err != nil {
		return err
	}
	msg, err := s.clubMessage(ctx, uid, mid)
	if err != nil {
		return err
	}
	authorID := ""
	if author != nil {
		authorID = *author
	}
	// The same event carries the updated message; clients replace it by id.
	s.app.Go(func(ctx context.Context) { s.publishClubMessage(ctx, mid, authorID) })
	return httpx.OK(w, msg)
}
