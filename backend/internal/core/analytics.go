package core

import (
	"context"
	"log/slog"
	"net/http"
	"regexp"
)

// Product analytics (PRD §11). An event is a name plus its context: user,
// screen, app version, platform, country and plan. It carries no free text at
// all, so message text, topic text, notes and audio cannot reach it.
//
// Events are recorded on the server, where the action is known to have
// happened, and only for people who have given the "analytics" consent (P6).
// Most events are one successful request, listed in routeEvents; the few that
// are not (a sign-in, an expiry job, a moderator's action) call Track.

// Event is an analytics event and the screen it belongs to.
type Event struct{ Name, Screen string }

// routeEvents maps a route pattern to the event a successful call records.
var routeEvents = map[string]Event{
	// Onboarding (welcome_view happens before sign-in, with nobody to attribute it to)
	"POST /v1/onboarding/age":         {"age_pass", "O4"},
	"POST /v1/onboarding/rules":       {"rules_accept", "O5"},
	"POST /v1/onboarding/profile":     {"profile_done", "O6"},
	"POST /v1/onboarding/permissions": {"onboarding_done", "O8"},
	// Topics
	"POST /v1/topics":               {"topic_create", "H3"},
	"GET /v1/topics/{id}":           {"topic_view", "H4"},
	"POST /v1/topics/{id}/comments": {"comment_create", "H4"},
	"POST /v1/topics/{id}/promote":  {"topic_promote", "H5"},
	// Calls
	"POST /v1/talk-requests":             {"request_send", "C1"},
	"POST /v1/talk-requests/{id}/accept": {"request_accept", "C2"},
	"POST /v1/talk-requests/{id}/skip":   {"request_decline", "C2"},
	"POST /v1/calls/{id}/connected":      {"call_connect", "C3"},
	"POST /v1/calls/{id}/end":            {"call_end", "C4"},
	"POST /v1/calls/{id}/rate":           {"call_rate", "C7"},
	// Carousel (card_request is recorded by the request handler, which knows the source)
	"GET /v1/carousel":       {"carousel_view", "H7"},
	"POST /v1/carousel/skip": {"card_skip", "H7"},
	"POST /v1/carousel/undo": {"card_undo", "H7"},
	// Clubs
	"GET /v1/clubs/{id}":        {"club_view", "K2"},
	"POST /v1/clubs/{id}/join":  {"club_join", "K2"},
	"POST /v1/clubs/{id}/rooms": {"room_start", "K4"},
	"POST /v1/rooms/{id}/join":  {"room_join", "K4"},
	"POST /v1/rooms/{id}/leave": {"room_leave", "K4"},
	// Money
	"GET /v1/plus":          {"plus_view", "S1"},
	"POST /v1/plus/verify":  {"plus_buy", "S1"},
	"POST /v1/coins/verify": {"coins_buy", "S2"},
	"POST /v1/gifts/send":   {"gift_send", "S3"},
	// Safety
	"POST /v1/reports":                 {"report_send", "R1"},
	"PUT /v1/blocks/{userId}":          {"block", "R2"},
	"POST /v1/restriction/{id}/appeal": {"appeal_send", "R3"},
}

// Events recorded with Track, outside routeEvents.
var (
	EventSignIn        = Event{"signin_success", "O3"}
	EventRequestExpire = Event{"request_expire", "C1"}
	EventCardRequest   = Event{"card_request", "H7"}
	EventRestriction   = Event{"restriction_apply", "R3"}
	EventAppealResult  = Event{"appeal_result", "R3"}
)

// launchCountry is the only market ShyPy runs in (PRD §1). Replace it with a
// per-user value when a second country is added.
const launchCountry = "IN"

var reClientTag = regexp.MustCompile(`^[A-Za-z0-9._-]{1,24}$`)

// clientTag reads a short identifying header (app version, platform). Anything
// that is not a plain short token is dropped, so no free text gets in this way.
func clientTag(r *http.Request, header string) string {
	if r == nil {
		return ""
	}
	if v := r.Header.Get(header); reClientTag.MatchString(v) {
		return v
	}
	return ""
}

// Track records one event for a user, in the background. r may be nil for
// events that do not come from that user's own request. Nothing is stored
// unless the user has given the analytics consent; it never fails the caller.
func (a *App) Track(userID string, ev Event, r *http.Request) {
	if userID == "" {
		return
	}
	version, platform := clientTag(r, "X-App-Version"), clientTag(r, "X-Platform")
	a.Go(func(ctx context.Context) {
		_, err := a.DB.Exec(ctx, `insert into analytics_events(user_id, name, screen, app_version, platform, country, plan)
			select u.id, $2, $3, $4, $5, $6, u.plan_tier from users u where u.id = $1
			and exists(select 1 from consents c where c.user_id = u.id and c.key = 'analytics' and c.granted)`,
			userID, ev.Name, ev.Screen, version, platform, launchCountry)
		if err != nil {
			slog.Error("analytics event", "name", ev.Name, "err", err)
		}
	})
}
