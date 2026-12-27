package safety

import (
	"net/http"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// Legal notices: court and government orders, each with its own deadline
// (LegalNoticeHours, 3 by default). Staff enter the notice, act on it with the
// usual tools, and record what was done. Nothing here is automatic: a notice
// never removes content or restricts anyone by itself.

const (
	legalRefMax     = 120
	legalSummaryMax = 4000
)

// legalTargets are the things a notice can point at; removable ones can be
// taken down while closing the notice.
var legalTargets = []string{"topic", "comment", "message", "club_message", "photo", "gift_note", "user", "club"}
var legalRemovable = []string{"topic", "comment", "message", "club_message", "photo", "gift_note"}

type legalNotice struct {
	ID          string     `json:"id"`
	Reference   string     `json:"reference"`
	Authority   string     `json:"authority"`
	Summary     string     `json:"summary"`
	TargetType  *string    `json:"targetType"`
	TargetID    *string    `json:"targetId"`
	ReceivedAt  time.Time  `json:"receivedAt"`
	DueAt       time.Time  `json:"dueAt"`
	Overdue     bool       `json:"overdue"`
	Status      string     `json:"status"`
	ActionTaken *string    `json:"actionTaken"`
	ClosedAt    *time.Time `json:"closedAt"`
}

const legalCols = `id, reference, authority, summary, target_type, target_id, received_at, due_at,
	status = 'open' and due_at < now(), status, action_taken, closed_at`

func scanLegal(row pgx.CollectableRow) (legalNotice, error) {
	var n legalNotice
	err := row.Scan(&n.ID, &n.Reference, &n.Authority, &n.Summary, &n.TargetType, &n.TargetID, &n.ReceivedAt, &n.DueAt,
		&n.Overdue, &n.Status, &n.ActionTaken, &n.ClosedAt)
	return n, err
}

func (s *service) adminLegal(w http.ResponseWriter, r *http.Request) error {
	status := r.URL.Query().Get("status")
	if status == "" {
		status = "open"
	}
	if status != "open" && status != "done" {
		return httpx.Validation("status", "Use status open or done.")
	}
	offset, limit := httpx.Page(r)
	// Open notices: soonest deadline first. Done ones: most recently closed first.
	order := `due_at, id`
	if status == "done" {
		order = `closed_at desc, id`
	}
	rows, err := s.app.DB.Query(r.Context(), `select `+legalCols+` from legal_notices where status = $1 order by `+order+` offset $2 limit $3`, status, offset, limit+1)
	if err != nil {
		return err
	}
	items, err := pgx.CollectRows(rows, scanLegal)
	if err != nil {
		return err
	}
	next := ""
	if len(items) > limit {
		items, next = items[:limit], httpx.NextOffset(offset, limit, limit)
	}
	var overdue int
	if err := s.app.DB.QueryRow(r.Context(), `select count(*) from legal_notices where status = 'open' and due_at < now()`).Scan(&overdue); err != nil {
		return err
	}
	return httpx.OK(w, map[string]any{"items": httpx.NewList(items, "").Items, "nextCursor": nullable(next), "overdue": overdue})
}

func (s *service) adminAddLegal(w http.ResponseWriter, r *http.Request) error {
	ctx, mod := r.Context(), httpx.UserID(r.Context())
	var in struct {
		Reference  string     `json:"reference"`
		Authority  string     `json:"authority"`
		Summary    string     `json:"summary"`
		TargetType string     `json:"targetType"`
		TargetID   string     `json:"targetId"`
		ReceivedAt *time.Time `json:"receivedAt"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	in.Reference, in.Authority, in.Summary = strings.TrimSpace(in.Reference), strings.TrimSpace(in.Authority), strings.TrimSpace(in.Summary)
	switch {
	case in.Reference == "" || utf8.RuneCountInString(in.Reference) > legalRefMax:
		return httpx.Validation("reference", "Enter the notice's reference number.")
	case in.Authority == "" || utf8.RuneCountInString(in.Authority) > legalRefMax:
		return httpx.Validation("authority", "Enter who issued the notice.")
	case in.Summary == "" || utf8.RuneCountInString(in.Summary) > legalSummaryMax:
		return httpx.Validation("summary", "Describe what the notice orders.")
	}
	var targetType, targetID *string
	if in.TargetType != "" || in.TargetID != "" {
		if !slices.Contains(legalTargets, in.TargetType) || !core.IsUUID(in.TargetID) {
			return httpx.Validation("targetType", "Choose what the notice is about and give its id, or leave both empty.")
		}
		targetType, targetID = &in.TargetType, &in.TargetID
	}
	// The clock starts when the notice was received, which may be before it is entered here.
	received := s.app.Now()
	if in.ReceivedAt != nil {
		if in.ReceivedAt.After(received.Add(time.Minute)) {
			return httpx.Validation("receivedAt", "The time received cannot be in the future.")
		}
		received = *in.ReceivedAt
	}
	due := received.Add(time.Duration(s.app.Cfg.Limits.LegalNoticeHours) * time.Hour)
	var out legalNotice
	err := s.app.Tx(ctx, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `insert into legal_notices(reference, authority, summary, target_type, target_id, received_at, due_at, created_by)
			values($1,$2,$3,$4,$5,$6,$7,$8) returning `+legalCols, in.Reference, in.Authority, in.Summary, targetType, targetID, received, due, mod)
		if err != nil {
			return err
		}
		if out, err = pgx.CollectExactlyOneRow(rows, scanLegal); err != nil {
			return err
		}
		// The audit log carries the reference, never the notice text.
		return s.audit(ctx, tx, mod, "legal.add", "legal_notice", out.ID, map[string]any{"reference": in.Reference})
	})
	if err != nil {
		return err
	}
	return httpx.OK(w, out)
}

// adminCloseLegal records what was done about a notice. With removeContent
// the content it points at is taken down in the same step.
func (s *service) adminCloseLegal(w http.ResponseWriter, r *http.Request) error {
	ctx, mod := r.Context(), httpx.UserID(r.Context())
	id, err := core.PathID(r, "id")
	if err != nil {
		return err
	}
	var in struct {
		ActionTaken   string `json:"actionTaken"`
		RemoveContent bool   `json:"removeContent"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	in.ActionTaken = strings.TrimSpace(in.ActionTaken)
	if n := utf8.RuneCountInString(in.ActionTaken); n < 3 || n > legalSummaryMax {
		return httpx.Validation("actionTaken", "Say what was done about this notice.")
	}
	var out legalNotice
	var removed *removedContent
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `update legal_notices set status = 'done', action_taken = $2, closed_by = $3, closed_at = now()
			where id = $1 and status = 'open' returning `+legalCols, id, in.ActionTaken, mod)
		if err != nil {
			return err
		}
		out, err = pgx.CollectExactlyOneRow(rows, scanLegal)
		if core.IsNoRows(err) {
			return httpx.Conflict("already_closed", "This notice is already closed.")
		}
		if err != nil {
			return err
		}
		if in.RemoveContent {
			if out.TargetType == nil || out.TargetID == nil || !slices.Contains(legalRemovable, *out.TargetType) {
				return httpx.Conflict("nothing_to_remove", "This notice does not point at content that can be removed here.")
			}
			if removed, err = removeTarget(ctx, tx, *out.TargetType, *out.TargetID, "legal"); err != nil {
				return err
			}
		}
		return s.audit(ctx, tx, mod, "legal.close", "legal_notice", id, map[string]any{"reference": out.Reference, "removedContent": in.RemoveContent})
	})
	if err != nil {
		return err
	}
	if removed != nil {
		s.app.Hub.Publish(removed.channel, removed.event, map[string]string{"id": removed.id, removed.parentKey: removed.parentID})
	}
	return httpx.OK(w, out)
}
