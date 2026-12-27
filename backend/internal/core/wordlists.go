package core

import (
	"strings"
	"unicode"
)

// The built-in word lists for the text safety check (PRD H3). Two lists:
//
//   - banned: text containing one is refused outright;
//   - watch: text containing one is posted "held" until a moderator looks.
//
// Both hold English, Hindi in Devanagari and Hindi typed in Latin letters.
// They are a floor, not the whole answer: admins extend both lists from the
// console (table wordlist), and a hosted moderation provider can replace the
// check behind CheckText later. Words match as whole words (see containsWord),
// so "grape" or "Scunthorpe" never trip the list.

// builtinBanned: sexual solicitation and explicit sexual terms, sexual
// violence, the abuse terms that are never ordinary speech, and telling
// someone to hurt themselves.
var builtinBanned = []string{
	// English
	"nudes", "nude pics", "sext", "sexting", "sex chat", "sex call", "phone sex", "video sex", "cam sex", "porn", "porno",
	"xxx", "escort", "escorts", "call girl", "call girls", "call boy", "gigolo", "hooker", "prostitute", "blowjob",
	"handjob", "boobs pic", "dick pic", "dick pics", "horny", "rape", "rapist", "raping", "molest", "pedo", "pedophile",
	"child porn", "kill yourself", "kys", "go die", "slut", "whore", "bitch", "bastard", "motherfucker", "fucker",
	"cunt", "faggot", "nigger", "nigga", "retard",
	// Hindi in Latin letters
	"madarchod", "maderchod", "madarchot", "behenchod", "bhenchod", "behnchod", "bhosdike", "bhosadike", "bhosdiwale",
	"bhosda", "chutiya", "chutiye", "chutia", "chootiya", "chootiye", "gaandu", "gandu", "gaand", "lund", "lauda", "lawda", "lodu", "chut",
	"randi", "raand", "randwa", "harami", "haramzada", "haramzadi", "haramkhor", "kutiya", "kamina", "kamini",
	"chinal", "bhadwa", "bhadwe", "jhaant", "chod", "chodna", "chudai", "chudwa", "balatkar", "mar ja", "marja",
	// Hindi in Devanagari
	"मादरचोद", "बहनचोद", "भेनचोद", "भोसड़ीके", "भोसड़ी", "चूतिया", "चूतिये", "गांडू", "गाँडू", "गांड", "गाँड", "लंड", "लौड़ा",
	"चूत", "रंडी", "रांड", "हरामी", "हरामज़ादा", "हरामजादा", "हरामज़ादी", "हरामखोर", "कुतिया", "कमीना", "कमीनी", "छिनाल",
	"भड़वा", "भड़वे", "चुदाई", "चोदना", "बलात्कार", "मर जा", "नंगी फोटो", "सेक्स चैट", "सेक्स कॉल",
}

// builtinWatch: words that are often innocent but are also how solicitation,
// scams, drugs and self-harm show up. A person decides.
var builtinWatch = []string{
	// English
	"hookup", "hook up", "hookups", "one night stand", "friends with benefits", "fwb", "nsa fun", "sugar daddy",
	"sugar mommy", "sugar baby", "paid meet", "paid service", "full service", "massage service", "body massage",
	"send money", "need money urgently", "paytm me", "gpay me", "phonepe me", "upi id",
	"gift card", "recharge karo", "investment plan", "double your money", "earn daily",
	"work from home job", "crypto tips", "betting tips", "satta", "matka", "loan offer",
	"weed", "ganja", "charas", "drugs", "mdma", "cocaine", "lsd", "stuff available",
	"suicide", "self harm", "cut myself", "end my life", "want to die", "no reason to live",
	"underage", "school girl", "school boy", "15 years old", "16 years old", "17 years old",
	"hot girl", "hot boy", "bold talk", "dirty talk", "naughty talk", "adult talk", "18+ talk",
	// Hindi in Latin letters
	"paise bhejo", "paisa bhejo", "paise chahiye", "daru party", "maal chahiye", "maal milega",
	"gandi baat", "gandi baatein", "ashleel", "mar jaunga", "mar jaungi", "jeena nahi", "khudkushi",
	"aatmahatya", "naabalig",
	// Hindi in Devanagari
	"पैसे भेजो", "पैसा भेजो", "पैसे चाहिए", "गांजा", "चरस", "माल चाहिए", "माल मिलेगा", "गंदी बात",
	"गंदी बातें", "अश्लील", "आत्महत्या", "खुदकुशी", "ख़ुदकुशी", "मर जाऊंगा", "मर जाऊंगी", "जीना नहीं", "नाबालिग",
	"सट्टा", "मटका",
}

// leet undoes the common letter swaps people use to slip past a word list.
var leet = strings.NewReplacer("0", "o", "1", "i", "3", "e", "4", "a", "5", "s", "7", "t", "@", "a", "$", "s", "!", "i",
	"\u200b", "", "\u200c", "", "\u200d", "", "\ufeff", "")

// normalizeForWords prepares text for the word lists: lower case with the
// letter swaps undone.
func normalizeForWords(text string) string {
	return leet.Replace(strings.ToLower(text))
}

// squeeze cuts every run of the same character down to keep characters. It
// reports whether the text held a run of three or more, which nobody types by
// accident ("sluuuut").
func squeeze(text string, keep int) (out string, stretched bool) {
	var b strings.Builder
	b.Grow(len(text))
	var last rune
	run := 0
	for _, r := range text {
		if r == last {
			run++
		} else {
			last, run = r, 1
		}
		if run <= keep {
			b.WriteRune(r)
		}
		if run >= 3 {
			stretched = true
		}
	}
	return b.String(), stretched
}

// wordRune reports whether r is part of a word: a letter, a digit, or a mark
// (Devanagari vowel signs are marks, and belong to the word they sit on).
func wordRune(r rune) bool {
	return unicode.IsLetter(r) || unicode.IsDigit(r) || unicode.IsMark(r)
}

// containsWord reports whether text contains w as a whole word or phrase:
// the match may not continue a word on either side.
func containsWord(text, w string) bool {
	if w == "" {
		return false
	}
	for from := 0; ; {
		i := strings.Index(text[from:], w)
		if i < 0 {
			return false
		}
		start, end := from+i, from+i+len(w)
		before, _ := lastRune(text[:start])
		after, _ := firstRune(text[end:])
		if !wordRune(before) && !wordRune(after) {
			return true
		}
		from = end
	}
}

func firstRune(s string) (rune, bool) {
	for _, r := range s {
		return r, true
	}
	return 0, false
}

func lastRune(s string) (rune, bool) {
	var last rune
	found := false
	for _, r := range s {
		last, found = r, true
	}
	return last, found
}

// matchesList reports whether text holds any word of the list: as written,
// with letter swaps undone, or, when letters were stretched on purpose, with
// every repeated letter collapsed on both sides ("sluuuut" meets "slut",
// "boooobs" meets "boobs").
func matchesList(text string, list []string) bool {
	lower := strings.ToLower(text)
	normal := normalizeForWords(text)
	flat, stretched := squeeze(normal, 1)
	for _, w := range list {
		if containsWord(lower, w) || (normal != lower && containsWord(normal, w)) {
			return true
		}
		if stretched {
			if fw, _ := squeeze(w, 1); containsWord(flat, fw) {
				return true
			}
		}
	}
	return false
}
