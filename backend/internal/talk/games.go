package talk

import (
	"math/rand/v2"
	"net/http"
	"sync"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
	"time"
)

// GameState matches GameState in docs/api.md. Card is null while the invite is waiting.
type GameState struct {
	Game       string    `json:"game"`
	Status     string    `json:"status"` // invited | active
	InvitedBy  string    `json:"invitedBy"`
	Card       *GameCard `json:"card"`
	TurnUserID string    `json:"turnUserId"`
}

// GameCard carries the card in English and Hindi; each phone shows its own language.
type GameCard struct {
	Index     int      `json:"index"`
	Text      string   `json:"text"`
	TextHi    string   `json:"textHi"`
	Options   []string `json:"options,omitempty"`
	OptionsHi []string `json:"optionsHi,omitempty"`
}

// liveCall is the in-memory side of a call: nothing here outlives the call.
type liveCall struct {
	a, b string

	mu      sync.Mutex
	videoBy string     // who asked to turn on video, "" when nobody
	game    *GameState // nil when no game is running
	order   []int      // shuffled deck positions
	at      int        // index into order
	chat    []chatLine // in-call text, held in memory only until the call ends
}

// chatLine is one in-call message. It is written to the database only if the
// two people are chat contacts when the call ends (keepCallChat).
type chatLine struct {
	from, text string
	at         time.Time
}

func (lc *liveCall) other(user string) string {
	if lc.a == user {
		return lc.b
	}
	return lc.a
}

// deal puts the card at lc.at on the table, reshuffling when the deck runs out.
func (lc *liveCall) deal() {
	deck := decks[lc.game.Game]
	if lc.at >= len(lc.order) {
		lc.order, lc.at = rand.Perm(len(deck)), 0
	}
	card := deck[lc.order[lc.at]]
	lc.game.Card = &GameCard{Index: lc.at, Text: card.text, TextHi: card.textHi, Options: card.options, OptionsHi: card.optionsHi}
}

// play applies one game action for user and returns the new state (nil = no game).
func (lc *liveCall) play(user, action, game string) (*GameState, error) {
	lc.mu.Lock()
	defer lc.mu.Unlock()
	noGame := httpx.Conflict("no_game", "There's no game running.")
	switch action {
	case "invite":
		if _, ok := decks[game]; !ok {
			return nil, httpx.Validation("game", "Choose a game.")
		}
		if lc.game != nil && lc.game.Status == "active" {
			return nil, httpx.Conflict("game_running", "End the current game first.")
		}
		lc.game = &GameState{Game: game, Status: "invited", InvitedBy: user, TurnUserID: user}
	case "accept":
		if lc.game == nil || lc.game.Status != "invited" || lc.game.InvitedBy == user {
			return nil, httpx.Conflict("no_game_invite", "There's no game invite to accept.")
		}
		lc.game.Status = "active"
		lc.order, lc.at = rand.Perm(len(decks[lc.game.Game])), 0
		lc.deal()
	case "decline", "end":
		// Leaving a game never ends the call.
		lc.game = nil
	case "next", "skip":
		if lc.game == nil || lc.game.Status != "active" {
			return nil, noGame
		}
		lc.at++
		lc.deal()
		if action == "next" { // a skipped card does not use up the turn
			lc.game.TurnUserID = lc.other(lc.game.TurnUserID)
		}
	default:
		return nil, httpx.Validation("action", "Unknown action.")
	}
	if lc.game == nil {
		return nil, nil
	}
	state := *lc.game
	if lc.game.Card != nil {
		card := *lc.game.Card
		state.Card = &card
	}
	return &state, nil
}

func (s *service) callGame(w http.ResponseWriter, r *http.Request) error {
	ctx, me := r.Context(), uid(r)
	var in struct {
		Action string `json:"action"`
		Game   string `json:"game"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if !s.app.Cfg.Features.Games {
		return httpx.Err(http.StatusForbidden, "feature_off", "This isn't available yet.")
	}
	c, err := s.participantCall(ctx, s.app.DB, r)
	if err != nil {
		return err
	}
	if c.Status == "ended" {
		return errCallEnded
	}
	state, err := s.liveCall(c).play(me, in.Action, in.Game)
	if err != nil {
		return err
	}
	// Both people get the same card in the same frame.
	out := map[string]any{"callId": c.ID, "game": state}
	s.app.Hub.SendMany([]string{c.A, c.B}, "call.game", out)
	return httpx.OK(w, map[string]any{"game": state})
}
