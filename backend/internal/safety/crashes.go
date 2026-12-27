package safety

import (
	"context"
	"net/http"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// Crash reports. The app sends an unhandled JavaScript error here; the server
// keeps one row per kind of crash with a count, for the console. It keeps no
// user id and no address, and it stores only the error's name, message and
// stack, which come from code, never from what a person typed.

const (
	crashMessageMax = 300
	crashStackMax   = 6000
	crashTagMax     = 32
	crashGroupsMax  = 2000 // distinct crashes kept; beyond it new kinds are dropped until old ones are purged
	crashKeepDays   = 90   // a crash not seen for this long is forgotten
)

var (
	reCrashTag = regexp.MustCompile(`^[A-Za-z0-9._-]*$`)
	// Numbers, hex ids and UUIDs differ between two reports of one crash; they are
	// blanked in the fingerprint (and in what is stored) so the reports group
	// together and an id that slipped into a message is not kept.
	reCrashVar = regexp.MustCompile(`[0-9a-fA-F]{8}-[0-9a-fA-F-]{27}|0x[0-9a-fA-F]+|\d+`)
)

func clip(s string, max int) string {
	s = strings.ToValidUTF8(s, "")
	if utf8.RuneCountInString(s) <= max {
		return s
	}
	return string([]rune(s)[:max])
}

// postCrash stores one crash. It always answers 204 for a readable body: the
// app must never fail, or retry, because a crash report was not wanted.
func (s *service) postCrash(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Message    string `json:"message"`
		Stack      string `json:"stack"`
		Fatal      bool   `json:"fatal"`
		Platform   string `json:"platform"`
		AppVersion string `json:"appVersion"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	in.Message = strings.TrimSpace(in.Message)
	if in.Message == "" {
		return httpx.Validation("message", "Say what failed.")
	}
	if len(in.Platform) > crashTagMax || len(in.AppVersion) > crashTagMax || !reCrashTag.MatchString(in.Platform) || !reCrashTag.MatchString(in.AppVersion) {
		return httpx.Validation("platform", "Use short plain tokens.")
	}
	message := clip(reCrashVar.ReplaceAllString(in.Message, "#"), crashMessageMax)
	stack := clip(in.Stack, crashStackMax)
	// Same message at the same place = the same crash, on every platform and version.
	top := ""
	for _, line := range strings.Split(stack, "\n") {
		if line = strings.TrimSpace(line); line != "" && !strings.HasPrefix(line, in.Message) {
			top = reCrashVar.ReplaceAllString(line, "#")
			break
		}
	}
	ctx := r.Context()
	_, err := s.app.DB.Exec(ctx, `insert into crash_groups(fingerprint, message, stack, fatal, platform, app_version)
		select $1,$2,$3,$4,$5,$6 where (select count(*) from crash_groups) < $7 or exists(select 1 from crash_groups where fingerprint = $1)
		on conflict (fingerprint) do update set count = crash_groups.count + 1, last_at = now(), stack = excluded.stack,
			fatal = crash_groups.fatal or excluded.fatal, platform = excluded.platform, app_version = excluded.app_version`,
		core.Hash(message+"\n"+top), message, stack, in.Fatal, in.Platform, in.AppVersion, crashGroupsMax)
	if err != nil {
		return err
	}
	return httpx.NoContent(w)
}

type crashView struct {
	Fingerprint string    `json:"id"`
	Message     string    `json:"message"`
	Stack       string    `json:"stack"`
	Fatal       bool      `json:"fatal"`
	Platform    string    `json:"platform"`
	AppVersion  string    `json:"appVersion"`
	Count       int64     `json:"count"`
	FirstAt     time.Time `json:"firstAt"`
	LastAt      time.Time `json:"lastAt"`
}

// adminCrashes lists crashes, the most recently seen first.
func (s *service) adminCrashes(w http.ResponseWriter, r *http.Request) error {
	offset, limit := httpx.Page(r)
	rows, err := s.app.DB.Query(r.Context(), `select fingerprint, message, stack, fatal, platform, app_version, count, first_at, last_at
		from crash_groups order by last_at desc, fingerprint limit $1 offset $2`, limit+1, offset)
	if err != nil {
		return err
	}
	items, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (crashView, error) {
		var c crashView
		err := row.Scan(&c.Fingerprint, &c.Message, &c.Stack, &c.Fatal, &c.Platform, &c.AppVersion, &c.Count, &c.FirstAt, &c.LastAt)
		c.FirstAt, c.LastAt = c.FirstAt.UTC(), c.LastAt.UTC()
		return c, err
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

// purgeCrashes forgets crashes that have not been seen for crashKeepDays.
func (s *service) purgeCrashes(ctx context.Context) error {
	_, err := s.app.DB.Exec(ctx, `delete from crash_groups where last_at < now() - make_interval(days => $1)`, crashKeepDays)
	return err
}
