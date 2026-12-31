// Package coretest gives domain tests a real App on an embedded PostgreSQL.
//
//	func TestMain(m *testing.M) { os.Exit(coretest.Main(m, func(ctx context.Context, a *core.App) { mypkg.Register(ctx, a) })) }
//	func TestX(t *testing.T) { a := coretest.App(); u := coretest.NewUser(t, "Meera"); ... }
package coretest

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/config"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/db"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

var (
	app     *core.App
	counter atomic.Int64

	roomsMu sync.Mutex
	rooms   = map[string]bool{}
	control = map[string]string{} // "room/user" → last media control: publish | listen | ejected
	listed  = map[string]mediaAnswer{}
)

type mediaAnswer struct {
	people []core.MediaPerson
	err    error
}

// SetMedia sets what the media server says about a room: who is connected and
// whose microphone is on. Until it is called for a room, App.ListMedia answers
// core.ErrNoMedia and the room's media check does nothing.
func SetMedia(room string, people ...core.MediaPerson) {
	roomsMu.Lock()
	defer roomsMu.Unlock()
	listed[room] = mediaAnswer{people: people}
}

// SetMediaError makes the media server fail for a room.
func SetMediaError(room string, err error) {
	roomsMu.Lock()
	defer roomsMu.Unlock()
	listed[room] = mediaAnswer{err: err}
}

// RoomClosed reports whether the server has closed this media room. Tests have
// no LiveKit server, so App.CloseRoom only records the room name.
// MediaState reports the last media control sent for a person in a room:
// "publish", "listen" (publishing revoked), "ejected", or "" when none was sent.
func MediaState(room, userID string) string {
	roomsMu.Lock()
	defer roomsMu.Unlock()
	return control[room+"/"+userID]
}

func RoomClosed(room string) bool {
	roomsMu.Lock()
	defer roomsMu.Unlock()
	return rooms[room]
}

// Main starts an embedded PostgreSQL in a temp dir on a free port, builds the
// App, calls register, runs the tests and cleans up. Returns the exit code.
func Main(m *testing.M, register func(ctx context.Context, a *core.App)) int {
	dir, err := os.MkdirTemp("", "shypy-test-*")
	if err != nil {
		fmt.Println(err)
		return 1
	}
	defer os.RemoveAll(dir)
	emb, err := db.StartEmbedded(dir, 0)
	if err != nil {
		fmt.Println(err)
		return 1
	}
	defer emb.Stop()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	pool, err := db.Open(ctx, emb.URL)
	if err != nil {
		fmt.Println(err)
		return 1
	}
	defer pool.Close()
	cfg := config.Load()
	cfg.Env = "dev"
	cfg.DevOTPCode = "123456"
	// Every test shares one address and reuses users heavily: request limits are off here
	// and tested on their own in internal/core.
	cfg.Limits.RateUserPerMin, cfg.Limits.RatePublicPerMin = 0, 0
	app = core.New(cfg, pool)
	app.CloseRoom = func(_ context.Context, room string) error {
		roomsMu.Lock()
		defer roomsMu.Unlock()
		rooms[room] = true
		return nil
	}
	app.ControlMedia = func(_ context.Context, room, userID string, canPublish, eject bool) error {
		roomsMu.Lock()
		defer roomsMu.Unlock()
		state := "listen"
		if eject {
			state = "ejected"
		} else if canPublish {
			state = "publish"
		}
		control[room+"/"+userID] = state
		return nil
	}
	app.ListMedia = func(_ context.Context, room string) ([]core.MediaPerson, error) {
		roomsMu.Lock()
		defer roomsMu.Unlock()
		if a, ok := listed[room]; ok {
			return a.people, a.err
		}
		return nil, core.ErrNoMedia
	}
	register(ctx, app)
	code := m.Run()
	app.Wait()
	return code
}

// App returns the shared test App.
func App() *core.App { return app }

// User is a test user with a valid access token.
type User struct {
	ID, Token, Nickname string
}

// NewUser inserts an active, fully onboarded adult user and returns a token for them.
// opts are extra "column = value" SQL assignments, e.g. "plan_tier='plus'".
func NewUser(t testing.TB, nickname string, opts ...string) User {
	t.Helper()
	ctx := context.Background()
	n := counter.Add(1)
	var id string
	err := app.DB.QueryRow(ctx, `insert into users(short_id, nickname, birth_date, onboarding_step, languages, interests, created_at)
		values($1,$2,'1998-04-12','done','[{"code":"hi","level":"fluent"},{"code":"en","level":"good"}]','{Cricket,Movies,Travel}', now() - interval '30 days') returning id`,
		fmt.Sprintf("t%09d", n), nickname).Scan(&id)
	if err != nil {
		t.Fatalf("insert user: %v", err)
	}
	if _, err := app.DB.Exec(ctx, `insert into user_settings(user_id) values($1)`, id); err != nil {
		t.Fatalf("insert settings: %v", err)
	}
	if len(opts) > 0 {
		if _, err := app.DB.Exec(ctx, `update users set `+strings.Join(opts, ", ")+` where id=$1`, id); err != nil {
			t.Fatalf("user opts: %v", err)
		}
	}
	tok, err := app.IssueAccess(id, "", "user")
	if err != nil {
		t.Fatal(err)
	}
	return User{ID: id, Token: tok, Nickname: nickname}
}

// Resp is a decoded API response.
type Resp struct {
	Status int
	Body   []byte
}

// JSON decodes the body into v.
func (r Resp) JSON(t testing.TB, v any) {
	t.Helper()
	if err := json.Unmarshal(r.Body, v); err != nil {
		t.Fatalf("decode %s: %v", r.Body, err)
	}
}

// Map decodes the body as a generic object.
func (r Resp) Map(t testing.TB) map[string]any {
	t.Helper()
	m := map[string]any{}
	if len(r.Body) > 0 {
		r.JSON(t, &m)
	}
	return m
}

// ErrCode returns error.code from an error response, or "".
func (r Resp) ErrCode() string {
	var e struct {
		Error struct {
			Code string `json:"code"`
		} `json:"error"`
	}
	_ = json.Unmarshal(r.Body, &e)
	return e.Error.Code
}

// Do calls the API in-process. body may be nil, a string of JSON, or any value to marshal.
// headers are key, value pairs.
func Do(t testing.TB, method, path, token string, body any, headers ...string) Resp {
	t.Helper()
	var buf bytes.Buffer
	switch b := body.(type) {
	case nil:
	case string:
		buf.WriteString(b)
	default:
		if err := json.NewEncoder(&buf).Encode(b); err != nil {
			t.Fatal(err)
		}
	}
	req := httptest.NewRequest(method, path, &buf)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	for i := 0; i+1 < len(headers); i += 2 {
		req.Header.Set(headers[i], headers[i+1])
	}
	rec := httptest.NewRecorder()
	httpx.Wrap(app.Mux, nil).ServeHTTP(rec, req)
	return Resp{Status: rec.Code, Body: rec.Body.Bytes()}
}

// Must fails the test unless the response has the wanted status.
func Must(t testing.TB, r Resp, status int) Resp {
	t.Helper()
	if r.Status != status {
		t.Fatalf("status %d, want %d: %s", r.Status, status, r.Body)
	}
	return r
}

var _ = http.StatusOK
