package account

import (
	"context"
	"crypto/rand"
	"fmt"
	"math/big"
	"net/http"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// P9 Account: sign-in methods, devices, data export, break, deletion; plus
// the Grievance Officer and Contact us forms of P6.

// Exporter builds and delivers a copy of a user's data ("download my data").
// The default (archiveExporter, export.go) builds a zip on this server.
type Exporter interface {
	Queue(ctx context.Context, userID, ticket string) error
}

const (
	ticketSubjectMax = 120
	ticketTextMax    = 2000
	deleteReasonMax  = 500
	deviceFieldMax   = 100
	pushTokenMax     = 4096
)

// ---------- devices ----------

func (s *svc) registerDevice(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Platform   string `json:"platform"`
		PushToken  string `json:"pushToken"`
		Model      string `json:"model"`
		AppVersion string `json:"appVersion"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if !slices.Contains([]string{"ios", "android", "web"}, in.Platform) {
		return httpx.Validation("platform", "Use ios, android or web.")
	}
	if len(in.PushToken) > pushTokenMax || utf8.RuneCountInString(in.Model) > deviceFieldMax || utf8.RuneCountInString(in.AppVersion) > deviceFieldMax {
		return httpx.Validation("device", "Too long.")
	}
	ctx := r.Context()
	id := uid(r)
	var token *string
	if in.PushToken != "" {
		token = &in.PushToken
	}
	var sid *string
	if v := httpx.SessionID(ctx); core.IsUUID(v) {
		sid = &v
	}
	var deviceID string
	err := s.app.Tx(ctx, func(tx pgx.Tx) error {
		if token != nil {
			// A push token belongs to one phone: whoever signed in last on it gets the pushes.
			if _, err := tx.Exec(ctx, `update devices set push_token = null where push_token = $1 and user_id <> $2`, token, id); err != nil {
				return err
			}
		}
		err := tx.QueryRow(ctx, `select d.id from devices d where d.user_id = $1
			and (d.id = (select device_id from sessions where id = $2 and user_id = $1) or ($3::text is not null and d.push_token = $3))
			order by d.last_seen_at desc limit 1`, id, sid, token).Scan(&deviceID)
		switch {
		case core.IsNoRows(err):
			err = tx.QueryRow(ctx, `insert into devices(user_id, platform, push_token, model, app_version) values($1,$2,$3,$4,$5) returning id`,
				id, in.Platform, token, in.Model, in.AppVersion).Scan(&deviceID)
		case err == nil:
			_, err = tx.Exec(ctx, `update devices set platform=$2, push_token=$3, model=$4, app_version=$5, last_seen_at=now() where id=$1`,
				deviceID, in.Platform, token, in.Model, in.AppVersion)
		}
		if err != nil {
			return err
		}
		if sid != nil {
			_, err = tx.Exec(ctx, `update sessions set device_id=$3 where id=$2 and user_id=$1`, id, sid, deviceID)
		}
		return err
	})
	if err != nil {
		return err
	}
	return httpx.OK(w, map[string]string{"deviceId": deviceID})
}

type signInMethod struct {
	Kind     string `json:"kind"`
	Label    string `json:"label"`
	Verified bool   `json:"verified"`
}

type accountDevice struct {
	ID         string    `json:"id"`
	Model      string    `json:"model"`
	Platform   string    `json:"platform"`
	LastSeenAt time.Time `json:"lastSeenAt"`
	Current    bool      `json:"current"`
}

type deletion struct {
	ScheduledFor time.Time `json:"scheduledFor"`
}

func (s *svc) getAccount(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	id := uid(r)
	methods := []signInMethod{}
	rows, err := s.app.DB.Query(ctx, `select kind, value, verified from identities where user_id=$1 order by created_at`, id)
	if err != nil {
		return err
	}
	for rows.Next() {
		var m signInMethod
		var value string
		if err := rows.Scan(&m.Kind, &value, &m.Verified); err != nil {
			rows.Close()
			return err
		}
		switch m.Kind {
		case "phone", "email":
			m.Label = maskTarget(m.Kind, value)
		case "google":
			m.Label = "Google"
		case "apple":
			m.Label = "Apple"
		}
		methods = append(methods, m)
	}
	if rows.Close(); rows.Err() != nil {
		return rows.Err()
	}

	// One entry per signed-in session; the id is what DELETE /account/devices/{id} takes.
	var sid *string
	if v := httpx.SessionID(ctx); core.IsUUID(v) {
		sid = &v
	}
	rows, err = s.app.DB.Query(ctx, `select x.id, coalesce(d.model, ''), coalesce(d.platform, ''),
			greatest(x.last_used_at, coalesce(d.last_seen_at, x.last_used_at)), coalesce(x.id = $2::uuid, false)
		from sessions x left join devices d on d.id = x.device_id
		where x.user_id = $1 and x.revoked_at is null order by 5 desc, 4 desc`, id, sid)
	if err != nil {
		return err
	}
	devices, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (accountDevice, error) {
		var d accountDevice
		err := row.Scan(&d.ID, &d.Model, &d.Platform, &d.LastSeenAt, &d.Current)
		d.LastSeenAt = d.LastSeenAt.UTC()
		return d, err
	})
	if err != nil {
		return err
	}
	if devices == nil {
		devices = []accountDevice{}
	}
	del, err := s.pendingDeletion(ctx, id)
	if err != nil {
		return err
	}
	return httpx.OK(w, map[string]any{"methods": methods, "devices": devices, "deletion": del})
}

func (s *svc) pendingDeletion(ctx context.Context, userID string) (*deletion, error) {
	var at *time.Time
	if err := s.app.DB.QueryRow(ctx, `select delete_scheduled_for from users where id=$1`, userID).Scan(&at); err != nil {
		return nil, err
	}
	if at == nil {
		return nil, nil
	}
	return &deletion{ScheduledFor: at.UTC()}, nil
}

// removeDevice logs one device (session) out.
func (s *svc) removeDevice(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	sid, err := core.PathID(r, "id")
	if err != nil {
		return err
	}
	var ok bool
	if err := s.app.DB.QueryRow(ctx, `select exists(select 1 from sessions where id=$2 and user_id=$1 and revoked_at is null)`, uid(r), sid).Scan(&ok); err != nil {
		return err
	}
	if !ok {
		return httpx.ErrNotFound
	}
	if err := s.revokeSessions(ctx, s.app.DB, `id = $2`, uid(r), sid); err != nil {
		return err
	}
	return httpx.NoContent(w)
}

// ---------- export, break, deletion ----------

// takeBreak hides the profile and stops notifications until the next sign-in.
func (s *svc) takeBreak(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	id := uid(r)
	err := s.app.Tx(ctx, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `update users set status='break', available_until=null, updated_at=now() where id=$1 and status in ('active','break')`, id)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return httpx.Conflict("not_allowed", "You can't take a break while your account is restricted.")
		}
		return s.revokeSessions(ctx, tx, `true`, id)
	})
	if err != nil {
		return err
	}
	s.app.Hub.Kick(id)
	return httpx.NoContent(w)
}

// deleteAccount schedules erasure after the cancellation window (14 days).
// The profile is hidden at once; other devices are signed out. Banned users
// may delete too, and stay banned if they cancel.
func (s *svc) deleteAccount(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Reason string `json:"reason"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	reason := strings.TrimSpace(in.Reason)
	if utf8.RuneCountInString(reason) > deleteReasonMax {
		return httpx.Validation("reason", "Too long.")
	}
	ctx := r.Context()
	id := uid(r)
	// "Sign in again, then confirm" (P9): only a session that was opened by a
	// sign-in in the last few minutes may delete the account. Refreshing a token
	// keeps the session's age, so an old or stolen session cannot do it.
	var fresh bool
	if sid := httpx.SessionID(ctx); core.IsUUID(sid) {
		err := s.app.DB.QueryRow(ctx, `select created_at > now() - make_interval(mins => $3) from sessions
			where id=$1 and user_id=$2 and revoked_at is null`, sid, id, s.app.Cfg.Limits.ReauthMinutes).Scan(&fresh)
		if err != nil && !core.IsNoRows(err) {
			return err
		}
	}
	if !fresh {
		return httpx.Err(http.StatusForbidden, "reauth_required", "Sign in again to delete your account.")
	}
	var at time.Time
	err := s.app.Tx(ctx, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `update users set
				delete_scheduled_for = coalesce(delete_scheduled_for, now() + make_interval(days => $2)),
				status = case when status = 'active' then 'break' else status end,
				available_until = null, updated_at = now()
			where id=$1 returning delete_scheduled_for`, id, s.app.Cfg.Limits.AccountDeleteDays).Scan(&at)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `insert into audit_log(actor_id, action, target_type, target_id, data)
			values($1::uuid, 'account_delete_requested', 'user', $1::uuid::text, jsonb_build_object('reason', $2::text))`, id, reason); err != nil {
			return err
		}
		if sid := httpx.SessionID(ctx); core.IsUUID(sid) {
			return s.revokeSessions(ctx, tx, `id <> $2`, id, sid)
		}
		return s.revokeSessions(ctx, tx, `true`, id)
	})
	if err != nil {
		return err
	}
	return httpx.OK(w, deletion{ScheduledFor: at.UTC()})
}

func (s *svc) cancelDelete(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	id := uid(r)
	err := s.app.Tx(ctx, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `update users set delete_scheduled_for = null,
				status = case when status = 'break' then 'active' else status end, updated_at = now()
			where id=$1 and delete_scheduled_for is not null and status <> 'deleted'`, id)
		if err != nil || tag.RowsAffected() == 0 {
			return err
		}
		_, err = tx.Exec(ctx, `insert into audit_log(actor_id, action, target_type, target_id) values($1::uuid, 'account_delete_cancelled', 'user', $1::uuid::text)`, id)
		return err
	})
	if err != nil {
		return err
	}
	return httpx.NoContent(w)
}

// ---------- tickets ----------

// newTicket stores a ticket and returns its public number, e.g. GRV-261226-483920.
func (s *svc) newTicket(ctx context.Context, userID *string, kind, prefix, subject, body string, email *string) (string, error) {
	for range 10 {
		n, err := rand.Int(rand.Reader, big.NewInt(1_000_000))
		if err != nil {
			return "", err
		}
		ticket := fmt.Sprintf("%s-%s-%06d", prefix, s.app.Now().In(india).Format("060102"), n.Int64())
		// A grievance must be resolved within GrievanceDays (IT Rules): the deadline is stored with it.
		tag, err := s.app.DB.Exec(ctx, `insert into tickets(user_id, kind, subject, body, email, ticket, due_at)
			values($1,$2,$3,$4,$5,$6, case when $2 = 'grievance' then now() + make_interval(days => $7) end)
			on conflict (ticket) do nothing`, userID, kind, subject, body, email, ticket, s.app.Cfg.Limits.GrievanceDays)
		if err != nil {
			return "", err
		}
		if tag.RowsAffected() == 1 {
			return ticket, nil
		}
	}
	return "", fmt.Errorf("could not allocate a ticket number")
}

type ticketIn struct {
	Subject string `json:"subject"`
	Text    string `json:"text"`
	Email   string `json:"email"`
}

func (s *svc) ticket(w http.ResponseWriter, r *http.Request, kind, prefix string) error {
	var in ticketIn
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	subject, text := strings.TrimSpace(in.Subject), strings.TrimSpace(in.Text)
	if n := utf8.RuneCountInString(subject); n == 0 || n > ticketSubjectMax {
		return httpx.Validation("subject", fmt.Sprintf("Write a subject of up to %d characters.", ticketSubjectMax))
	}
	if n := utf8.RuneCountInString(text); n == 0 || n > ticketTextMax {
		return httpx.Validation("text", fmt.Sprintf("Write up to %d characters.", ticketTextMax))
	}
	var email *string
	if in.Email != "" {
		e, err := normalizeEmail(in.Email)
		if err != nil {
			return err
		}
		email = &e
	}
	id := uid(r)
	ticket, err := s.newTicket(r.Context(), &id, kind, prefix, subject, text, email)
	if err != nil {
		return err
	}
	return httpx.OK(w, map[string]string{"ticket": ticket})
}

// grievance files a complaint to the Grievance Officer (resolved within 7 days, IT Rules).
func (s *svc) grievance(w http.ResponseWriter, r *http.Request) error {
	return s.ticket(w, r, "grievance", "GRV")
}

// contact reaches support; it works for restricted and banned accounts too.
func (s *svc) contact(w http.ResponseWriter, r *http.Request) error {
	return s.ticket(w, r, "contact", "SUP")
}

// MyTicket is one of the person's own complaints or support requests, with the staff reply once there is one.
type MyTicket struct {
	Ticket    string     `json:"ticket"`
	Kind      string     `json:"kind"` // grievance | contact
	Subject   string     `json:"subject"`
	Text      string     `json:"text"`
	Status    string     `json:"status"` // open | closed
	CreatedAt time.Time  `json:"createdAt"`
	DueAt     *time.Time `json:"dueAt"`
	Reply     *string    `json:"reply"`
	RepliedAt *time.Time `json:"repliedAt"`
}

// myTickets lists the person's complaints and support requests, newest first.
func (s *svc) myTickets(w http.ResponseWriter, r *http.Request) error {
	offset, limit := httpx.Page(r)
	rows, err := s.app.DB.Query(r.Context(), `select ticket, kind, subject, body, status, created_at, due_at, reply, replied_at
		from tickets where user_id = $1 and kind in ('grievance','contact') order by created_at desc, id offset $2 limit $3`, uid(r), offset, limit+1)
	if err != nil {
		return err
	}
	items, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (MyTicket, error) {
		var t MyTicket
		err := row.Scan(&t.Ticket, &t.Kind, &t.Subject, &t.Text, &t.Status, &t.CreatedAt, &t.DueAt, &t.Reply, &t.RepliedAt)
		return t, err
	})
	if err != nil {
		return err
	}
	next := ""
	if len(items) > limit {
		items, next = items[:limit], httpx.NextOffset(offset, limit, limit)
	}
	return httpx.OK(w, httpx.NewList(items, next))
}
