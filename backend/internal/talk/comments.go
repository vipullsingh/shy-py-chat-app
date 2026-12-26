package talk

import (
	"context"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// Comment matches the Comment object in docs/api.md.
type Comment struct {
	ID        string          `json:"id"`
	TopicID   string          `json:"topicId"`
	Author    *core.UserBrief `json:"author"`
	ParentID  *string         `json:"parentId"`
	Text      *string         `json:"text"` // null when removed
	LikeCount int             `json:"likeCount"`
	LikedByMe bool            `json:"likedByMe"`
	CreatedAt time.Time       `json:"createdAt"`
	Replies   []Comment       `json:"replies,omitempty"`

	authorID *string
	removed  bool
}

const commentCols = `c.id, c.topic_id, c.author_id, c.parent_id, c.body, c.status, c.like_count, c.created_at,
	exists(select 1 from comment_likes l where l.comment_id = c.id and l.user_id = $1)`

// queryComments runs `select <commentCols> from comments c <tail>`; args[0] is the viewer.
// Removed comments come back with text and author null.
func (s *service) queryComments(ctx context.Context, q core.Querier, tail string, args ...any) ([]Comment, error) {
	rows, err := q.Query(ctx, `select `+commentCols+` from comments c `+tail, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var list []Comment
	var authors []string
	for rows.Next() {
		var c Comment
		var body, status string
		if err := rows.Scan(&c.ID, &c.TopicID, &c.authorID, &c.ParentID, &body, &status, &c.LikeCount, &c.CreatedAt, &c.LikedByMe); err != nil {
			return nil, err
		}
		if c.removed = status != "active"; !c.removed {
			c.Text = &body
			if c.authorID != nil {
				authors = append(authors, *c.authorID)
			}
		}
		list = append(list, c)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	rows.Close()
	briefs, err := s.app.Briefs(ctx, q, authors)
	if err != nil {
		return nil, err
	}
	for i := range list {
		if c := &list[i]; !c.removed && c.authorID != nil {
			c.Author = core.BriefPtr(briefs, *c.authorID)
		}
	}
	return list, nil
}

// notBlockedAuthor hides comments written by people the viewer has blocked or been blocked by.
var notBlockedAuthor = `(c.author_id is null or ` + core.NotBlockedSQL("c.author_id", "$1") + `)`

func (s *service) listComments(w http.ResponseWriter, r *http.Request) error {
	ctx, me := r.Context(), uid(r)
	id, err := core.PathID(r, "id")
	if err != nil {
		return err
	}
	if _, err := s.topicFor(ctx, s.app.DB, me, id); err != nil {
		return err
	}
	offset, limit := httpx.Page(r)
	// Newest first. A removed comment stays only while it still has replies under it.
	top, err := s.queryComments(ctx, s.app.DB, `where c.topic_id = $2 and c.parent_id is null and `+notBlockedAuthor+`
		and (c.status = 'active' or exists(select 1 from comments k where k.parent_id = c.id and k.status = 'active'))
		order by c.created_at desc, c.id limit $3 offset $4`, me, id, limit+1, offset)
	if err != nil {
		return err
	}
	next := ""
	if len(top) > limit {
		top, next = top[:limit], httpx.NextOffset(offset, limit, limit)
	}
	if len(top) > 0 {
		ids := make([]string, len(top))
		at := make(map[string]int, len(top))
		for i, c := range top {
			ids[i], at[c.ID] = c.ID, i
		}
		replies, err := s.queryComments(ctx, s.app.DB, `where c.parent_id = any($2::uuid[]) and c.status = 'active' and `+notBlockedAuthor+`
			order by c.created_at, c.id`, me, ids)
		if err != nil {
			return err
		}
		for _, rep := range replies {
			i := at[*rep.ParentID]
			top[i].Replies = append(top[i].Replies, rep)
		}
	}
	return httpx.OK(w, httpx.NewList(top, next))
}

func (s *service) createComment(w http.ResponseWriter, r *http.Request) error {
	ctx, me := r.Context(), uid(r)
	topicID, err := core.PathID(r, "id")
	if err != nil {
		return err
	}
	var in struct {
		Text     string  `json:"text"`
		ParentID *string `json:"parentId"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	in.Text = strings.TrimSpace(in.Text)
	if in.ParentID != nil && !core.IsUUID(*in.ParentID) {
		return httpx.Validation("parentId", "Unknown comment.")
	}
	t, err := s.topicFor(ctx, s.app.DB, me, topicID)
	if err != nil {
		return err
	}
	if t.Status != "active" {
		return httpx.Conflict("topic_closed", "This topic is closed.")
	}
	if !t.CommentsAllowed {
		return httpx.Conflict("comments_off", "Comments are turned off for this topic.")
	}
	if err := s.app.Require(ctx, s.app.DB, me, "posting"); err != nil {
		return err
	}
	if err := core.CheckText(in.Text, core.TextRule{Field: "text", Min: 1, Max: s.app.Cfg.Limits.CommentMax}); err != nil {
		return err
	}

	var id string
	var parentAuthor *string
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		if in.ParentID != nil {
			// One level of replies: a reply to a reply hangs under the same parent.
			var pTopic string
			var grand *string
			err := tx.QueryRow(ctx, `select topic_id, parent_id, author_id from comments where id = $1`, *in.ParentID).Scan(&pTopic, &grand, &parentAuthor)
			if core.IsNoRows(err) || (err == nil && pTopic != topicID) {
				return httpx.Validation("parentId", "Unknown comment.")
			}
			if err != nil {
				return err
			}
			if grand != nil {
				in.ParentID = grand
			}
		}
		if err := tx.QueryRow(ctx, `insert into comments(topic_id, author_id, parent_id, body) values($1,$2,$3,$4) returning id`,
			topicID, me, in.ParentID, in.Text).Scan(&id); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `update topics set comment_count = comment_count + 1 where id = $1`, topicID)
		return err
	})
	if err != nil {
		return err
	}
	list, err := s.queryComments(ctx, s.app.DB, `where c.id = $2`, me, id)
	if err != nil {
		return err
	}
	if len(list) == 0 {
		return httpx.ErrNotFound
	}
	c := list[0]

	topicAuthor := t.Author.ID
	s.app.Go(func(ctx context.Context) {
		// Live to everyone reading the topic, except people the author has a block with.
		hidden, _ := collect(ctx, s.app.DB, `select blocked_id::text from blocks where user_id = $1
			union select user_id::text from blocks where blocked_id = $1`, me)
		pub := c
		pub.LikedByMe = false
		s.app.Hub.Publish("topic:"+topicID, "comment.new", pub, hidden...)

		nick := s.nickname(ctx, me)
		target := &core.Target{Type: "topic", ID: topicID}
		if parentAuthor != nil && *parentAuthor != me {
			s.app.Notify(ctx, core.Notice{UserID: *parentAuthor, Kind: "reply", ActorID: me, Text: nick + " replied to your comment", TextHI: nick + " ने आपकी टिप्पणी का जवाब दिया",
				Target: target, GroupKey: "reply:" + *in.ParentID, PrefKey: "comments"})
		}
		if topicAuthor != me && (parentAuthor == nil || *parentAuthor != topicAuthor) {
			s.app.Notify(ctx, core.Notice{UserID: topicAuthor, Kind: "comment", ActorID: me, Text: nick + " commented on your topic", TextHI: nick + " ने आपके टॉपिक पर टिप्पणी की",
				Many:   many(nick, "commented on your topic", "ने आपके टॉपिक पर टिप्पणी की"),
				Target: target, GroupKey: "comment:topic:" + topicID, PrefKey: "comments"})
		}
	})
	return httpx.OK(w, c)
}

func (s *service) deleteComment(w http.ResponseWriter, r *http.Request) error {
	ctx, me := r.Context(), uid(r)
	id, err := core.PathID(r, "id")
	if err != nil {
		return err
	}
	var topicID string
	removed := false
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		var author *string
		var topicAuthor string
		err := tx.QueryRow(ctx, `select c.topic_id, c.author_id, t.author_id from comments c join topics t on t.id = c.topic_id where c.id = $1`, id).
			Scan(&topicID, &author, &topicAuthor)
		if core.IsNoRows(err) {
			return httpx.ErrNotFound
		}
		if err != nil {
			return err
		}
		if (author == nil || *author != me) && topicAuthor != me {
			return httpx.ErrForbidden
		}
		tag, err := tx.Exec(ctx, `update comments set status = 'removed' where id = $1 and status = 'active'`, id)
		if err != nil || tag.RowsAffected() == 0 {
			return err
		}
		removed = true
		_, err = tx.Exec(ctx, `update topics set comment_count = greatest(comment_count - 1, 0) where id = $1`, topicID)
		return err
	})
	if err != nil {
		return err
	}
	if removed {
		s.app.Hub.Publish("topic:"+topicID, "comment.removed", map[string]string{"id": id, "topicId": topicID})
	}
	return httpx.NoContent(w)
}

func (s *service) likeComment(on bool) httpx.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) error {
		ctx, me := r.Context(), uid(r)
		id, err := core.PathID(r, "id")
		if err != nil {
			return err
		}
		var topicID string
		err = s.app.DB.QueryRow(ctx, `select topic_id from comments where id = $1 and status = 'active'`, id).Scan(&topicID)
		if core.IsNoRows(err) {
			return httpx.ErrNotFound
		}
		if err != nil {
			return err
		}
		if _, err := s.topicFor(ctx, s.app.DB, me, topicID); err != nil {
			return err
		}
		out := likeState{LikedByMe: on}
		err = s.app.Tx(ctx, func(tx pgx.Tx) error {
			var tag interface{ RowsAffected() int64 }
			var err error
			if on {
				tag, err = tx.Exec(ctx, `insert into comment_likes(comment_id, user_id) values($1,$2) on conflict do nothing`, id, me)
			} else {
				tag, err = tx.Exec(ctx, `delete from comment_likes where comment_id = $1 and user_id = $2`, id, me)
			}
			if err != nil {
				return err
			}
			delta := int(tag.RowsAffected())
			if !on {
				delta = -delta
			}
			return tx.QueryRow(ctx, `update comments set like_count = greatest(like_count + $2, 0) where id = $1 returning like_count`, id, delta).Scan(&out.LikeCount)
		})
		if err != nil {
			return err
		}
		return httpx.OK(w, out)
	}
}

// othersEN words the rest of a grouped notice: "1 other" or "3 others".
func othersEN(n int) string {
	if n == 1 {
		return "1 other"
	}
	return strconv.Itoa(n) + " others"
}

// many words a grouped notice for "<name> and N others <did something>", in English and Hindi.
func many(nick, en, hi string) func(int) (string, string) {
	return func(others int) (string, string) {
		return fmt.Sprintf("%s and %s %s", nick, othersEN(others), en), fmt.Sprintf("%s और %d अन्य लोगों %s", nick, others, hi)
	}
}
