package core

import (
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
	Room           string `json:"room"`
	RoomJoin       bool   `json:"roomJoin"`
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
