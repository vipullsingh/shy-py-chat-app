package core

import (
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"sync"
	"time"

	"github.com/golang-jwt/jwt/v5"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// LiveKit webhooks tell the server who really has media in a room. The call
// sweep uses this so a call is not ended just because the app's WebSocket
// dropped while the audio is fine (C4). The presence map is in memory: after a
// restart it is empty and calls fall back to the WebSocket rule until LiveKit
// reports again.

// mediaPresence is who LiveKit says is connected, by room.
type mediaPresence struct {
	mu    sync.Mutex
	rooms map[string]map[string]bool
}

func (p *mediaPresence) set(room, user string, present bool) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if present {
		if p.rooms == nil {
			p.rooms = map[string]map[string]bool{}
		}
		if p.rooms[room] == nil {
			p.rooms[room] = map[string]bool{}
		}
		p.rooms[room][user] = true
		return
	}
	delete(p.rooms[room], user)
	if len(p.rooms[room]) == 0 {
		delete(p.rooms, room)
	}
}

func (p *mediaPresence) drop(room string) {
	p.mu.Lock()
	delete(p.rooms, room)
	p.mu.Unlock()
}

// MediaPresent reports whether LiveKit last said this person is connected to
// the media room.
func (a *App) MediaPresent(room, userID string) bool {
	a.media.mu.Lock()
	defer a.media.mu.Unlock()
	return a.media.rooms[room][userID]
}

// SetMediaPresent records media presence directly (tests).
func (a *App) SetMediaPresent(room, userID string, present bool) { a.media.set(room, userID, present) }

// hookMax bounds a webhook body; mediaHookLeeway allows for clock drift.
const (
	hookMax         = 1 << 20
	mediaHookLeeway = time.Minute
)

type hookClaims struct {
	Sha256 string `json:"sha256"`
	jwt.RegisteredClaims
}

// liveKitWebhook receives LiveKit's server events. LiveKit signs each one: the
// Authorization header is a JWT (HS256, our API secret, issuer = our API key,
// with an expiry) whose sha256 claim is the base64 SHA-256 of the raw body.
func (a *App) liveKitWebhook(w http.ResponseWriter, r *http.Request) error {
	body, err := io.ReadAll(io.LimitReader(r.Body, hookMax+1))
	if err != nil || len(body) > hookMax {
		return httpx.Validation("body", "Too large.")
	}
	var claims hookClaims
	_, err = jwt.ParseWithClaims(r.Header.Get("Authorization"), &claims, func(*jwt.Token) (any, error) { return []byte(a.Cfg.LiveKitSec), nil },
		jwt.WithValidMethods([]string{"HS256"}), jwt.WithIssuer(a.Cfg.LiveKitKey), jwt.WithExpirationRequired(), jwt.WithLeeway(mediaHookLeeway))
	if err != nil {
		return httpx.ErrUnauthorized
	}
	sum := sha256.Sum256(body)
	if subtle.ConstantTimeCompare([]byte(claims.Sha256), []byte(base64.StdEncoding.EncodeToString(sum[:]))) != 1 {
		return httpx.ErrUnauthorized
	}
	var ev struct {
		Event string `json:"event"`
		Room  struct {
			Name string `json:"name"`
		} `json:"room"`
		Participant struct {
			Identity string `json:"identity"`
		} `json:"participant"`
	}
	if err := json.Unmarshal(body, &ev); err != nil {
		return httpx.Validation("body", "Not a webhook event.")
	}
	switch ev.Event {
	case "participant_joined":
		if ev.Room.Name != "" && ev.Participant.Identity != "" {
			a.media.set(ev.Room.Name, ev.Participant.Identity, true)
		}
	case "participant_left", "participant_connection_aborted":
		a.media.set(ev.Room.Name, ev.Participant.Identity, false)
	case "room_finished":
		a.media.drop(ev.Room.Name)
	}
	return httpx.NoContent(w)
}
