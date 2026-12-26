package core

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

// Media describes how a client joins a voice/video session (docs/api.md CallJoin.media).
type Media struct {
	URL   string `json:"url"`
	Token string `json:"token"`
	Room  string `json:"room"`
}

type videoGrant struct {
	Room           string `json:"room,omitempty"`
	RoomJoin       bool   `json:"roomJoin,omitempty"`
	RoomCreate     bool   `json:"roomCreate,omitempty"`
	CanPublish     bool   `json:"canPublish"`
	CanSubscribe   bool   `json:"canSubscribe"`
	CanPublishData bool   `json:"canPublishData"`
}

type mediaClaims struct {
	Video videoGrant `json:"video"`
	Name  string     `json:"name,omitempty"`
	jwt.RegisteredClaims
}

// MediaToken issues a LiveKit access token for one room. Tokens are short-lived
// ("media tokens last for one call"): the join window is ttl, and the server
// can end the room at any time. canPublish is false for room listeners.
func (a *App) MediaToken(room, userID, nickname string, canPublish bool, ttl time.Duration) (Media, error) {
	now := a.Now()
	tok, err := jwt.NewWithClaims(jwt.SigningMethodHS256, mediaClaims{
		Video: videoGrant{Room: room, RoomJoin: true, CanPublish: canPublish, CanSubscribe: true, CanPublishData: true},
		Name:  nickname,
		RegisteredClaims: jwt.RegisteredClaims{
			Issuer: a.Cfg.LiveKitKey, Subject: userID, ID: userID,
			NotBefore: jwt.NewNumericDate(now.Add(-10 * time.Second)), ExpiresAt: jwt.NewNumericDate(now.Add(ttl)),
		},
	}).SignedString([]byte(a.Cfg.LiveKitSec))
	if err != nil {
		return Media{}, err
	}
	return Media{URL: a.Cfg.LiveKitURL, Token: tok, Room: room}, nil
}

// EndMedia closes a media room after a call has ended, so nobody keeps audio
// with a token that has not expired yet (hang-up, block, moderator action).
// It runs in the background and never fails the caller: the call is already
// over in the database, and closing a room twice is harmless.
func (a *App) EndMedia(room string) {
	if room == "" {
		return
	}
	a.Go(func(ctx context.Context) {
		ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
		defer cancel()
		if err := a.CloseRoom(ctx, room); err != nil {
			slog.Warn("media room not closed", "room", room, "err", err)
		}
	})
}

// closeLiveKitRoom is the default App.CloseRoom: LiveKit's RoomService
// DeleteRoom, which disconnects everyone. A room that no longer exists counts
// as closed.
func (a *App) closeLiveKitRoom(ctx context.Context, room string) error {
	now := a.Now()
	tok, err := jwt.NewWithClaims(jwt.SigningMethodHS256, mediaClaims{
		Video: videoGrant{RoomCreate: true},
		RegisteredClaims: jwt.RegisteredClaims{
			Issuer: a.Cfg.LiveKitKey, Subject: "shypy-api",
			NotBefore: jwt.NewNumericDate(now.Add(-10 * time.Second)), ExpiresAt: jwt.NewNumericDate(now.Add(time.Minute)),
		},
	}).SignedString([]byte(a.Cfg.LiveKitSec))
	if err != nil {
		return err
	}
	body, err := json.Marshal(map[string]string{"room": room})
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, liveKitHTTP(a.Cfg.LiveKitURL)+"/twirp/livekit.RoomService/DeleteRoom", bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+tok)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(res.Body, 1<<16))
	if res.StatusCode == http.StatusOK || res.StatusCode == http.StatusNotFound {
		return nil
	}
	return fmt.Errorf("livekit DeleteRoom: status %d", res.StatusCode)
}

// liveKitHTTP turns the client-facing ws(s):// URL into the http(s):// base of the server API.
func liveKitHTTP(url string) string {
	url = strings.TrimRight(url, "/")
	if rest, ok := strings.CutPrefix(url, "wss://"); ok {
		return "https://" + rest
	}
	if rest, ok := strings.CutPrefix(url, "ws://"); ok {
		return "http://" + rest
	}
	return url
}
