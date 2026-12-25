package account

import (
	"net/http"
	"os"
	"slices"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// Static reference data served by GET /v1/meta. The app caches it; anything
// here can change without an app release.

type keyName struct {
	Key  string `json:"key"`
	Name string `json:"name"`
}

type language struct {
	Code       string `json:"code"`
	Name       string `json:"name"`
	NativeName string `json:"nativeName"`
}

type interestGroup struct {
	Name  string   `json:"name"`
	Items []string `json:"items"`
}

type supportService struct {
	Name  string `json:"name"`
	Phone string `json:"phone"`
}

// The 13 launch languages (docs/api.md Lang.code).
var languages = []language{
	{"en", "English", "English"},
	{"hi", "Hindi", "हिन्दी"},
	{"ta", "Tamil", "தமிழ்"},
	{"te", "Telugu", "తెలుగు"},
	{"bn", "Bengali", "বাংলা"},
	{"mr", "Marathi", "मराठी"},
	{"gu", "Gujarati", "ગુજરાતી"},
	{"kn", "Kannada", "ಕನ್ನಡ"},
	{"ml", "Malayalam", "മലയാളം"},
	{"pa", "Punjabi", "ਪੰਜਾਬੀ"},
	{"or", "Odia", "ଓଡ଼ିଆ"},
	{"ur", "Urdu", "اردو"},
	{"as", "Assamese", "অসমীয়া"},
}

// The 28 states followed by the 8 union territories.
var states = []string{
	"Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh", "Goa", "Gujarat", "Haryana",
	"Himachal Pradesh", "Jharkhand", "Karnataka", "Kerala", "Madhya Pradesh", "Maharashtra", "Manipur",
	"Meghalaya", "Mizoram", "Nagaland", "Odisha", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana",
	"Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal",
	"Andaman and Nicobar Islands", "Chandigarh", "Dadra and Nagar Haveli and Daman and Diu", "Delhi",
	"Jammu and Kashmir", "Ladakh", "Lakshadweep", "Puducherry",
}

var categories = []keyName{
	{"chat", "Just chat"}, {"advice", "Advice"}, {"language", "Language practice"}, {"stories", "Stories"},
	{"music", "Music"}, {"movies", "Movies and shows"}, {"sports", "Sports"}, {"gaming", "Gaming"},
	{"study", "Study and exams"}, {"career", "Work and career"}, {"tech", "Tech"}, {"relationships", "Relationships"},
	{"wellness", "Mind and wellness"}, {"food", "Food"}, {"travel", "Travel"}, {"other", "Something else"},
}

var interestGroups = []interestGroup{
	{"Music", []string{"Bollywood music", "Indie music", "Classical music", "Hip-hop", "K-pop", "Punjabi music", "Ghazals", "Singing", "Playing guitar", "Old Hindi songs"}},
	{"Movies and shows", []string{"Movies", "Bollywood", "South Indian cinema", "Web series", "Anime", "K-dramas", "Stand-up comedy", "Documentaries", "Reality TV", "Theatre"}},
	{"Sports and fitness", []string{"Cricket", "Football", "Badminton", "Kabaddi", "Chess", "Gym", "Yoga", "Running", "Cycling", "Basketball", "Tennis"}},
	{"Gaming and tech", []string{"Mobile gaming", "BGMI", "PC gaming", "Esports", "Coding", "Gadgets", "AI", "Startups", "Design", "Crypto"}},
	{"Learning and work", []string{"Learning English", "Learning languages", "UPSC", "Exam prep", "Career advice", "Public speaking", "Studying abroad", "Finance", "Science", "History"}},
	{"Arts and reading", []string{"Books", "Poetry", "Shayari", "Writing", "Photography", "Drawing", "Dance", "Podcasts", "Fashion", "Crafts"}},
	{"Food and travel", []string{"Cooking", "Street food", "Chai", "Coffee", "Baking", "Travel", "Road trips", "Trekking", "Mountains", "Beaches"}},
	{"Life", []string{"Late-night talks", "Friendship", "Relationships", "Mental wellness", "Spirituality", "Astrology", "Pets", "Family", "Memes", "Hostel life", "Night owls", "Early birds"}},
}

var starterPrompts = []keyName{
	{"advice", "Get advice"}, {"language", "Practise a language"}, {"chat", "Just chat"},
	{"story", "Tell me a story"}, {"wake", "Wake me up"},
}

// Keys of the ShyPy avatar illustrations bundled with the app.
var illustrations = []string{
	"mango", "kite", "chai", "peacock", "lotus", "auto", "moon", "parrot", "tiger", "sitar", "cloud", "rocket",
}

// The nine report reasons of R1.
var reportReasons = []keyName{
	{"underage", "Someone may be under 18"}, {"sexual", "Sexual content"}, {"harassment", "Harassment or hate"},
	{"threat", "Threat or danger"}, {"self_harm", "Self-harm concern"}, {"scam", "Scam or spam"},
	{"personal_data", "Sharing personal data"}, {"impersonation", "Impersonation"}, {"other", "Something else"},
}

var complimentTags = []keyName{
	{"great_listener", "Great listener"}, {"funny", "Funny"}, {"kind", "Kind"}, {"helped_language", "Helped my language"},
}

var clubCategories = []keyName{
	{"languages", "Languages"}, {"music", "Music"}, {"gaming", "Gaming"}, {"advice", "Advice"}, {"tech", "Tech"},
	{"lifestyle", "Lifestyle"}, {"movies", "Movies and shows"}, {"sports", "Sports"}, {"study", "Study"}, {"other", "More"},
}

var presetClubRules = []string{
	"Be kind and respectful.",
	"No sexual content.",
	"No hate or harassment.",
	"Don't share personal details such as phone numbers or addresses.",
	"No recording of rooms or calls.",
	"No spam or self-promotion.",
	"Stay on topic.",
	"Listen when others are speaking.",
}

// Indian self-harm support services shown after a self-harm report (R1).
// VERIFY BEFORE RELEASE: the PRD requires these numbers to be checked before
// every release. They were not verified when this list was written.
var supportServices = []supportService{
	{"Tele-MANAS (Government of India, 24x7)", "14416"},      // verify before release
	{"KIRAN Mental Health Helpline (24x7)", "1800-599-0019"}, // verify before release
	{"iCall (TISS)", "9152987821"},                           // verify before release
	{"Vandrevala Foundation (24x7)", "9999666555"},           // verify before release
	{"AASRA (24x7)", "9820466726"},                           // verify before release
	{"Emergency", "112"},                                     // verify before release
}

// Avatar shapes Plus members can pick (P3).
var avatarShapes = []string{"circle", "squircle", "hexagon", "flower", "heart", "star"}

func envOr(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}

func (s *svc) meta(w http.ResponseWriter, _ *http.Request) error {
	w.Header().Set("Cache-Control", "public, max-age=300")
	return httpx.OK(w, map[string]any{
		"minVersion":      map[string]string{"ios": envOr("MIN_VERSION_IOS", "1.0.0"), "android": envOr("MIN_VERSION_ANDROID", "1.0.0")},
		"languages":       languages,
		"states":          states,
		"categories":      categories,
		"interestGroups":  interestGroups,
		"starterPrompts":  starterPrompts,
		"illustrations":   illustrations,
		"reportReasons":   reportReasons,
		"complimentTags":  complimentTags,
		"clubCategories":  clubCategories,
		"presetClubRules": presetClubRules,
		"supportServices": supportServices,
		// Placeholder: the named Grievance Officer (IT Rules) must be published before release.
		"grievanceOfficer": map[string]string{
			"name":    envOr("GRIEVANCE_OFFICER_NAME", "Grievance Officer, ShyPy"),
			"email":   envOr("GRIEVANCE_OFFICER_EMAIL", "grievance@shypy.example"),
			"address": envOr("GRIEVANCE_OFFICER_ADDRESS", "To be published before release"),
		},
		"avatarShapes": avatarShapes,
	})
}

func validLanguage(code string) bool {
	return slices.ContainsFunc(languages, func(l language) bool { return l.Code == code })
}

func validState(name string) bool { return slices.Contains(states, name) }

func validInterest(name string) bool {
	for _, g := range interestGroups {
		if slices.Contains(g.Items, name) {
			return true
		}
	}
	return false
}
