package safety

import (
	"context"
	"net/http"

	"github.com/jackc/pgx/v5"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// endedCall / closedRequest are the minimal realtime notices this package
// sends. The full Call and TalkRequest objects belong to the talk package, so
// only the fields a client needs to close its screen are sent (documented deviation).
type endedCall struct {
	ID        string `json:"id"`
	Status    string `json:"status"`
	EndReason string `json:"endReason"`
	users     []string
	room      string
}
type closedRequest struct {
	ID     string `json:"id"`
	Status string `json:"status"`
	users  []string
}

func (s *service) putBlock(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	uid := httpx.UserID(ctx)
	other, err := core.PathID(r, "userId")
	if err != nil {
		return err
	}
	var in struct {
		AlsoReport bool `json:"alsoReport"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if other == uid {
		return httpx.Validation("userId", "You can't block yourself.")
	}
	var exists bool
	if err := s.app.DB.QueryRow(ctx, `select exists(select 1 from users where id=$1)`, other).Scan(&exists); err != nil {
		return err
	}
	if !exists {
		return httpx.ErrNotFound
	}
	if err := s.block(ctx, uid, other); err != nil {
		return err
	}
	if in.AlsoReport {
		req := reportReq{Reason: "other"}
		req.Target.Type, req.Target.ID = "profile", other
		if _, _, err := s.createReport(ctx, uid, req); err != nil {
			return err
		}
	}
	return httpx.NoContent(w)
}

// block takes effect at once (R2): in one transaction it stores the block,
// removes Faves both ways, cancels waiting talk requests between the two and
// ends any call between them. The blocked person gets no notification.
func (s *service) block(ctx context.Context, uid, other string) error {
	var calls []endedCall
	var reqs []closedRequest
	err := s.app.Tx(ctx, func(tx pgx.Tx) error {
		calls, reqs = nil, nil
		if _, err := tx.Exec(ctx, `insert into blocks(user_id, blocked_id) values($1,$2) on conflict do nothing`, uid, other); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `delete from faves where (user_id=$1 and fave_id=$2) or (user_id=$2 and fave_id=$1)`, uid, other); err != nil {
			return err
		}
		var err error
		if reqs, err = closeRequests(ctx, tx, `((from_id=$1 and to_id=$2) or (from_id=$2 and to_id=$1))`, uid, other); err != nil {
			return err
		}
		calls, err = endCalls(ctx, tx, "blocked", uid, `((user_a=$3 and user_b=$4) or (user_a=$4 and user_b=$3))`, uid, other)
		return err
	})
	if err != nil {
		return err
	}
	s.announceClosed(ctx, calls, reqs)
	return nil
}

// closeRequests cancels waiting talk requests matching cond ($1, $2 are args).
// Only waiting requests change: final states never change.
func closeRequests(ctx context.Context, tx pgx.Tx, cond string, args ...any) ([]closedRequest, error) {
	rows, err := tx.Query(ctx, `update talk_requests set status='cancelled', closed_at=now()
		where status='waiting' and `+cond+` returning id, from_id, to_id`, args...)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (closedRequest, error) {
		c := closedRequest{Status: "cancelled", users: make([]string, 2)}
		err := row.Scan(&c.ID, &c.users[0], &c.users[1])
		return c, err
	})
}

// endCalls ends every live call matching cond ($1 = reason, $2 = ended_by; cond uses $3…).
func endCalls(ctx context.Context, tx pgx.Tx, reason string, endedBy any, cond string, args ...any) ([]endedCall, error) {
	rows, err := tx.Query(ctx, `update calls set status='ended', ended_at=now(), end_reason=$1, ended_by=$2
		where status <> 'ended' and `+cond+` returning id, user_a, user_b, room`, append([]any{reason, endedBy}, args...)...)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (endedCall, error) {
		c := endedCall{Status: "ended", EndReason: reason, users: make([]string, 2)}
		err := row.Scan(&c.ID, &c.users[0], &c.users[1], &c.room)
		return c, err
	})
}

// announceClosed tells both sides, after commit, that their call or request is over.
func (s *service) announceClosed(ctx context.Context, calls []endedCall, reqs []closedRequest) {
	seen := map[string]bool{}
	for _, c := range calls {
		// The blocked person is never told (PRD R2): on the wire a block looks like an ordinary hang-up.
		if c.EndReason == "blocked" {
			c.EndReason = "peer_hangup"
		}
		s.app.EndMedia(c.room) // the block or the moderator action cuts the audio at once
		s.app.Hub.SendMany(c.users, "call.updated", c)
		seen[c.users[0]], seen[c.users[1]] = true, true
	}
	for _, q := range reqs {
		s.app.Hub.SendMany(q.users, "request.updated", q)
		seen[q.users[0]], seen[q.users[1]] = true, true
	}
	for id := range seen {
		s.app.SendBadges(ctx, id)
	}
}

// deleteBlock undoes a block. Faves are not restored.
func (s *service) deleteBlock(w http.ResponseWriter, r *http.Request) error {
	other, err := core.PathID(r, "userId")
	if err != nil {
		return err
	}
	if _, err := s.app.DB.Exec(r.Context(), `delete from blocks where user_id=$1 and blocked_id=$2`, httpx.UserID(r.Context()), other); err != nil {
		return err
	}
	return httpx.NoContent(w)
}
