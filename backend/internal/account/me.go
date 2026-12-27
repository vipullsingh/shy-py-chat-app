package account

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

var (
	genders    = []string{"woman", "man", "non_binary", "na"}
	langLevels = []string{"learning", "good", "fluent"}
	reColor    = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)
	reGiftID   = regexp.MustCompile(`^[a-z0-9_-]{1,40}$`)
)

// cleanNickname trims and validates a nickname (O6: 2–20 characters, no links,
// phone numbers or banned words; it need not be unique).
func (s *svc) cleanNickname(raw string) (string, error) {
	nick := strings.Join(strings.Fields(raw), " ")
	lim := s.app.Cfg.Limits
	if err := core.CheckText(nick, core.TextRule{Field: "nickname", Min: lim.NicknameMin, Max: lim.NicknameMax}); err != nil {
		return "", err
	}
	return nick, nil
}

func validateLanguages(langs []core.Lang, max int) error {
	if len(langs) == 0 {
		return httpx.Validation("languages", "Pick at least one language.")
	}
	if len(langs) > max {
		return httpx.Validation("languages", fmt.Sprintf("Pick up to %d languages.", max))
	}
	seen := map[string]bool{}
	for _, l := range langs {
		if !validLanguage(l.Code) || !slices.Contains(langLevels, l.Level) || seen[l.Code] {
			return httpx.Validation("languages", "Pick each language once, with a level.")
		}
		seen[l.Code] = true
	}
	return nil
}

// cleanInterests allows none (skipped) or InterestsMin–InterestsMax known interests.
func (s *svc) cleanInterests(in []string) ([]string, error) {
	lim := s.app.Cfg.Limits
	out := []string{}
	for _, i := range in {
		if !validInterest(i) {
			return nil, httpx.Validation("interests", "Unknown interest.")
		}
		if !slices.Contains(out, i) {
			out = append(out, i)
		}
	}
	if n := len(out); n != 0 && (n < lim.InterestsMin || n > lim.InterestsMax) {
		return nil, httpx.Validation("interests", fmt.Sprintf("Pick %d to %d interests, or skip.", lim.InterestsMin, lim.InterestsMax))
	}
	return out, nil
}

type avatarIn struct {
	Kind     string `json:"kind"`
	Key      string `json:"key"`
	UploadID string `json:"uploadId"`
}

// update collects "column = $n" assignments for one users row ($1 is the user ID).
type update struct {
	sets []string
	args []any
}

func (u *update) set(col string, v any) {
	u.args = append(u.args, v)
	u.sets = append(u.sets, fmt.Sprintf("%s = $%d", col, len(u.args)+1))
}

func (u *update) exec(ctx context.Context, q core.Querier, userID string) error {
	if len(u.sets) == 0 {
		return nil
	}
	_, err := q.Exec(ctx, `update users set `+strings.Join(u.sets, ", ")+`, updated_at = now() where id = $1`, append([]any{userID}, u.args...)...)
	return err
}

// applyAvatar validates an avatar choice and adds it to the update. A photo
// keeps the earlier illustration key as the fallback others see while the
// photo is in review or after it is rejected.
func (s *svc) applyAvatar(ctx context.Context, userID string, in avatarIn, up *update) error {
	switch in.Kind {
	case "illustration":
		if !slices.Contains(illustrations, in.Key) {
			return httpx.Validation("avatar", "Unknown illustration.")
		}
		up.set("avatar_kind", "illustration")
		up.set("avatar_key", in.Key)
		up.set("avatar_url", nil)
		up.set("avatar_status", "ok")
	case "photo":
		url, status, err := s.ownUpload(ctx, userID, in.UploadID, "avatar", "photo")
		if err != nil {
			return err
		}
		up.set("avatar_kind", "photo")
		up.set("avatar_url", url)
		up.set("avatar_status", status)
	default:
		return httpx.Validation("avatar", "Choose a photo or an illustration.")
	}
	return nil
}

func (s *svc) getMe(w http.ResponseWriter, r *http.Request) error {
	m, err := s.me(r.Context(), uid(r))
	if err != nil {
		return err
	}
	return httpx.OK(w, m)
}

// field decodes one optional key of a PATCH body. null reports isNull.
func field[T any](raw map[string]json.RawMessage, key string) (v T, present, isNull bool, err error) {
	b, ok := raw[key]
	if !ok {
		return v, false, false, nil
	}
	if string(b) == "null" {
		return v, true, true, nil
	}
	if e := json.Unmarshal(b, &v); e != nil {
		return v, true, false, httpx.Validation(key, "Wrong type.")
	}
	return v, true, false, nil
}

func (s *svc) patchMe(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	id := uid(r)
	raw := map[string]json.RawMessage{}
	if err := httpx.Decode(r, &raw); err != nil {
		return err
	}
	u, err := s.loadUser(ctx, s.app.DB, id)
	if err != nil {
		return err
	}
	lim := s.app.Cfg.Limits
	up := &update{}

	if v, ok, null, err := field[string](raw, "nickname"); err != nil {
		return err
	} else if ok {
		if null {
			return httpx.Validation("nickname", "Too short.")
		}
		nick, err := s.cleanNickname(v)
		if err != nil {
			return err
		}
		if nick != u.Nickname {
			if u.NicknameChangedAt != nil {
				if next := u.NicknameChangedAt.AddDate(0, 0, lim.NicknameChangeDays); next.After(s.app.Now()) {
					return httpx.LimitReached(fmt.Sprintf("You can change your nickname once every %d days.", lim.NicknameChangeDays), 1, next, false)
				}
			}
			up.set("nickname", nick)
			up.set("nickname_changed_at", s.app.Now())
		}
	}
	if v, ok, _, err := field[string](raw, "bio"); err != nil {
		return err
	} else if ok {
		bio := strings.TrimSpace(v)
		if err := core.CheckText(bio, core.TextRule{Field: "bio", Max: lim.BioMax}); err != nil {
			return err
		}
		up.set("bio", bio)
	}
	if v, ok, null, err := field[string](raw, "gender"); err != nil {
		return err
	} else if ok {
		if null || !slices.Contains(genders, v) {
			return httpx.Validation("gender", "Choose one of the options.")
		}
		up.set("gender", v)
	}
	if v, ok, null, err := field[string](raw, "state"); err != nil {
		return err
	} else if ok {
		if null || v == "" {
			up.set("state", nil)
		} else if !validState(v) {
			return httpx.Validation("state", "Unknown state.")
		} else {
			up.set("state", v)
		}
	}
	if v, ok, null, err := field[[]core.Lang](raw, "languages"); err != nil {
		return err
	} else if ok {
		if null {
			return httpx.Validation("languages", "Pick at least one language.")
		}
		if err := validateLanguages(v, lim.LanguagesMax); err != nil {
			return err
		}
		b, _ := json.Marshal(v)
		up.set("languages", b)
	}
	if v, ok, _, err := field[[]string](raw, "interests"); err != nil {
		return err
	} else if ok {
		list, err := s.cleanInterests(v)
		if err != nil {
			return err
		}
		up.set("interests", list)
	}
	if v, ok, _, err := field[[]string](raw, "wishlist"); err != nil {
		return err
	} else if ok {
		list := []string{}
		for _, g := range v {
			if !reGiftID.MatchString(g) {
				return httpx.Validation("wishlist", "Unknown gift.")
			}
			if !slices.Contains(list, g) {
				list = append(list, g)
			}
		}
		if len(list) > lim.WishlistMax {
			return httpx.Validation("wishlist", fmt.Sprintf("Pick up to %d gifts.", lim.WishlistMax))
		}
		up.set("wishlist", list)
	}
	if v, ok, null, err := field[avatarIn](raw, "avatar"); err != nil {
		return err
	} else if ok {
		if null {
			return httpx.Validation("avatar", "Choose a photo or an illustration.")
		}
		if err := s.applyAvatar(ctx, id, v, up); err != nil {
			return err
		}
	}
	// Avatar shape and profile colour are Plus benefits; anyone may clear them.
	plus := u.PlanTier == "plus"
	if v, ok, null, err := field[string](raw, "avatarShape"); err != nil {
		return err
	} else if ok {
		switch {
		case null:
			up.set("avatar_shape", nil)
		case !plus:
			return httpx.ErrPlusRequired
		case !slices.Contains(avatarShapes, v):
			return httpx.Validation("avatarShape", "Unknown shape.")
		default:
			up.set("avatar_shape", v)
		}
	}
	if v, ok, null, err := field[string](raw, "profileColor"); err != nil {
		return err
	} else if ok {
		switch {
		case null:
			up.set("profile_color", nil)
		case !plus:
			return httpx.ErrPlusRequired
		case !reColor.MatchString(v):
			return httpx.Validation("profileColor", "Use a colour like #AABBCC.")
		default:
			up.set("profile_color", strings.ToUpper(v))
		}
	}
	showGender, hasG, nullG, err := field[bool](raw, "showGender")
	if err != nil {
		return err
	}
	showState, hasS, nullS, err := field[bool](raw, "showState")
	if err != nil {
		return err
	}
	hasG, hasS = hasG && !nullG, hasS && !nullS

	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		if err := up.exec(ctx, tx, id); err != nil {
			return err
		}
		if !hasG && !hasS {
			return nil
		}
		// Visibility switches live in the privacy document (P7).
		if err := lockSettings(ctx, tx, id); err != nil {
			return err
		}
		priv, err := s.app.Privacy(ctx, tx, id)
		if err != nil {
			return err
		}
		if hasG {
			priv.ShowGender = showGender
		}
		if hasS {
			priv.ShowState = showState
		}
		return saveSettings(ctx, tx, id, "privacy", priv)
	})
	if err != nil {
		return err
	}
	return s.getMe(w, r)
}

func (s *svc) addPhoto(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		UploadID string `json:"uploadId"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	ctx := r.Context()
	id := uid(r)
	url, status, err := s.ownUpload(ctx, id, in.UploadID, "photo", "avatar")
	if err != nil {
		return err
	}
	limit := s.app.Cfg.Limits.PhotosMax
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		// The user row lock makes the count check safe against a double tap.
		var n, pos int
		if _, err := tx.Exec(ctx, `select 1 from users where id=$1 for update`, id); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `select count(*)::int, coalesce(max(position), 0)::int from photos where user_id=$1`, id).Scan(&n, &pos); err != nil {
			return err
		}
		if n >= limit {
			return httpx.ErrD(http.StatusTooManyRequests, "limit_reached", fmt.Sprintf("You can add up to %d photos.", limit), map[string]any{"limit": limit, "plusRemoves": false})
		}
		_, err := tx.Exec(ctx, `insert into photos(user_id, url, status, position) values($1,$2,$3,$4)`, id, url, status, pos+1)
		return err
	})
	if err != nil {
		return err
	}
	return s.getMe(w, r)
}

func (s *svc) deletePhoto(w http.ResponseWriter, r *http.Request) error {
	pid, err := core.PathID(r, "id")
	if err != nil {
		return err
	}
	tag, err := s.app.DB.Exec(r.Context(), `delete from photos where id=$1 and user_id=$2`, pid, uid(r))
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return httpx.ErrNotFound
	}
	return s.getMe(w, r)
}

func (s *svc) setAvailability(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Available *bool `json:"available"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if in.Available == nil {
		return httpx.Validation("available", "Say on or off.")
	}
	ctx := r.Context()
	id := uid(r)
	var expires *time.Time
	wasOn := false
	if *in.Available {
		// Someone who may not call cannot offer to talk.
		if err := s.app.Require(ctx, s.app.DB, id, "calls"); err != nil {
			return err
		}
		err := s.app.DB.QueryRow(ctx, `with old as (select coalesce(available_until > now(), false) as was from users where id=$1)
			update users set available_until = now() + make_interval(mins => $2), last_seen_at = now() where id=$1
			returning available_until, (select was from old)`, id, s.app.Cfg.Limits.AvailableIdleMin).Scan(&expires, &wasOn)
		if err != nil {
			return err
		}
	} else if _, err := s.app.DB.Exec(ctx, `update users set available_until = null where id=$1`, id); err != nil {
		return err
	}
	on := *in.Available
	if on != wasOn || !on {
		s.app.Go(func(ctx context.Context) { s.announceAvailability(ctx, id, on) })
	}
	return httpx.OK(w, map[string]any{"available": on, "expiresAt": expires})
}

// announceAvailability tells the people who faved this user that they are
// (no longer) available: a presence frame to open apps, and the "Faves
// available" push to the rest when the switch turns on.
func (s *svc) announceAvailability(ctx context.Context, id string, on bool) {
	a := s.app
	b, ok, err := a.Brief(ctx, a.DB, id)
	if err != nil || !ok {
		return
	}
	rows, err := a.DB.Query(ctx, `select f.user_id::text from faves f join users u on u.id = f.user_id
		where f.fave_id = $1 and u.status = 'active' and `+core.NotBlockedSQL("f.user_id", "$1")+` limit $2`, id, a.Cfg.Limits.FavesMax)
	if err != nil {
		return
	}
	fans, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return
	}
	a.Hub.SendMany(fans, "presence", map[string]any{"userId": id, "online": b.Online, "available": on, "inCall": b.InCall})
	if !on {
		return
	}
	for _, fan := range fans {
		a.PushIfAllowed(ctx, fan, "favesAvailable", "ShyPy", b.Nickname+" is available to talk.", map[string]string{"kind": "fave_available", "userId": id})
	}
}

// visitGap is the shortest time between two counted visits by the same person.
const visitGap = time.Hour

func (s *svc) getUser(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	me := uid(r)
	u, err := s.visibleUser(r)
	if err != nil {
		return err
	}
	p, err := s.profile(ctx, u, me)
	if err != nil {
		return err
	}
	if u.ID != me {
		if err := s.recordVisit(ctx, me, u.ID); err != nil {
			return err
		}
	}
	return httpx.OK(w, p)
}

// visibleUser loads the user in the {id} path value for the caller. It is a
// 404 when either has blocked the other, or the account is not an active,
// finished profile — the caller cannot tell these apart.
func (s *svc) visibleUser(r *http.Request) (*userRow, error) {
	ctx := r.Context()
	id, err := core.PathID(r, "id")
	if err != nil {
		return nil, err
	}
	u, err := s.loadUser(ctx, s.app.DB, id)
	if err != nil {
		return nil, err
	}
	if id == uid(r) {
		return u, nil
	}
	if u.Status != "active" || u.Step != "done" {
		return nil, httpx.ErrNotFound
	}
	blocked, err := s.app.Blocked(ctx, s.app.DB, uid(r), id)
	if err != nil {
		return nil, err
	}
	if blocked {
		return nil, httpx.ErrNotFound
	}
	return u, nil
}

// recordVisit notes that viewer opened target's profile, unless the viewer is
// a Plus member browsing privately (P2, P5).
func (s *svc) recordVisit(ctx context.Context, viewer, target string) error {
	a := s.app
	priv, err := a.Privacy(ctx, a.DB, viewer)
	if err != nil {
		return err
	}
	if priv.PrivateBrowsing {
		plus, err := a.IsPlus(ctx, a.DB, viewer)
		if err != nil {
			return err
		}
		if plus {
			return nil
		}
	}
	_, err = a.DB.Exec(ctx, `insert into visits(visitor_id, user_id) values($1,$2)
		on conflict (visitor_id, user_id) do update set
			count = visits.count + (case when visits.last_at < now() - make_interval(secs => $3) then 1 else 0 end),
			last_at = now()`, viewer, target, int(visitGap.Seconds()))
	if err != nil {
		return err
	}
	a.Go(func(ctx context.Context) { a.SendBadges(ctx, target) })
	return nil
}
