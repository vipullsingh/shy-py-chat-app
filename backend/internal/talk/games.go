package talk

import (
	"math/rand/v2"
	"net/http"
	"sync"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// GameState matches GameState in docs/api.md. Card is null while the invite is waiting.
type GameState struct {
	Game       string    `json:"game"`
	Status     string    `json:"status"` // invited | active
	InvitedBy  string    `json:"invitedBy"`
	Card       *GameCard `json:"card"`
	TurnUserID string    `json:"turnUserId"`
}

type GameCard struct {
	Index   int      `json:"index"`
	Text    string   `json:"text"`
	Options []string `json:"options,omitempty"`
}

// liveCall is the in-memory side of a call: nothing here outlives the call.
type liveCall struct {
	a, b string

	mu      sync.Mutex
	videoBy string     // who asked to turn on video, "" when nobody
	game    *GameState // nil when no game is running
	order   []int      // shuffled deck positions
	at      int        // index into order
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
	lc.game.Card = &GameCard{Index: lc.at, Text: card.text, Options: card.options}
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
		return httpx.ErrNotFound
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

type deckCard struct {
	text    string
	options []string
}

func cards(texts ...string) []deckCard {
	out := make([]deckCard, len(texts))
	for i, t := range texts {
		out[i] = deckCard{text: t}
	}
	return out
}

func rather(pairs ...[2]string) []deckCard {
	out := make([]deckCard, len(pairs))
	for i, p := range pairs {
		out[i] = deckCard{text: "Would you rather…", options: []string{p[0], p[1]}}
	}
	return out
}

// decks holds the launch games (PRD C6). Every card is written by ShyPy:
// friendly, safe for strangers, and never sexual or about personal contact details.
var decks = map[string][]deckCard{
	// Question cards: take turns answering.
	"questions": cards(
		"What is a small thing that made you smile this week?",
		"Which food from your childhood do you still crave?",
		"If you could wake up in any Indian city tomorrow, which one and why?",
		"What song do you play on repeat these days?",
		"What is the best advice anyone has given you?",
		"Which festival do you look forward to the most?",
		"Tea or coffee — and how exactly do you take it?",
		"What is a skill you would love to learn this year?",
		"Which film can you watch again and again?",
		"What did you want to be when you were ten?",
		"What is your favourite way to spend a rainy day?",
		"Who is the funniest person you know, and what makes them funny?",
		"What is one thing most people get wrong about your home town?",
		"Which language would you love to speak fluently?",
		"What is the kindest thing a stranger has done for you?",
		"Mountains or beaches? Tell me about your best trip.",
		"What is a habit you are proud of?",
		"Which street food would you defend in any argument?",
		"What was the last thing you learned that surprised you?",
		"If you had a free day with no phone, what would you do?",
		"Which teacher do you still remember, and why?",
		"What is your comfort show or comfort film?",
		"What is something you are looking forward to this month?",
		"Which cricket match or sports moment will you never forget?",
	),
	// Two truths and a lie: say three things on the theme; the other person finds the lie.
	"truths": cards(
		"Two truths and a lie about your school days.",
		"Two truths and a lie about food you have eaten.",
		"Two truths and a lie about places you have travelled to.",
		"Two truths and a lie about your hidden talents.",
		"Two truths and a lie about your family traditions.",
		"Two truths and a lie about your first job or first day at college.",
		"Two truths and a lie about animals you have met.",
		"Two truths and a lie about films you have watched.",
		"Two truths and a lie about things you are scared of.",
		"Two truths and a lie about your childhood games.",
		"Two truths and a lie about festivals you have celebrated.",
		"Two truths and a lie about things you can cook.",
		"Two truths and a lie about sports you have played.",
		"Two truths and a lie about your morning routine.",
		"Two truths and a lie about languages you know a few words of.",
		"Two truths and a lie about famous places you have seen.",
		"Two truths and a lie about your worst haircut or fashion choice.",
		"Two truths and a lie about music you love.",
		"Two truths and a lie about things you collected as a child.",
		"Two truths and a lie about a train or bus journey.",
		"Two truths and a lie about your favourite season.",
		"Two truths and a lie about prizes or competitions you took part in.",
	),
	// Would you rather: pick one and say why.
	"rather": rather(
		[2]string{"Only eat sweet food for a year", "Only eat spicy food for a year"},
		[2]string{"Live in the mountains", "Live by the sea"},
		[2]string{"Be able to fly", "Be able to become invisible"},
		[2]string{"Always be ten minutes late", "Always be twenty minutes early"},
		[2]string{"Give up films", "Give up music"},
		[2]string{"Travel a hundred years into the past", "Travel a hundred years into the future"},
		[2]string{"Speak every language", "Play every instrument"},
		[2]string{"Have chai with your favourite actor", "Have dinner with your favourite cricketer"},
		[2]string{"Never use a phone again", "Never watch a screen bigger than a phone again"},
		[2]string{"Have summer all year", "Have monsoon all year"},
		[2]string{"Be famous for singing", "Be famous for cooking"},
		[2]string{"Explore space", "Explore the deep ocean"},
		[2]string{"Read minds for one day", "See the future for one day"},
		[2]string{"Live without mangoes", "Live without chocolate"},
		[2]string{"Take a long train journey", "Take a short flight"},
		[2]string{"Have a personal chef", "Have a personal driver"},
		[2]string{"Be the funniest person in the room", "Be the smartest person in the room"},
		[2]string{"Wake up at 5 every day", "Sleep at 3 every night"},
		[2]string{"Talk to animals", "Understand every baby"},
		[2]string{"Win a quiz show", "Win a dance show"},
		[2]string{"Always have to sing instead of speak", "Always have to dance when you walk"},
		[2]string{"Relive your best holiday", "Go on a brand new one"},
	),
	// Guess the word: the person whose turn it is thinks of something and describes it
	// without naming it; the other person guesses.
	"guess": cards(
		"Think of a festival. Describe it without saying its name.",
		"Think of a street food. Describe it without saying its name.",
		"Think of an Indian city. Describe it without saying its name.",
		"Think of a famous film. Describe it without saying the title.",
		"Think of an animal. Describe it without saying its name.",
		"Think of a sport. Describe it without saying its name.",
		"Think of a fruit. Describe it without saying its name.",
		"Think of a musical instrument. Describe it without saying its name.",
		"Think of a job. Describe it without saying what it is called.",
		"Think of a famous monument. Describe it without saying its name.",
		"Think of something in a kitchen. Describe it without saying its name.",
		"Think of a sweet dish. Describe it without saying its name.",
		"Think of a season. Describe it without saying its name.",
		"Think of a vehicle. Describe it without saying its name.",
		"Think of a cartoon or story character. Describe them without saying the name.",
		"Think of a song everyone knows. Describe it without singing or naming it.",
		"Think of a spice. Describe it without saying its name.",
		"Think of a game children play. Describe it without saying its name.",
		"Think of something you take on a trip. Describe it without saying its name.",
		"Think of a river or a sea. Describe it without saying its name.",
		"Think of a school subject. Describe it without saying its name.",
		"Think of a colour. Describe things of that colour until it is guessed.",
	),
}
