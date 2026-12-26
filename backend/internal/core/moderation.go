package core

import (
	"context"
	"regexp"
	"strings"
	"sync"
	"unicode/utf8"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// The automated text check (PRD §10 "Automated checks"). It runs before or as
// content is posted. It is deliberately conservative: clear violations are
// rejected with a reason, and anything a person should look at is "held".

var (
	reLink   = regexp.MustCompile(`(?i)(https?://|www\.)\S+|\b[a-z0-9-]+\.(com|in|net|org|io|me|co|app|ly|gg|xyz)\b`)
	rePhone  = regexp.MustCompile(`(\+?\d[\s\-.]?){9,}\d`)
	reEmail  = regexp.MustCompile(`(?i)[a-z0-9._%+\-]+\s*(@|\(at\)|\[at\])\s*[a-z0-9.\-]+\.[a-z]{2,}`)
	reHandle = regexp.MustCompile(`(?i)(^|\s)@[a-z0-9_.]{3,}|\b(insta(gram)?|snap(chat)?|telegram|whats\s?app|tg|ig)\b\s*(id|handle|:|-|is)\s*[@:]?\s*[a-z0-9_.]{3,}`)
)

// builtinBanned seeds the word list; moderators extend it at runtime (wordlist table).
var builtinBanned = []string{"nudes", "sext", "porn", "escort", "rape", "kill yourself", "kys"}

// builtinWatch seeds the watch list: words that are not always a violation but
// that a person should look at before the text goes public (PRD H3 "held for
// review"). Admins extend it at runtime (wordlist table, kind 'watch').
var builtinWatch = []string{"hookup", "hook up", "sugar daddy", "sugar mommy", "send money", "paytm me", "upi id", "weed", "drugs", "suicide", "self harm"}

type wordCache struct {
	mu    sync.RWMutex
	words []string
	watch []string
}

var words = &wordCache{words: builtinBanned, watch: builtinWatch}

// LoadWordlist refreshes the banned-word cache from the database.
func (a *App) LoadWordlist(ctx context.Context) error {
	rows, err := a.DB.Query(ctx, `select word, kind from wordlist where kind in ('banned','watch')`)
	if err != nil {
		return err
	}
	defer rows.Close()
	list, watch := append([]string{}, builtinBanned...), append([]string{}, builtinWatch...)
	for rows.Next() {
		var w, kind string
		if err := rows.Scan(&w, &kind); err != nil {
			return err
		}
		if kind == "watch" {
			watch = append(watch, strings.ToLower(w))
		} else {
			list = append(list, strings.ToLower(w))
		}
	}
	words.mu.Lock()
	words.words, words.watch = list, watch
	words.mu.Unlock()
	return rows.Err()
}

// NeedsReview reports whether text that passed CheckText should still be held
// until a moderator has looked at it: it contains a word from the watch list.
func NeedsReview(text string) bool {
	lower := strings.ToLower(text)
	words.mu.RLock()
	defer words.mu.RUnlock()
	for _, w := range words.watch {
		if strings.Contains(lower, w) {
			return true
		}
	}
	return false
}

// TextRule selects which checks apply to a piece of text.
type TextRule struct {
	Field        string // field name for validation errors
	Min, Max     int    // length in characters (runes); Max 0 = no limit
	AllowLinks   bool   // private chat allows links (the app shows a warning)
	AllowContact bool   // private chat between contacts allows numbers and handles
}

// CheckText validates length and runs the automated safety check.
// It returns a validation or content_rejected error, or nil.
func CheckText(text string, rule TextRule) error {
	t := strings.TrimSpace(text)
	n := utf8.RuneCountInString(t)
	field := rule.Field
	if field == "" {
		field = "text"
	}
	if n < rule.Min {
		return httpx.Validation(field, "Too short.")
	}
	if rule.Max > 0 && n > rule.Max {
		return httpx.Validation(field, "Too long.")
	}
	lower := strings.ToLower(t)
	if !rule.AllowLinks && reLink.MatchString(lower) {
		return httpx.ContentRejected("Links aren't allowed here.")
	}
	if !rule.AllowContact {
		if rePhone.MatchString(lower) {
			return httpx.ContentRejected("Phone numbers aren't allowed. Keep personal details private.")
		}
		if reEmail.MatchString(lower) {
			return httpx.ContentRejected("Email addresses aren't allowed. Keep personal details private.")
		}
		if reHandle.MatchString(lower) {
			return httpx.ContentRejected("Social handles aren't allowed. Keep personal details private.")
		}
	}
	words.mu.RLock()
	defer words.mu.RUnlock()
	for _, w := range words.words {
		if strings.Contains(lower, w) {
			return httpx.ContentRejected("This breaks our community rules.")
		}
	}
	return nil
}

// CheckImage is the hook for the automated photo check (nudity and known
// child-abuse material matching). Without a provider configured it approves
// in dev and holds photos "in_review" in prod so a moderator sees them first.
//
// For a "rejected" photo, reason is one of the codes in docs/api.md (nudity,
// minor, violence, other) so the app can say why in the person's language.
func (a *App) CheckImage(_ context.Context, _ []byte, _ string) (status, reason string) {
	if a.Cfg.Dev() {
		return "ok", ""
	}
	return "in_review", ""
}

// SupportService is a helpline shown after a self-harm report (R1) and in the help screens.
type SupportService struct {
	Name  string `json:"name"`
	Phone string `json:"phone"`
}

// SupportServices is the one list of Indian support services.
// VERIFY BEFORE EACH RELEASE (PRD R1: "numbers checked before each release").
// They were not verified when this list was written.
var SupportServices = []SupportService{
	{"Tele-MANAS (Government of India, 24x7)", "14416"},
	{"KIRAN Mental Health Helpline (24x7)", "1800-599-0019"},
	{"iCall (TISS)", "9152987821"},
	{"Vandrevala Foundation (24x7)", "9999666555"},
	{"AASRA (24x7)", "9820466726"},
	{"Emergency", "112"},
}
