package account

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"regexp"
	"slices"
	"time"
	_ "time/tzdata" // quiet hours use IANA zone names; do not depend on the host having them

	"github.com/jackc/pgx/v5"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// Settings are JSON documents in user_settings (privacy, notifications, app),
// stored whole and read merged over the defaults so new keys get a default.

type QuietHours struct {
	Enabled bool   `json:"enabled"`
	Start   string `json:"start"`
	End     string `json:"end"`
	TZ      string `json:"tz"`
}

// Notifications is the P8 document. core.PushIfAllowed reads the same keys.
type Notifications struct {
	TalkRequests    bool       `json:"talkRequests"`
	Messages        bool       `json:"messages"`
	MessageRequests bool       `json:"messageRequests"`
	Comments        bool       `json:"comments"`
	FavesTopic      bool       `json:"favesTopic"`
	FavesAvailable  bool       `json:"favesAvailable"`
	ClubRooms       bool       `json:"clubRooms"`
	ClubMentions    bool       `json:"clubMentions"`
	Gifts           bool       `json:"gifts"`
	Offers          bool       `json:"offers"`
	QuietHours      QuietHours `json:"quietHours"`
}

// defaultNotifications: everything on except offers, which are opt-in (P8).
func defaultNotifications() Notifications {
	return Notifications{TalkRequests: true, Messages: true, MessageRequests: true, Comments: true, FavesTopic: true,
		FavesAvailable: true, ClubRooms: true, ClubMentions: true, Gifts: true, Offers: false,
		QuietHours: QuietHours{Enabled: false, Start: "23:00", End: "07:00", TZ: "Asia/Kolkata"}}
}

type AppSettings struct {
	Language         string `json:"language"`
	Theme            string `json:"theme"`
	NoiseSuppression bool   `json:"noiseSuppression"`
	UseLessData      bool   `json:"useLessData"`
}

func defaultAppSettings() AppSettings {
	return AppSettings{Language: "en", Theme: "system", NoiseSuppression: true, UseLessData: false}
}

var settingsColumns = []string{"privacy", "notifications", "app"}

// loadSettings reads one settings document over def.
func loadSettings[T any](ctx context.Context, q core.Querier, userID, col string, def T) (T, error) {
	if !slices.Contains(settingsColumns, col) {
		panic("unknown settings column " + col)
	}
	var raw []byte
	err := q.QueryRow(ctx, `select `+col+` from user_settings where user_id=$1`, userID).Scan(&raw)
	if err != nil && !core.IsNoRows(err) {
		return def, err
	}
	if len(raw) > 0 {
		_ = json.Unmarshal(raw, &def)
	}
	return def, nil
}

func saveSettings(ctx context.Context, q core.Querier, userID, col string, doc any) error {
	if !slices.Contains(settingsColumns, col) {
		panic("unknown settings column " + col)
	}
	b, err := json.Marshal(doc)
	if err != nil {
		return err
	}
	_, err = q.Exec(ctx, `insert into user_settings(user_id, `+col+`) values($1,$2)
		on conflict (user_id) do update set `+col+` = excluded.`+col, userID, b)
	return err
}

// patchInto applies a JSON merge of the request body onto doc: keys that are
// present replace the current value, everything else stays.
func patchInto(r *http.Request, doc any) error {
	b, err := io.ReadAll(http.MaxBytesReader(nil, r.Body, 64<<10))
	if err != nil {
		return httpx.Err(http.StatusBadRequest, "bad_request", "Invalid JSON body.")
	}
	if len(b) == 0 {
		return nil
	}
	if err := json.Unmarshal(b, doc); err != nil {
		return httpx.Validation("body", "A setting has the wrong type.")
	}
	return nil
}

// lockSettings makes sure the settings row exists and locks it for the transaction.
func lockSettings(ctx context.Context, tx pgx.Tx, userID string) error {
	if _, err := tx.Exec(ctx, `insert into user_settings(user_id) values($1) on conflict do nothing`, userID); err != nil {
		return err
	}
	_, err := tx.Exec(ctx, `select 1 from user_settings where user_id=$1 for update`, userID)
	return err
}

// ---------- privacy (P7) ----------

func (s *svc) getPrivacy(w http.ResponseWriter, r *http.Request) error {
	p, err := s.app.Privacy(r.Context(), s.app.DB, uid(r))
	if err != nil {
		return err
	}
	return httpx.OK(w, p)
}

func (s *svc) patchPrivacy(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	id := uid(r)
	var out core.Privacy
	err := s.app.Tx(ctx, func(tx pgx.Tx) error {
		if err := lockSettings(ctx, tx, id); err != nil {
			return err
		}
		p, err := s.app.Privacy(ctx, tx, id)
		if err != nil {
			return err
		}
		wasPrivate := p.PrivateBrowsing
		if err := patchInto(r, &p); err != nil {
			return err
		}
		switch {
		case !slices.Contains([]string{"everyone", "faves", "none"}, p.WhoCanTalk):
			return httpx.Validation("whoCanTalk", "Choose everyone, faves or none.")
		case !slices.Contains([]string{"everyone", "called", "none"}, p.WhoCanMessage):
			return httpx.Validation("whoCanMessage", "Choose everyone, called or none.")
		case !slices.Contains([]string{"faves", "none"}, p.WhoCanRing):
			return httpx.Validation("whoCanRing", "Choose faves or none.")
		case !slices.Contains([]string{"all", "include", "exclude"}, p.TopicStates.Mode):
			return httpx.Validation("topicStates", "Choose all, include or exclude.")
		}
		picked := []string{}
		if p.TopicStates.Mode != "all" {
			for _, st := range p.TopicStates.States {
				if !validState(st) {
					return httpx.Validation("topicStates", "Unknown state.")
				}
				if !slices.Contains(picked, st) {
					picked = append(picked, st)
				}
			}
			if len(picked) == 0 {
				return httpx.Validation("topicStates", "Pick at least one state.")
			}
		}
		p.TopicStates.States = picked
		if p.PrivateBrowsing && !wasPrivate {
			plus, err := s.app.IsPlus(ctx, tx, id)
			if err != nil {
				return err
			}
			if !plus {
				return httpx.ErrPlusRequired
			}
		}
		out = p
		return saveSettings(ctx, tx, id, "privacy", p)
	})
	if err != nil {
		return err
	}
	return httpx.OK(w, out)
}

// ---------- notifications (P8) ----------

var reClock = regexp.MustCompile(`^([01]\d|2[0-3]):[0-5]\d$`)

func (s *svc) getNotifications(w http.ResponseWriter, r *http.Request) error {
	n, err := loadSettings(r.Context(), s.app.DB, uid(r), "notifications", defaultNotifications())
	if err != nil {
		return err
	}
	return httpx.OK(w, n)
}

func (s *svc) patchNotifications(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	id := uid(r)
	var out Notifications
	err := s.app.Tx(ctx, func(tx pgx.Tx) error {
		if err := lockSettings(ctx, tx, id); err != nil {
			return err
		}
		n, err := loadSettings(ctx, tx, id, "notifications", defaultNotifications())
		if err != nil {
			return err
		}
		offers := n.Offers
		if err := patchInto(r, &n); err != nil {
			return err
		}
		if !reClock.MatchString(n.QuietHours.Start) || !reClock.MatchString(n.QuietHours.End) {
			return httpx.Validation("quietHours", "Use times like 23:00.")
		}
		if _, err := time.LoadLocation(n.QuietHours.TZ); err != nil || n.QuietHours.TZ == "" {
			return httpx.Validation("quietHours", "Unknown time zone.")
		}
		if n.Offers != offers {
			// The offers switch is the marketing consent: one place to give it, one to withdraw it.
			if err := setConsent(ctx, tx, id, "marketing", n.Offers); err != nil {
				return err
			}
		}
		out = n
		return saveSettings(ctx, tx, id, "notifications", n)
	})
	if err != nil {
		return err
	}
	return httpx.OK(w, out)
}

// ---------- app settings (P6) ----------

func (s *svc) getAppSettings(w http.ResponseWriter, r *http.Request) error {
	a, err := loadSettings(r.Context(), s.app.DB, uid(r), "app", defaultAppSettings())
	if err != nil {
		return err
	}
	return httpx.OK(w, a)
}

func (s *svc) patchAppSettings(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	id := uid(r)
	var out AppSettings
	err := s.app.Tx(ctx, func(tx pgx.Tx) error {
		if err := lockSettings(ctx, tx, id); err != nil {
			return err
		}
		a, err := loadSettings(ctx, tx, id, "app", defaultAppSettings())
		if err != nil {
			return err
		}
		if err := patchInto(r, &a); err != nil {
			return err
		}
		if !slices.Contains([]string{"en", "hi"}, a.Language) {
			return httpx.Validation("language", "Choose English or Hindi.")
		}
		if !slices.Contains([]string{"system", "light", "dark"}, a.Theme) {
			return httpx.Validation("theme", "Choose system, light or dark.")
		}
		out = a
		return saveSettings(ctx, tx, id, "app", a)
	})
	if err != nil {
		return err
	}
	return httpx.OK(w, out)
}

// ---------- consents (P6 "My consents") ----------

type consentDef struct {
	Key, Title, Description string
	TitleHI, DescriptionHI  string
	// Required consents are needed to use ShyPy; withdrawing one sends the
	// user back to the rules and privacy step until it is given again.
	Required bool
}

var consentCatalog = []consentDef{
	{Key: "privacy_notice", Required: true, Title: "Privacy notice",
		Description:   "ShyPy uses your sign-in details, date of birth, profile, topics, messages and call records to run the service and keep it safe.",
		TitleHI:       "गोपनीयता सूचना",
		DescriptionHI: "ShyPy सेवा चलाने और उसे सुरक्षित रखने के लिए आपके साइन-इन विवरण, जन्म तिथि, प्रोफ़ाइल, टॉपिक, संदेश और कॉल रिकॉर्ड का उपयोग करता है।"},
	{Key: "community_rules", Required: true, Title: "Community rules",
		Description:   "You agree to follow the ShyPy community rules.",
		TitleHI:       "समुदाय के नियम",
		DescriptionHI: "आप ShyPy के समुदाय नियमों का पालन करने के लिए सहमत हैं।"},
	{Key: "marketing", Title: "Offers and tips",
		Description:   "ShyPy may send you notifications about offers, new features and tips.",
		TitleHI:       "ऑफ़र और सुझाव",
		DescriptionHI: "ShyPy आपको ऑफ़र, नई सुविधाओं और सुझावों की सूचनाएँ भेज सकता है।"},
	{Key: "analytics", Title: "Usage analytics",
		Description:   "ShyPy may measure how you use the app to improve it. Message, topic and call content is never included.",
		TitleHI:       "उपयोग का विश्लेषण",
		DescriptionHI: "ऐप को बेहतर बनाने के लिए ShyPy यह माप सकता है कि आप इसे कैसे इस्तेमाल करते हैं। संदेश, टॉपिक और कॉल की सामग्री कभी शामिल नहीं होती।"},
}

type Consent struct {
	Key         string     `json:"key"`
	Title       string     `json:"title"`
	Description string     `json:"description"`
	Granted     bool       `json:"granted"`
	At          *time.Time `json:"at"`
	Required    bool       `json:"required"`
}

func setConsent(ctx context.Context, q core.Querier, userID, key string, granted bool) error {
	_, err := q.Exec(ctx, `insert into consents(user_id, key, granted) values($1,$2,$3)
		on conflict (user_id, key) do update set granted = excluded.granted, at = now()`, userID, key, granted)
	return err
}

func (s *svc) consents(ctx context.Context, q core.Querier, userID string) ([]Consent, error) {
	rows, err := q.Query(ctx, `select key, granted, at from consents where user_id=$1`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	hindi := s.app.UserLanguage(ctx, userID) == "hi"
	out := make([]Consent, len(consentCatalog))
	for i, d := range consentCatalog {
		out[i] = Consent{Key: d.Key, Title: d.Title, Description: d.Description, Required: d.Required}
		if hindi {
			out[i].Title, out[i].Description = d.TitleHI, d.DescriptionHI
		}
	}
	for rows.Next() {
		var key string
		var granted bool
		var at time.Time
		if err := rows.Scan(&key, &granted, &at); err != nil {
			return nil, err
		}
		for i := range out {
			if out[i].Key == key {
				at = at.UTC()
				out[i].Granted, out[i].At = granted, &at
			}
		}
	}
	return out, rows.Err()
}

func (s *svc) listConsents(w http.ResponseWriter, r *http.Request) error {
	list, err := s.consents(r.Context(), s.app.DB, uid(r))
	if err != nil {
		return err
	}
	return httpx.OK(w, list)
}

// putConsent gives or withdraws one consent in a single call.
func (s *svc) putConsent(w http.ResponseWriter, r *http.Request) error {
	key := r.PathValue("key")
	if !slices.ContainsFunc(consentCatalog, func(d consentDef) bool { return d.Key == key }) {
		return httpx.ErrNotFound
	}
	var in struct {
		Granted *bool `json:"granted"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if in.Granted == nil {
		return httpx.Validation("granted", "Say true or false.")
	}
	ctx := r.Context()
	id := uid(r)
	var list []Consent
	err := s.app.Tx(ctx, func(tx pgx.Tx) error {
		if err := setConsent(ctx, tx, id, key, *in.Granted); err != nil {
			return err
		}
		if key == "marketing" {
			if err := lockSettings(ctx, tx, id); err != nil {
				return err
			}
			n, err := loadSettings(ctx, tx, id, "notifications", defaultNotifications())
			if err != nil {
				return err
			}
			n.Offers = *in.Granted
			if err := saveSettings(ctx, tx, id, "notifications", n); err != nil {
				return err
			}
		}
		if key == "analytics" && !*in.Granted {
			// Withdrawing is as easy as giving (DPDP): collection stops and what was collected goes.
			if _, err := tx.Exec(ctx, `delete from analytics_events where user_id = $1`, id); err != nil {
				return err
			}
		}
		var err error
		list, err = s.consents(ctx, tx, id)
		return err
	})
	if err != nil {
		return err
	}
	for _, c := range list {
		if c.Key == key {
			return httpx.OK(w, c)
		}
	}
	return httpx.ErrNotFound
}
