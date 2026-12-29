// Package httpx is the thin HTTP layer shared by every handler: typed errors,
// JSON in/out, cursors and middleware. Handlers return an error instead of writing one.
package httpx

import (
	"bufio"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net"
	"net/http"
	"runtime/debug"
	"strconv"
	"strings"
	"time"
)

// Error is the API error shape: {"error":{"code","message","details"}}.
type Error struct {
	Status  int    `json:"-"`
	Code    string `json:"code"`
	Message string `json:"message"`
	Details any    `json:"details,omitempty"`
}

func (e *Error) Error() string { return e.Code + ": " + e.Message }

func Err(status int, code, message string) *Error {
	return &Error{Status: status, Code: code, Message: message}
}
func ErrD(status int, code, message string, details any) *Error {
	return &Error{Status: status, Code: code, Message: message, Details: details}
}

var (
	ErrUnauthorized = Err(http.StatusUnauthorized, "unauthorized", "Sign in again.")
	ErrForbidden    = Err(http.StatusForbidden, "forbidden", "You can't do that.")
	ErrNotFound     = Err(http.StatusNotFound, "not_found", "Not found.")
	ErrBlocked      = Err(http.StatusForbidden, "blocked", "This person is unavailable.")
	ErrPlusRequired = Err(http.StatusPaymentRequired, "plus_required", "This needs ShyPy Plus.")
)

// Validation builds a 422 with field → reason details.
func Validation(field, reason string) *Error {
	return ErrD(http.StatusUnprocessableEntity, "validation", reason, map[string]string{field: reason})
}
func Conflict(code, message string) *Error { return Err(http.StatusConflict, code, message) }
func ContentRejected(reason string) *Error {
	return ErrD(http.StatusUnprocessableEntity, "content_rejected", reason, map[string]string{"reason": reason})
}
func LimitReached(message string, limit int, resetsAt time.Time, plusRemoves bool) *Error {
	return ErrD(http.StatusTooManyRequests, "limit_reached", message, map[string]any{"limit": limit, "resetsAt": resetsAt.UTC(), "plusRemoves": plusRemoves})
}

// HandlerFunc is a handler that returns an error for the wrapper to render.
type HandlerFunc func(w http.ResponseWriter, r *http.Request) error

// H adapts a HandlerFunc to http.Handler.
func H(fn HandlerFunc) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if err := fn(w, r); err != nil {
			WriteError(w, r, err)
		}
	})
}

func WriteError(w http.ResponseWriter, r *http.Request, err error) {
	var e *Error
	if !errors.As(err, &e) {
		if errors.Is(err, context.Canceled) {
			return
		}
		slog.Error("unhandled error", "method", r.Method, "path", r.URL.Path, "err", err)
		e = Err(http.StatusInternalServerError, "internal", "Something went wrong. Try again.")
	}
	RetryAfter(w, e)
	JSON(w, e.Status, map[string]any{"error": e})
}

func JSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	if v != nil {
		_ = json.NewEncoder(w).Encode(v)
	}
}
func OK(w http.ResponseWriter, v any) error { JSON(w, http.StatusOK, v); return nil }
func NoContent(w http.ResponseWriter) error { w.WriteHeader(http.StatusNoContent); return nil }

// Decode reads a JSON body (max 1 MB) into v. An empty body is allowed.
func Decode(r *http.Request, v any) error {
	if r.Body == nil {
		return nil
	}
	dec := json.NewDecoder(http.MaxBytesReader(nil, r.Body, 1<<20))
	if err := dec.Decode(v); err != nil {
		if errors.Is(err, context.Canceled) {
			return err
		}
		if errors.Is(err, io.EOF) {
			return nil
		}
		return Err(http.StatusBadRequest, "bad_request", "Invalid JSON body.")
	}
	return nil
}

// List is the standard list envelope.
type List[T any] struct {
	Items      []T     `json:"items"`
	NextCursor *string `json:"nextCursor"`
}

// NewList wraps items (never null in JSON) and an optional next cursor ("" = none).
func NewList[T any](items []T, next string) List[T] {
	if items == nil {
		items = []T{}
	}
	l := List[T]{Items: items}
	if next != "" {
		l.NextCursor = &next
	}
	return l
}

// Page reads ?cursor and ?limit (default 20, max 50) and decodes an offset cursor.
func Page(r *http.Request) (offset, limit int) {
	limit = 20
	if v, err := strconv.Atoi(r.URL.Query().Get("limit")); err == nil && v > 0 {
		limit = min(v, 50)
	}
	if c := r.URL.Query().Get("cursor"); c != "" {
		if b, err := base64.RawURLEncoding.DecodeString(c); err == nil {
			offset, _ = strconv.Atoi(string(b))
		}
	}
	return max(offset, 0), limit
}

// NextOffset returns the cursor for the next page, or "" when got < limit.
// Query limit+1 rows and pass len(rows) as got to detect the end exactly, or pass len(rows) with limit.
func NextOffset(offset, limit, got int) string {
	if got < limit {
		return ""
	}
	return base64.RawURLEncoding.EncodeToString([]byte(strconv.Itoa(offset + limit)))
}

// ---- request context ----

type ctxKey int

const (
	keyUser ctxKey = iota
	keySession
	keyRole
)

func WithAuth(ctx context.Context, userID, sessionID, role string) context.Context {
	ctx = context.WithValue(ctx, keyUser, userID)
	ctx = context.WithValue(ctx, keySession, sessionID)
	return context.WithValue(ctx, keyRole, role)
}
func UserID(ctx context.Context) string    { v, _ := ctx.Value(keyUser).(string); return v }
func SessionID(ctx context.Context) string { v, _ := ctx.Value(keySession).(string); return v }
func Role(ctx context.Context) string      { v, _ := ctx.Value(keyRole).(string); return v }

// BearerToken extracts the access token from the Authorization header or ?token= (WebSocket).
func BearerToken(r *http.Request) string {
	if h := r.Header.Get("Authorization"); strings.HasPrefix(h, "Bearer ") {
		return strings.TrimPrefix(h, "Bearer ")
	}
	return r.URL.Query().Get("token")
}

// ---- middleware ----

type statusWriter struct {
	http.ResponseWriter
	status int
}

func (s *statusWriter) WriteHeader(code int)        { s.status = code; s.ResponseWriter.WriteHeader(code) }
func (s *statusWriter) Unwrap() http.ResponseWriter { return s.ResponseWriter }

// Hijack lets WebSocket upgrades pass through the logging wrapper.
func (s *statusWriter) Hijack() (net.Conn, *bufio.ReadWriter, error) {
	hj, ok := s.ResponseWriter.(http.Hijacker)
	if !ok {
		return nil, nil, errors.New("hijack not supported")
	}
	return hj.Hijack()
}

// Wrap adds panic recovery, CORS and access logging around the whole mux.
func Wrap(next http.Handler, origins []string) http.Handler {
	allowAll := len(origins) == 0 || origins[0] == "*"
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		origin := r.Header.Get("Origin")
		if origin != "" {
			if allowAll {
				w.Header().Set("Access-Control-Allow-Origin", "*")
			} else {
				for _, o := range origins {
					if o == origin {
						w.Header().Set("Access-Control-Allow-Origin", origin)
						w.Header().Set("Vary", "Origin")
					}
				}
			}
			w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type, Idempotency-Key, X-App-Version, X-Platform")
			w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
			if r.Method == http.MethodOptions {
				w.WriteHeader(http.StatusNoContent)
				return
			}
		}
		sw := &statusWriter{ResponseWriter: w, status: 200}
		defer func() {
			if rec := recover(); rec != nil {
				slog.Error("panic", "path", r.URL.Path, "panic", rec, "stack", string(debug.Stack()))
				WriteError(sw, r, Err(http.StatusInternalServerError, "internal", "Something went wrong. Try again."))
			}
			// Never log bodies: message text, topic text and audio must stay out of logs (PRD §11).
			slog.Info("http", "method", r.Method, "path", r.URL.Path, "status", sw.status, "ms", time.Since(start).Milliseconds(), "user", UserID(r.Context()))
		}()
		next.ServeHTTP(sw, r)
	})
}
