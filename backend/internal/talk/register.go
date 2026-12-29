// Package talk is the heart of ShyPy: topics and the Live Feed, comments,
// search, the Carousel, talk requests and one-to-one calls (docs/api.md
// sections "Topics, feed, search, carousel" and "Talk requests and calls").
//
// Durable state lives in PostgreSQL. What only matters while a call is live
// (game cards, a pending video request, reconnect timers) lives in memory,
// guarded by mutexes, and every timer is backed by a periodic sweep.
package talk

import (
	"context"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// Timings that are implementation detail rather than product limits.
const (
	sweepInterval    = 5 * time.Second // how often the database is reconciled with timers
	promoSettleEvery = time.Minute     // how often ended promotions are checked for a refund
	maxIdemKeyLen    = 200
	connectGrace     = 15 * time.Second // added to ConnectTimeoutSec before a call is failed
	mediaTokenTTL    = 10 * time.Minute // join window of a media token; rejoin issues a new one
	newTopicDelay    = 3 * time.Second  // debounce of the "N new topics" pill
	focusThrottle    = 30 * time.Second // how often presence.focus touches the database
	carouselBatch    = 10               // cards per GET /carousel
	raterWindow      = 20               // ratings looked at to spot people who rate everyone 1 star
	raterMinSample   = 10               // … once they have given at least this many
	groupRatingDays  = 30               // window for spotting arranged ratings
	repeatRatingFree = 2                // ratings of the same person in that window that count in full
	groupRatingLinks = 2                // linked people giving the same 1 or 5 stars before a rating counts for less
	callChatKeep     = 500              // in-call chat lines held in memory per call
	lowRaterWeight   = 0.3              // weight of such a rating
	maxRatingTags    = 5
	maxRatingTagLen  = 40
)

type service struct {
	app  *core.App
	ctx  context.Context
	boot time.Time

	mu           sync.Mutex
	live         map[string]*liveCall // call id → in-memory call state
	online       map[string]struct{}  // users with an open WebSocket
	offlineSince map[string]time.Time // users who dropped their last connection
	focusAt      map[string]time.Time // last presence.focus write per user
	newTopics    int                  // topics posted since the last topic.new frame
	newTopicsOn  bool                 // a debounce timer is pending
}

// Register adds this package's HTTP routes, WebSocket handlers and background jobs.
// ctx is cancelled on shutdown.
func Register(ctx context.Context, a *core.App) { register(ctx, a) }

func register(ctx context.Context, a *core.App) *service {
	s := &service{app: a, ctx: ctx, boot: time.Now(),
		live: map[string]*liveCall{}, online: map[string]struct{}{},
		offlineSince: map[string]time.Time{}, focusAt: map[string]time.Time{}}

	// Feed and topics.
	a.Route("GET /v1/feed", s.feed)
	a.Route("GET /v1/feed/new-count", s.feedNewCount)
	a.Route("POST /v1/topics", s.createTopic)
	a.Route("GET /v1/topics/quota", s.topicQuota)
	a.Route("GET /v1/topics/{id}", s.getTopic)
	a.Route("PATCH /v1/topics/{id}", s.patchTopic)
	a.Route("DELETE /v1/topics/{id}", s.deleteTopic)
	a.Route("PUT /v1/topics/{id}/like", s.likeTopic(true))
	a.Route("DELETE /v1/topics/{id}/like", s.likeTopic(false))
	a.Route("POST /v1/topics/{id}/hide", s.hideTopic)
	a.Route("POST /v1/topics/{id}/promote", s.promoteTopic)

	// Comments.
	a.Route("GET /v1/topics/{id}/comments", s.listComments)
	a.Route("POST /v1/topics/{id}/comments", s.createComment)
	a.Route("DELETE /v1/comments/{id}", s.deleteComment)
	a.Route("PUT /v1/comments/{id}/like", s.likeComment(true))
	a.Route("DELETE /v1/comments/{id}/like", s.likeComment(false))

	// Search and Carousel.
	a.Route("GET /v1/search", s.search)
	a.Route("GET /v1/search/suggest", s.searchSuggest)
	a.Route("GET /v1/carousel", s.carousel)
	a.Route("POST /v1/carousel/skip", s.carouselSkip)
	a.Route("POST /v1/carousel/undo", s.carouselUndo)

	// Talk requests.
	a.Route("POST /v1/talk-requests", s.createRequest)
	a.Route("GET /v1/talk-requests", s.listRequests)
	a.Route("POST /v1/talk-requests/{id}/accept", s.acceptRequest)
	a.Route("POST /v1/talk-requests/{id}/skip", s.skipRequest)
	a.Route("POST /v1/talk-requests/{id}/cancel", s.cancelRequest)

	// Calls.
	a.Route("POST /v1/calls/ring", s.ring)
	a.Route("GET /v1/calls", s.callHistory)
	a.Route("GET /v1/calls/{id}", s.getCall)
	a.Route("DELETE /v1/calls/{id}", s.hideCall)
	a.Route("POST /v1/calls/{id}/join", s.joinCall)
	a.Route("POST /v1/calls/{id}/connected", s.callConnected)
	a.Route("POST /v1/calls/{id}/end", s.endCallHandler)
	a.Route("POST /v1/calls/{id}/video", s.callVideo)
	a.Route("POST /v1/calls/{id}/hold", s.callHold)
	a.Route("POST /v1/calls/{id}/game", s.callGame)
	a.Route("POST /v1/calls/{id}/chat", s.callChat)
	a.Route("POST /v1/calls/{id}/rate", s.rateCall)

	s.startJobs()
	return s
}

// ---------- small shared helpers ----------

func uid(r *http.Request) string { return httpx.UserID(r.Context()) }

var (
	errRequestClosed = httpx.Conflict("request_closed", "This request is no longer open.")
	errAlreadyInCall = httpx.Conflict("already_in_call", "You're already in a call.")
	errUserBusy      = httpx.Conflict("user_busy", "This person is in another call right now.")
	errRequestsOff   = httpx.Conflict("requests_off", "This person isn't taking talk requests right now.")
	errCallEnded     = httpx.Conflict("call_ended", "This call has ended.")
)

// topicRef is the short {id, text} form used inside requests, calls and cards.
type topicRef struct {
	ID   string `json:"id"`
	Text string `json:"text"`
}

// viewer is what ranking and filtering need to know about the person asking.
type viewer struct {
	ID        string
	Langs     []string
	Interests []string
	State     *string
	Plus      bool
	Available bool
	Nickname  string
}

func (s *service) viewer(ctx context.Context, q core.Querier, id string) (viewer, error) {
	v := viewer{ID: id}
	err := q.QueryRow(ctx, `select array(select l->>'code' from jsonb_array_elements(languages) l), interests, state,
		plan_tier = 'plus', coalesce(available_until > now(), false), nickname from users where id = $1`, id).
		Scan(&v.Langs, &v.Interests, &v.State, &v.Plus, &v.Available, &v.Nickname)
	if core.IsNoRows(err) {
		return v, httpx.ErrUnauthorized
	}
	return v, err
}

// sqlArgs builds a parameter list; add returns the placeholder for a new value.
type sqlArgs struct{ list []any }

func (a *sqlArgs) add(v any) string {
	a.list = append(a.list, v)
	return "$" + strconv.Itoa(len(a.list))
}

// likePattern escapes LIKE wildcards in user input and wraps it for a contains match.
func likePattern(q string) string {
	return "%" + strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(q) + "%"
}

// collect reads a single text column from a query into a slice.
func collect(ctx context.Context, q core.Querier, sql string, args ...any) ([]string, error) {
	rows, err := q.Query(ctx, sql, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var v string
		if err := rows.Scan(&v); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

// truthy reads a boolean query parameter ("1", "true").
func truthy(v string) bool { return v == "1" || strings.EqualFold(v, "true") }

func secs(n int) time.Duration { return time.Duration(n) * time.Second }
