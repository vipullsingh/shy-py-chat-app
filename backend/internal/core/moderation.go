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

type wordCache struct {
	mu    sync.RWMutex
	words []string
}

var words = &wordCache{words: builtinBanned}

// LoadWordlist refreshes the banned-word cache from the database.
func (a *App) LoadWordlist(ctx context.Context) error {
	rows, err := a.DB.Query(ctx, `select word from wordlist where kind='banned'`)
	if err != nil {
		return err
	}
	defer rows.Close()
	list := append([]string{}, builtinBanned...)
	for rows.Next() {
		var w string
		if err := rows.Scan(&w); err != nil {
			return err
		}
		list = append(list, strings.ToLower(w))
	}
	words.mu.Lock()
	words.words = list
	words.mu.Unlock()
	return rows.Err()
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
