package money

// Gift matches Gift in docs/api.md. art is an icon name from design/src/icons.mjs.
type Gift struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Category string `json:"category"`
	Coins    int    `json:"coins"`
	Art      string `json:"art"`
	Color    string `json:"color"`
}

// catalogue is the ShyPy-original gift list (S3). Every gift has a fixed,
// visible price: there are no random or mystery gifts, and gifts have no cash
// value. IDs are stored in user_gifts and wish lists, so never rename one;
// retire a gift by removing it here (old ones still show by id on profiles).
var catalogue = []Gift{
	// Small thanks
	{"chai", "Cutting Chai", "thanks", 5, "cup", "#C8763A"},
	{"laddoo", "Laddoo", "thanks", 10, "smile", "#F2A93B"},
	{"high_five", "High Five", "thanks", 10, "hand", "#4FA3A5"},
	{"mango", "Mango", "thanks", 15, "sparkle", "#F6B92B"},
	{"thank_you_note", "Thank-you Note", "thanks", 20, "mail", "#7C8CF8"},

	// Festive
	{"diya", "Diya", "festive", 25, "bolt", "#F28C28"},
	{"marigold", "Marigold", "festive", 30, "sparkle", "#F59E0B"},
	{"kite", "Kite", "festive", 40, "send", "#3B9AE1"},
	{"rangoli", "Rangoli", "festive", 60, "globe", "#D6457A"},
	{"fireworks", "Fireworks", "festive", 150, "sparkle", "#8B5CF6"},

	// Fun
	{"storybook", "Storybook", "fun", 35, "book", "#5B8DEF"},
	{"cricket_bat", "Cricket Bat", "fun", 50, "game", "#3FA66B"},
	{"movie_ticket", "Movie Ticket", "fun", 60, "play", "#E2574C"},
	{"guitar", "Guitar", "fun", 80, "music", "#B5651D"},
	{"auto_rickshaw", "Auto-rickshaw Ride", "fun", 100, "megaphone", "#F2C230"},

	// From the heart
	{"rose", "Rose", "heart", 20, "heart", "#E0455E"},
	{"heart", "Big Heart", "heart", 50, "heart", "#F0527A"},
	{"moonlight", "Moonlight", "heart", 120, "moon", "#6C7BD9"},
	{"star", "Star", "heart", 200, "star", "#F5B700"},

	// Grand
	{"trophy", "Trophy", "grand", 300, "cup", "#D4A017"},
	{"crown", "Crown", "grand", 500, "crown", "#E6B422"},
	{"shooting_star", "Shooting Star", "grand", 750, "star", "#9B6DFF"},
	{"palace", "Palace", "grand", 1000, "home", "#C2557A"},
}

var giftByID = func() map[string]Gift {
	m := make(map[string]Gift, len(catalogue))
	for _, g := range catalogue {
		m[g.ID] = g
	}
	return m
}()
