// Package community implements clubs, club chat, live rooms, private chats and
// the Activity list — see docs/api.md "Clubs and rooms" and "Chats and activity".
package community

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// Numbers the PRD fixes but config.Limits does not carry yet. Move them to
// config.Limits when they need to be remote-configurable.
const (
	slowModeMinSec      = 5   // K2: slow mode allows one message per 5 to 60 seconds
	slowModeMaxSec      = 60  //
	clubDeleteDays      = 7   // K6: content is removed 7 days after the leader deletes the club
	leaderInactiveDays  = 60  // K5: offer leadership to the longest-serving admin
	clubRuleMaxLen      = 140 // one club rule
	roomTitleMax        = 80
	searchMinLen        = 2  // M2: chat search term length
	searchMaxLen        = 64 //
	inviteMaxPerCall    = 50
	visitorMessageCount = 20 // K2: visitors of a public club read the last 20 messages
	previewMax          = 140
	emojiMaxBytes       = 32
	mediaTokenTTL       = time.Hour
	fanoutTimeout       = 5 * time.Minute
)

type svc struct {
	app *core.App
}

// Register adds this package's HTTP routes, WebSocket handlers and background jobs.
// ctx is cancelled on shutdown.
func Register(ctx context.Context, a *core.App) {
	s := &svc{app: a}
	s.clubRoutes()
	s.roomRoutes()
	s.chatRoutes()
	s.activityRoutes()
	a.Hub.CanSubscribe = s.canSubscribe
	a.Hub.Handle("typing", s.onTyping)
	s.startJobs(ctx)
}

// clubsOnly registers the club and room routes so that they answer
// feature_off while FEATURE_CLUBS is off (PRD §12: later releases stay hidden).
// The flag is enforced here, not only by the app hiding the tab.
type clubsOnly struct{ *core.App }

func (c clubsOnly) Route(pattern string, fn httpx.HandlerFunc) {
	c.App.Route(pattern, func(w http.ResponseWriter, r *http.Request) error {
		if !c.Cfg.Features.Clubs {
			return httpx.Err(http.StatusForbidden, "feature_off", "This isn't available yet.")
		}
		return fn(w, r)
	})
}

func me(r *http.Request) string { return httpx.UserID(r.Context()) }

func forbidden(code, message string) *httpx.Error {
	return httpx.Err(http.StatusForbidden, code, message)
}

// canSubscribe authorises "<kind>.subscribe" frames: club channels for members
// (anyone for a public club), room channels for people present, topics for all.
func (s *svc) canSubscribe(userID, channel string) bool {
	kind, id, ok := strings.Cut(channel, ":")
	if !ok || !core.IsUUID(id) {
		return false
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	var allowed bool
	var err error
	switch kind {
	case "topic":
		return true
	case "club":
		err = s.app.DB.QueryRow(ctx, `select coalesce(m.status = 'member', false) or (c.access = 'public' and coalesce(m.status, '') <> 'banned')
			from clubs c left join club_members m on m.club_id = c.id and m.user_id = $2
			where c.id = $1 and c.status = 'active'`, id, userID).Scan(&allowed)
	case "room":
		err = s.app.DB.QueryRow(ctx, `select exists(select 1 from room_people p join rooms r on r.id = p.room_id
			where p.room_id = $1 and p.user_id = $2 and p.present and not p.removed and r.status <> 'ended')`, id, userID).Scan(&allowed)
	default:
		return false
	}
	if err != nil && !core.IsNoRows(err) {
		slog.Error("canSubscribe", "err", err)
	}
	return err == nil && allowed
}

// fanout runs fn for every id in the background with bounded concurrency
// (notifying up to a whole club must not block the request or one slow user).
func (s *svc) fanout(ids []string, fn func(ctx context.Context, id string)) {
	if len(ids) == 0 {
		return
	}
	s.app.Go(func(_ context.Context) {
		ctx, cancel := context.WithTimeout(context.Background(), fanoutTimeout)
		defer cancel()
		sem := make(chan struct{}, 8)
		var wg sync.WaitGroup
		for _, id := range ids {
			if ctx.Err() != nil {
				break
			}
			sem <- struct{}{}
			wg.Add(1)
			go func() {
				defer wg.Done()
				defer func() {
					<-sem
					if r := recover(); r != nil {
						slog.Error("fanout panic", "panic", r)
					}
				}()
				fn(ctx, id)
			}()
		}
		wg.Wait()
	})
}

// audit records who did what (K6: "every action is logged with who did it").
func audit(ctx context.Context, q core.Querier, actor, action, targetType, targetID string, data map[string]any) error {
	if data == nil {
		data = map[string]any{}
	}
	raw, err := json.Marshal(data)
	if err != nil {
		return err
	}
	var by any // "" = the system (background jobs)
	if actor != "" {
		by = actor
	}
	_, err = q.Exec(ctx, `insert into audit_log(actor_id, action, target_type, target_id, data) values($1,$2,$3,$4,$5)`, by, action, targetType, targetID, raw)
	return err
}

// blockedWith lists everyone who blocked the user or is blocked by them.
func (s *svc) blockedWith(ctx context.Context, userID string) []string {
	rows, err := s.app.DB.Query(ctx, `select blocked_id from blocks where user_id = $1 union select user_id from blocks where blocked_id = $1`, userID)
	if err != nil {
		return nil
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var id string
		if rows.Scan(&id) == nil {
			out = append(out, id)
		}
	}
	return out
}

// likePattern turns user input into a safe "contains" pattern for ILIKE ("" = no filter).
func likePattern(q string) string {
	q = strings.TrimSpace(q)
	if q == "" {
		return ""
	}
	return "%" + strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(q) + "%"
}

func truncate(s string, n int) string {
	r := []rune(s)
	if len(r) <= n {
		return s
	}
	return string(r[:n]) + "…"
}

// stringIDs scans a single text/uuid column into a slice.
func stringIDs(ctx context.Context, q core.Querier, sql string, args ...any) ([]string, error) {
	rows, err := q.Query(ctx, sql, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []string{}
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		out = append(out, id)
	}
	return out, rows.Err()
}
