package httpx

import (
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Limiter caps how many requests one key (a user id or an IP address) may make
// per minute. It is a fixed-window counter held in memory, which is enough for
// a single node; put it behind Redis when a second node is added.
//
// A nil Limiter, or one with a limit of zero or less, allows everything.
type Limiter struct {
	limit func() int // read on every request, so a changed limit applies at once
	now   func() time.Time

	mu     sync.Mutex
	window int64 // the current minute, as minutes since the epoch
	counts map[string]int
}

func NewLimiter(perMinute func() int, now func() time.Time) *Limiter {
	return &Limiter{limit: perMinute, now: now, counts: map[string]int{}}
}

// Allow counts one request for key. When the key is over its limit it returns
// a 429 rate_limited error that says how many seconds to wait.
func (l *Limiter) Allow(key string) error {
	if l == nil {
		return nil
	}
	limit := l.limit()
	if limit <= 0 {
		return nil
	}
	now := l.now()
	minute := now.Unix() / 60
	l.mu.Lock()
	if minute != l.window { // a new minute: every counter starts again
		l.window, l.counts = minute, map[string]int{}
	}
	l.counts[key]++
	over := l.counts[key] > limit
	l.mu.Unlock()
	if !over {
		return nil
	}
	wait := int(60 - now.Unix()%60)
	return ErrD(http.StatusTooManyRequests, "rate_limited", "Too many requests. Try again in a moment.", map[string]any{"retryInSec": wait})
}

// RetryAfter copies retryInSec of a rate_limited error into the Retry-After header.
func RetryAfter(w http.ResponseWriter, err error) {
	e, ok := err.(*Error)
	if !ok || e.Code != "rate_limited" {
		return
	}
	if d, ok := e.Details.(map[string]any); ok {
		if n, ok := d["retryInSec"].(int); ok {
			w.Header().Set("Retry-After", strconv.Itoa(n))
		}
	}
}

// ClientIP is the address a request came from. Behind a load balancer set
// trustProxy: the last X-Forwarded-For entry is the one the proxy itself saw,
// so a client cannot forge it by sending its own header.
func ClientIP(r *http.Request, trustProxy bool) string {
	if trustProxy {
		parts := strings.Split(r.Header.Get("X-Forwarded-For"), ",")
		if ip := strings.TrimSpace(parts[len(parts)-1]); ip != "" {
			return ip
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}
