package httpx

import (
	"errors"
	"net/http/httptest"
	"testing"
	"time"
)

func TestLimiterCountsPerKeyPerMinute(t *testing.T) {
	now := time.Unix(1_800_000_030, 0) // 30 seconds into a minute
	l := NewLimiter(func() int { return 3 }, func() time.Time { return now })
	for i := 0; i < 3; i++ {
		if err := l.Allow("a"); err != nil {
			t.Fatalf("request %d refused: %v", i+1, err)
		}
	}
	err := l.Allow("a")
	var e *Error
	if !errors.As(err, &e) || e.Status != 429 || e.Code != "rate_limited" {
		t.Fatalf("fourth request = %v, want 429 rate_limited", err)
	}
	if wait := e.Details.(map[string]any)["retryInSec"]; wait != 30 {
		t.Fatalf("retryInSec = %v, want 30", wait)
	}
	rec := httptest.NewRecorder()
	WriteError(rec, httptest.NewRequest("GET", "/", nil), err)
	if rec.Code != 429 || rec.Header().Get("Retry-After") != "30" {
		t.Fatalf("response = %d, Retry-After %q", rec.Code, rec.Header().Get("Retry-After"))
	}
	if err := l.Allow("b"); err != nil {
		t.Fatalf("another key was refused: %v", err)
	}
	now = now.Add(31 * time.Second) // the next minute
	if err := l.Allow("a"); err != nil {
		t.Fatalf("still refused in the next minute: %v", err)
	}
}

func TestLimiterOffWhenZeroOrNil(t *testing.T) {
	var none *Limiter
	off := NewLimiter(func() int { return 0 }, time.Now)
	for i := 0; i < 1000; i++ {
		if none.Allow("a") != nil || off.Allow("a") != nil {
			t.Fatal("a disabled limiter refused a request")
		}
	}
}

func TestClientIPOnlyTrustsTheProxyWhenTold(t *testing.T) {
	r := httptest.NewRequest("GET", "/", nil)
	r.RemoteAddr = "10.0.0.7:5555"
	r.Header.Set("X-Forwarded-For", "6.6.6.6, 203.0.113.9") // the client forged the first entry
	if ip := ClientIP(r, false); ip != "10.0.0.7" {
		t.Fatalf("direct = %s", ip)
	}
	if ip := ClientIP(r, true); ip != "203.0.113.9" {
		t.Fatalf("behind proxy = %s, want the entry the proxy added", ip)
	}
	r.Header.Del("X-Forwarded-For")
	if ip := ClientIP(r, true); ip != "10.0.0.7" {
		t.Fatalf("no header = %s", ip)
	}
}
