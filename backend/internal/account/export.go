package account

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"time"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// "Download my data" (P9). A request builds a zip of JSON files in the
// background, tells the person in Activity when it is ready, and serves it from
// an unguessable link until it expires. The archive holds what the person
// gave ShyPy or did here. It never holds what others said about them: reports
// against them and their reporters, other people's ratings, or anyone else's
// phone number or email.

var reExportKey = regexp.MustCompile(`^[0-9a-f]{48}$`)

// exportFiles lists the archive's files. Each query takes the user id as $1 and
// returns one JSON value per row. Whole rows are exported, minus columns that
// are secrets or that point at other people's private actions.
var exportFiles = []struct {
	name, sql string
	one       bool // a single object, not a list
}{
	{"profile.json", `select to_jsonb(u) - 'role' from users u where u.id = $1`, true},
	{"settings.json", `select to_jsonb(x) - 'user_id' from user_settings x where x.user_id = $1`, true},
	{"sign_in_methods.json", `select to_jsonb(x) - 'user_id' from identities x where x.user_id = $1 order by x.created_at`, false},
	{"consents.json", `select to_jsonb(x) - 'user_id' from consents x where x.user_id = $1`, false},
	{"devices.json", `select to_jsonb(x) - 'user_id' - 'push_token' from devices x where x.user_id = $1`, false},
	{"photos.json", `select to_jsonb(x) - 'user_id' from photos x where x.user_id = $1`, false},
	{"topics.json", `select to_jsonb(x) - 'author_id' from topics x where x.author_id = $1 order by x.created_at`, false},
	{"comments.json", `select to_jsonb(x) - 'author_id' from comments x where x.author_id = $1 order by x.created_at`, false},
	{"messages_sent.json", `select to_jsonb(x) - 'sender_id' from messages x where x.sender_id = $1 order by x.created_at`, false},
	{"club_messages_sent.json", `select to_jsonb(x) - 'author_id' from club_messages x where x.author_id = $1 order by x.created_at`, false},
	{"clubs.json", `select to_jsonb(x) - 'user_id' from club_members x where x.user_id = $1`, false},
	{"calls.json", `select to_jsonb(x) - 'room' from calls x where x.user_a = $1 or x.user_b = $1 order by x.created_at`, false},
	{"talk_requests_sent.json", `select to_jsonb(x) - 'from_id' from talk_requests x where x.from_id = $1 order by x.created_at`, false},
	{"ratings_given.json", `select to_jsonb(x) - 'from_id' from ratings x where x.from_id = $1`, false},
	{"faves.json", `select to_jsonb(x) - 'user_id' from faves x where x.user_id = $1`, false},
	{"blocks.json", `select to_jsonb(x) - 'user_id' from blocks x where x.user_id = $1`, false},
	{"coin_ledger.json", `select to_jsonb(x) - 'user_id' from coin_ledger x where x.user_id = $1 order by x.created_at`, false},
	{"purchases.json", `select to_jsonb(x) - 'user_id' from purchases x where x.user_id = $1 order by x.created_at`, false},
	{"gifts_sent.json", `select to_jsonb(x) - 'from_id' from user_gifts x where x.from_id = $1 order by x.created_at`, false},
	{"gifts_received.json", `select to_jsonb(x) - 'to_id' from user_gifts x where x.to_id = $1 order by x.created_at`, false},
	{"reports_you_made.json", `select to_jsonb(x) - 'reporter_id' - 'moderator_id' - 'evidence' from reports x where x.reporter_id = $1 order by x.created_at`, false},
	{"restrictions.json", `select to_jsonb(x) - 'user_id' - 'moderator_id' - 'report_id' from restrictions x where x.user_id = $1 order by x.created_at`, false},
	{"appeals.json", `select to_jsonb(x) - 'user_id' - 'moderator_id' from appeals x where x.user_id = $1 order by x.created_at`, false},
	{"tickets.json", `select to_jsonb(x) - 'user_id' - 'replied_by' from tickets x where x.user_id = $1 order by x.created_at`, false},
}

const exportReadme = `ShyPy: a copy of your data

Each file is JSON. Ids such as "fave_id" or "user_b" are the ShyPy ids of other
people; their names, phone numbers and emails are not included. What other
people reported or rated about you is not included either.

The download link stops working when the archive expires. Ask again in
Settings > Account for a fresh copy.
`

// archiveExporter is the default Exporter: it builds the archive on this server.
type archiveExporter struct{ s *svc }

func (e archiveExporter) Queue(ctx context.Context, userID, ticket string) error {
	raw := make([]byte, 24)
	if _, err := rand.Read(raw); err != nil {
		return err
	}
	key := hex.EncodeToString(raw)
	var id string
	if err := e.s.app.DB.QueryRow(ctx, `insert into exports(user_id, ticket, key) values($1,$2,$3) returning id`, userID, ticket, key).Scan(&id); err != nil {
		return err
	}
	e.s.app.Go(func(ctx context.Context) { e.s.buildExport(ctx, id, userID, key) })
	return nil
}

func (s *svc) exportPath(key string) string { return filepath.Join(s.exportDir, key+".zip") }

// archiveKey is the archive's name in the private bucket.
func archiveKey(key string) string { return key + ".zip" }

// buildExport writes the archive and marks the export ready, or failed.
func (s *svc) buildExport(ctx context.Context, id, userID, key string) {
	size, err := s.writeExport(ctx, userID, key)
	if err != nil {
		slog.Error("data export failed", "export", id, "err", err)
		s.removeExports([]string{key})
		_, _ = s.app.DB.Exec(ctx, `update exports set status = 'failed' where id = $1`, id)
		return
	}
	days := s.app.Limits().ExportDays
	if _, err := s.app.DB.Exec(ctx, `update exports set status = 'ready', size = $2, ready_at = now(),
		expires_at = now() + make_interval(days => $3) where id = $1`, id, size, days); err != nil {
		slog.Error("data export: mark ready", "export", id, "err", err)
		return
	}
	var lang string
	_ = s.app.DB.QueryRow(ctx, `select coalesce((select app->>'language' from user_settings where user_id=$1), 'en')`, userID).Scan(&lang)
	text := fmt.Sprintf("Your data is ready to download. The link works for %d days.", days)
	if lang == "hi" {
		text = fmt.Sprintf("आपका डेटा डाउनलोड के लिए तैयार है। लिंक %d दिन तक चलेगा।", days)
	}
	s.app.Notify(ctx, core.Notice{UserID: userID, Kind: "account", Text: text, Target: &core.Target{Type: "export", ID: id}})
}

// writeExport builds the archive and stores it: in the private bucket when
// object storage is on, else on local disk. It returns the archive's size.
func (s *svc) writeExport(ctx context.Context, userID, key string) (int64, error) {
	var buf bytes.Buffer
	if err := s.zipExport(ctx, userID, &buf); err != nil {
		return 0, err
	}
	if s.archives != nil {
		_, err := s.archives.Put(ctx, archiveKey(key), buf.Bytes(), "application/zip")
		return int64(buf.Len()), err
	}
	if err := os.MkdirAll(s.exportDir, 0o700); err != nil {
		return 0, err
	}
	f, err := os.OpenFile(s.exportPath(key), os.O_CREATE|os.O_WRONLY|os.O_EXCL, 0o600)
	if err != nil {
		return 0, err
	}
	if _, err := f.Write(buf.Bytes()); err != nil {
		f.Close()
		return 0, err
	}
	return int64(buf.Len()), f.Close()
}

// zipExport writes the person's archive to out.
func (s *svc) zipExport(ctx context.Context, userID string, dst io.Writer) error {
	zw := zip.NewWriter(dst)
	w, err := zw.Create("README.txt")
	if err != nil {
		return err
	}
	if _, err := w.Write([]byte(exportReadme)); err != nil {
		return err
	}
	for _, file := range exportFiles {
		rows, err := s.app.DB.Query(ctx, file.sql, userID)
		if err != nil {
			return fmt.Errorf("%s: %w", file.name, err)
		}
		var items []json.RawMessage
		for rows.Next() {
			var raw []byte
			if err := rows.Scan(&raw); err != nil {
				rows.Close()
				return fmt.Errorf("%s: %w", file.name, err)
			}
			items = append(items, json.RawMessage(raw))
		}
		if rows.Close(); rows.Err() != nil {
			return fmt.Errorf("%s: %w", file.name, rows.Err())
		}
		var out any = items
		if items == nil {
			out = []json.RawMessage{}
		}
		if file.one {
			out = nil
			if len(items) > 0 {
				out = items[0]
			}
		}
		w, err := zw.Create(file.name)
		if err != nil {
			return err
		}
		enc := json.NewEncoder(w)
		enc.SetIndent("", "  ")
		if err := enc.Encode(out); err != nil {
			return err
		}
	}
	return zw.Close()
}

// exportData asks for a copy of the user's data, or returns the one that is
// already being built or ready. One live archive per person at a time.
func (s *svc) exportData(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	id := uid(r)
	var ticket, key, status string
	var expires *time.Time
	err := s.app.DB.QueryRow(ctx, `select ticket, key, status, expires_at from exports where user_id=$1
		and (status = 'queued' or (status = 'ready' and expires_at > now())) order by created_at desc limit 1`, id).Scan(&ticket, &key, &status, &expires)
	if core.IsNoRows(err) {
		if ticket, err = s.newTicket(ctx, &id, "export", "EXP", "Data export", "", nil); err != nil {
			return err
		}
		if err := Export.Queue(ctx, id, ticket); err != nil {
			return err
		}
		status = "queued"
	} else if err != nil {
		return err
	}
	out := map[string]any{"status": status, "ticket": ticket}
	if status == "ready" {
		out["downloadUrl"] = s.app.Cfg.PublicURL + "/v1/exports/" + key
		out["expiresAt"] = expires.UTC()
	}
	return httpx.OK(w, out)
}

// exportDownload serves an archive. The key is the capability: it is 192 random
// bits, shown only to its owner, and stops working when the archive expires.
func (s *svc) exportDownload(w http.ResponseWriter, r *http.Request) error {
	key := r.PathValue("key")
	if !reExportKey.MatchString(key) {
		return httpx.ErrNotFound
	}
	var ok bool
	if err := s.app.DB.QueryRow(r.Context(), `select exists(select 1 from exports where key=$1 and status='ready' and expires_at > now())`, key).Scan(&ok); err != nil {
		return err
	}
	if !ok {
		return httpx.ErrNotFound
	}
	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", `attachment; filename="shypy-data.zip"`)
	w.Header().Set("Cache-Control", "no-store")
	if s.archives == nil {
		http.ServeFile(w, r, s.exportPath(key))
		return nil
	}
	body, err := s.archives.Get(r.Context(), archiveKey(key))
	if errors.Is(err, errNoFile) {
		return httpx.ErrNotFound
	}
	if err != nil {
		return err
	}
	defer body.Close()
	_, _ = io.Copy(w, body) // the status is already sent; a broken download cannot become an error answer
	return nil
}

// expireExports deletes archives that are past their time, and closes their tickets.
func (s *svc) expireExports(ctx context.Context) error {
	// A build that was lost to a restart would stay "queued" for ever: fail it so the person can ask again.
	if _, err := s.app.DB.Exec(ctx, `update exports set status = 'failed' where status = 'queued' and created_at < now() - interval '1 hour'`); err != nil {
		return err
	}
	rows, err := s.app.DB.Query(ctx, `update exports set status = 'expired' where status = 'ready' and expires_at <= now() returning key, ticket`)
	if err != nil {
		return err
	}
	var keys, tickets []string
	for rows.Next() {
		var k, t string
		if err := rows.Scan(&k, &t); err != nil {
			rows.Close()
			return err
		}
		keys, tickets = append(keys, k), append(tickets, t)
	}
	if rows.Close(); rows.Err() != nil {
		return rows.Err()
	}
	s.removeExports(keys)
	_, err = s.app.DB.Exec(ctx, `update tickets set status = 'closed' where ticket = any($1) and status = 'open'`, tickets)
	return err
}

func (s *svc) removeExports(keys []string) {
	for _, k := range keys {
		if !reExportKey.MatchString(k) {
			continue
		}
		if s.archives == nil {
			_ = os.Remove(s.exportPath(k))
			continue
		}
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		if err := s.archives.Delete(ctx, archiveKey(k)); err != nil {
			slog.Error("data export: delete archive", "err", err)
		}
		cancel()
	}
}
