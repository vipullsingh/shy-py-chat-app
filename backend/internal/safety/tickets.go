package safety

import (
	"context"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// The staff side of grievances and support requests (P6). A grievance carries a
// deadline (IT Rules: resolved within 7 days), so the queue is ordered by it and
// each row says whether it is overdue. A reply closes the ticket and reaches the
// person as an Activity notice.

const ticketReplyMax = 2000

type adminTicket struct {
	ID        string     `json:"id"`
	Ticket    string     `json:"ticket"`
	Kind      string     `json:"kind"`
	UserID    *string    `json:"userId"`
	Subject   string     `json:"subject"`
	Text      string     `json:"text"`
	Email     *string    `json:"email"` // the contact address the person typed into the form, for staff only
	Status    string     `json:"status"`
	CreatedAt time.Time  `json:"createdAt"`
	DueAt     *time.Time `json:"dueAt"`
	Overdue   bool       `json:"overdue"`
	Reply     *string    `json:"reply"`
	RepliedAt *time.Time `json:"repliedAt"`
}

// adminTickets lists tickets, the ones due soonest first. ?kind=grievance|contact, ?status=open|closed (default open).
func (s *service) adminTickets(w http.ResponseWriter, r *http.Request) error {
	q := r.URL.Query()
	kind, status := q.Get("kind"), q.Get("status")
	if status == "" {
		status = "open"
	}
	if (kind != "" && kind != "grievance" && kind != "contact") || (status != "open" && status != "closed") {
		return httpx.Validation("kind", "Use kind grievance or contact, and status open or closed.")
	}
	offset, limit := httpx.Page(r)
	rows, err := s.app.DB.Query(r.Context(), `select id, ticket, kind, user_id::text, subject, body, email, status, created_at, due_at,
			status = 'open' and due_at is not null and due_at < now(), reply, replied_at
		from tickets where kind in ('grievance','contact') and ($1 = '' or kind = $1) and status = $2
		order by due_at nulls last, created_at, id offset $3 limit $4`, kind, status, offset, limit+1)
	if err != nil {
		return err
	}
	items, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (adminTicket, error) {
		var t adminTicket
		err := row.Scan(&t.ID, &t.Ticket, &t.Kind, &t.UserID, &t.Subject, &t.Text, &t.Email, &t.Status, &t.CreatedAt, &t.DueAt, &t.Overdue, &t.Reply, &t.RepliedAt)
		return t, err
	})
	if err != nil {
		return err
	}
	next := ""
	if len(items) > limit {
		items, next = items[:limit], httpx.NextOffset(offset, limit, limit)
	}
	var overdue int
	if err := s.app.DB.QueryRow(r.Context(), `select count(*) from tickets where kind in ('grievance','contact') and status = 'open' and due_at < now()`).Scan(&overdue); err != nil {
		return err
	}
	return httpx.OK(w, map[string]any{"items": items, "nextCursor": nullable(next), "overdue": overdue})
}

func nullable(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

// adminReplyTicket answers a ticket and closes it. A ticket is answered once.
func (s *service) adminReplyTicket(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	id, err := core.PathID(r, "id")
	if err != nil {
		return err
	}
	var in struct {
		Text string `json:"text"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	text := strings.TrimSpace(in.Text)
	if n := utf8.RuneCountInString(text); n == 0 || n > ticketReplyMax {
		return httpx.Validation("text", "Write a reply of up to 2000 characters.")
	}
	mod := httpx.UserID(ctx)
	var ticket, kind, lang string
	var userID *string
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `update tickets set reply = $2, replied_at = now(), replied_by = $3, status = 'closed'
			where id = $1 and kind in ('grievance','contact') and status = 'open' returning ticket, kind, user_id::text`, id, text, mod).Scan(&ticket, &kind, &userID)
		if core.IsNoRows(err) {
			return httpx.Conflict("ticket_closed", "This ticket is not open.")
		}
		if err != nil {
			return err
		}
		if userID != nil {
			if err := tx.QueryRow(ctx, `select coalesce((select app->>'language' from user_settings where user_id=$1), 'en')`, *userID).Scan(&lang); err != nil {
				return err
			}
		}
		// The audit log records that a reply was sent, never what it said.
		return s.audit(ctx, tx, mod, "ticket.reply", "ticket", id, map[string]any{"ticket": ticket, "kind": kind})
	})
	if err != nil {
		return err
	}
	if userID != nil {
		uid := *userID
		s.app.Go(func(ctx context.Context) {
			text := [2]string{"We replied to your request " + ticket + ". Tap to read it.", "हमने आपके अनुरोध " + ticket + " का जवाब दिया है। पढ़ने के लिए टैप करें।"}
			s.app.Notify(ctx, core.Notice{UserID: uid, Kind: "account", Text: pick(lang, text), Target: &core.Target{Type: "ticket", ID: id}})
		})
	}
	return httpx.OK(w, map[string]any{"id": id, "ticket": ticket, "status": "closed"})
}
