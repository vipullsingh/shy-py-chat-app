package account

import (
	"context"
	"slices"
	"time"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// The JSON shapes below match UserProfile and Me in docs/api.md.

type Photo struct {
	ID     string  `json:"id"`
	URL    string  `json:"url"`
	Status string  `json:"status"`
	Reason *string `json:"reason,omitempty"`
}

type TagCount struct {
	Tag   string `json:"tag"`
	Count int    `json:"count"`
}

type GiftCount struct {
	GiftID string `json:"giftId"`
	Count  int    `json:"count"`
}

type Relation struct {
	IsFave         bool    `json:"isFave"`
	FavedMe        bool    `json:"favedMe"`
	BlockedByMe    bool    `json:"blockedByMe"`
	CanTalk        bool    `json:"canTalk"`
	CanMessage     bool    `json:"canMessage"`
	ConversationID *string `json:"conversationId"`

	mine []string // the viewer's interests, for sharedInterests
}

type UserProfile struct {
	core.UserBrief
	Bio               string      `json:"bio"`
	Age               *int        `json:"age"`
	Gender            *string     `json:"gender"`
	Languages         []core.Lang `json:"languages"`
	Interests         []string    `json:"interests"`
	CallCount         *int        `json:"callCount"`
	RatingCount       int         `json:"ratingCount"`
	Photos            []Photo     `json:"photos"`
	Compliments       []TagCount  `json:"compliments"`
	Gifts             []GiftCount `json:"gifts"`
	SharedInterests   []string    `json:"sharedInterests"`
	SharedClubs       []ClubBrief `json:"sharedClubs"`
	Relation          Relation    `json:"relation"`
	AcceptingRequests bool        `json:"acceptingRequests"`
	PrivateProfile    bool        `json:"privateProfile"`
}

type Plan struct {
	Tier      string     `json:"tier"`
	RenewsAt  *time.Time `json:"renewsAt"`
	ProductID *string    `json:"productId"`
	Status    string     `json:"status"`
}

type ChecklistItem struct {
	Key  string `json:"key"`
	Done bool   `json:"done"`
}

type Me struct {
	UserProfile
	ShortID          string          `json:"shortId"`
	PhoneMasked      *string         `json:"phoneMasked"`
	EmailMasked      *string         `json:"emailMasked"`
	Coins            int             `json:"coins"`
	Plan             Plan            `json:"plan"`
	FavesCount       int             `json:"favesCount"`
	VisitorsCount    int             `json:"visitorsCount"`
	NewVisitors      bool            `json:"newVisitors"`
	GenderRaw        string          `json:"genderRaw"`
	StateRaw         *string         `json:"stateRaw"`
	BirthYear        int             `json:"birthYear"`
	NicknameChangeAt *time.Time      `json:"nicknameChangeAt"`
	AvailableToTalk  bool            `json:"availableToTalk"`
	Wishlist         []string        `json:"wishlist"`
	AvatarShape      *string         `json:"avatarShape"`
	ProfileColor     *string         `json:"profileColor"`
	ProfileChecklist []ChecklistItem `json:"profileChecklist"`
}

// userRow is the users row as this package reads it.
type userRow struct {
	ID, ShortID, Nickname, AvatarKind string
	AvatarKey, AvatarURL              *string
	AvatarStatus                      string
	BirthDate                         *time.Time
	Gender                            string
	State                             *string
	Bio                               string
	Languages                         []core.Lang
	Interests, Wishlist               []string
	AvatarShape, ProfileColor         *string
	RatingAvg                         *float64
	RatingCount, CallCount            int
	PlanTier                          string
	PlanProduct                       *string
	PlanRenewsAt                      *time.Time
	PlanStatus                        string
	Coins                             int
	Status, Step                      string
	Available, InCall                 bool
	NicknameChangedAt, DeleteAt       *time.Time
}

const userSQL = `select u.id, u.short_id, u.nickname, u.avatar_kind, u.avatar_key, u.avatar_url, u.avatar_status,
	u.birth_date, u.gender, u.state, u.bio, u.languages, u.interests, u.wishlist, u.avatar_shape, u.profile_color,
	u.rating_avg::float8, u.rating_count, u.call_count, u.plan_tier, u.plan_product, u.plan_renews_at, u.plan_status,
	u.coins, u.status, u.onboarding_step, coalesce(u.available_until > now(), false),
	exists(select 1 from calls c where c.status <> 'ended' and (c.user_a = u.id or c.user_b = u.id)),
	u.nickname_changed_at, u.delete_scheduled_for
	from users u where u.id = $1`

// loadUser reads one user; a missing row is a 404.
func (s *svc) loadUser(ctx context.Context, q core.Querier, id string) (*userRow, error) {
	var u userRow
	err := q.QueryRow(ctx, userSQL, id).Scan(&u.ID, &u.ShortID, &u.Nickname, &u.AvatarKind, &u.AvatarKey, &u.AvatarURL, &u.AvatarStatus,
		&u.BirthDate, &u.Gender, &u.State, &u.Bio, &u.Languages, &u.Interests, &u.Wishlist, &u.AvatarShape, &u.ProfileColor,
		&u.RatingAvg, &u.RatingCount, &u.CallCount, &u.PlanTier, &u.PlanProduct, &u.PlanRenewsAt, &u.PlanStatus,
		&u.Coins, &u.Status, &u.Step, &u.Available, &u.InCall, &u.NicknameChangedAt, &u.DeleteAt)
	if core.IsNoRows(err) {
		return nil, httpx.ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if u.Languages == nil {
		u.Languages = []core.Lang{}
	}
	if u.Interests == nil {
		u.Interests = []string{}
	}
	if u.Wishlist == nil {
		u.Wishlist = []string{}
	}
	return &u, nil
}

var india = time.FixedZone("IST", 5*3600+1800)

// ageOn returns full years between birth and now (dates compared in India).
func ageOn(birth, now time.Time) int {
	now = now.In(india)
	years := now.Year() - birth.Year()
	if now.Month() < birth.Month() || (now.Month() == birth.Month() && now.Day() < birth.Day()) {
		years--
	}
	return years
}

// profile builds the UserProfile of u as viewerID sees it. Owners see their
// own age, call count and photos in review; everyone else gets what the
// owner's privacy settings allow.
func (s *svc) profile(ctx context.Context, u *userRow, viewerID string) (UserProfile, error) {
	a := s.app
	owner := u.ID == viewerID
	priv, err := a.Privacy(ctx, a.DB, u.ID)
	if err != nil {
		return UserProfile{}, err
	}
	p := UserProfile{
		UserBrief: core.UserBrief{
			ID: u.ID, Nickname: u.Nickname,
			Avatar: core.Avatar{Kind: u.AvatarKind, URL: u.AvatarURL, Key: u.AvatarKey, Status: u.AvatarStatus},
			Plus:   u.PlanTier == "plus", Online: (owner || priv.ShowOnline) && a.Hub.Online(u.ID),
			Available: u.Available, InCall: u.InCall,
		},
		Bio: u.Bio, Languages: u.Languages, Interests: u.Interests, RatingCount: u.RatingCount,
		Photos: []Photo{}, Compliments: []TagCount{}, Gifts: []GiftCount{},
		SharedInterests: []string{}, SharedClubs: []ClubBrief{},
		AcceptingRequests: priv.WhoCanTalk != "none",
		PrivateProfile:    priv.WhoCanTalk == "none" && priv.WhoCanMessage == "none",
	}
	if !owner && u.AvatarKind == "photo" && u.AvatarStatus != "ok" {
		// A photo that is in review or rejected is shown to nobody but its owner.
		p.Avatar = core.Avatar{Kind: "illustration", Key: u.AvatarKey, Status: "ok"}
	}
	if u.RatingAvg != nil && u.RatingCount >= a.Cfg.Limits.RatingMinCount {
		p.Rating = u.RatingAvg
	}
	if priv.ShowState {
		p.State = u.State
	}
	if u.BirthDate != nil && (owner || priv.ShowAge) {
		age := ageOn(*u.BirthDate, a.Now())
		p.Age = &age
	}
	if priv.ShowGender && u.Gender != "na" {
		p.Gender = &u.Gender
	}
	if owner || priv.ShowCallCount {
		p.CallCount = &u.CallCount
	}
	if !owner && p.PrivateProfile {
		// A private profile (P2) shows its header and nothing else: the lock is
		// enforced here, not in the app.
		p.Bio, p.Languages, p.Interests = "", []core.Lang{}, []string{}
		p.Rating, p.RatingCount, p.CallCount = nil, 0, nil
		return p, s.relation(ctx, u, viewerID, priv, &p)
	}

	rows, err := a.DB.Query(ctx, `select id, url, status, reason from photos where user_id=$1 and ($2 or status='ok') order by position, created_at`, u.ID, owner)
	if err != nil {
		return p, err
	}
	for rows.Next() {
		var ph Photo
		if err := rows.Scan(&ph.ID, &ph.URL, &ph.Status, &ph.Reason); err != nil {
			rows.Close()
			return p, err
		}
		p.Photos = append(p.Photos, ph)
	}
	if rows.Close(); rows.Err() != nil {
		return p, rows.Err()
	}

	rows, err = a.DB.Query(ctx, `select tag, count(*)::int from ratings r, unnest(r.tags) tag where r.to_id=$1 group by tag order by 2 desc, 1 limit 5`, u.ID)
	if err != nil {
		return p, err
	}
	for rows.Next() {
		var t TagCount
		if err := rows.Scan(&t.Tag, &t.Count); err != nil {
			rows.Close()
			return p, err
		}
		p.Compliments = append(p.Compliments, t)
	}
	if rows.Close(); rows.Err() != nil {
		return p, rows.Err()
	}

	rows, err = a.DB.Query(ctx, `select gift_id, count(*)::int from user_gifts where to_id=$1 and not hidden group by gift_id order by 2 desc, 1`, u.ID)
	if err != nil {
		return p, err
	}
	for rows.Next() {
		var g GiftCount
		if err := rows.Scan(&g.GiftID, &g.Count); err != nil {
			rows.Close()
			return p, err
		}
		p.Gifts = append(p.Gifts, g)
	}
	if rows.Close(); rows.Err() != nil {
		return p, rows.Err()
	}
	if owner {
		return p, nil
	}
	if err := s.relation(ctx, u, viewerID, priv, &p); err != nil {
		return p, err
	}
	for _, i := range u.Interests {
		if slices.Contains(p.Relation.mine, i) {
			p.SharedInterests = append(p.SharedInterests, i)
		}
	}
	p.SharedClubs, err = s.clubs(ctx, viewerID, `c.status = 'active'
		and exists(select 1 from club_members x where x.club_id = c.id and x.user_id = $2 and x.status = 'member')
		and m.status = 'member' order by c.member_count desc, c.id limit $3 offset $4`, u.ID, 10, 0)
	return p, err
}

// privateTo reports whether u's profile is private for viewer: the owner has
// closed both talk requests and messages (P2 "private profile").
func (s *svc) privateTo(ctx context.Context, u *userRow, viewer string) (bool, error) {
	if u.ID == viewer {
		return false, nil
	}
	priv, err := s.app.Privacy(ctx, s.app.DB, u.ID)
	if err != nil {
		return false, err
	}
	return priv.WhoCanTalk == "none" && priv.WhoCanMessage == "none", nil
}

// relation fills in what the viewer and this person have to do with each other.
func (s *svc) relation(ctx context.Context, u *userRow, viewerID string, priv core.Privacy, p *UserProfile) error {
	a := s.app
	var convID, convStatus *string
	var called bool
	var mine []string
	err := a.DB.QueryRow(ctx, `select
		exists(select 1 from faves where user_id=$1 and fave_id=$2),
		exists(select 1 from faves where user_id=$2 and fave_id=$1),
		c.id, c.status,
		exists(select 1 from calls where connected_at is not null and ((user_a=$1 and user_b=$2) or (user_a=$2 and user_b=$1))),
		(select interests from users where id=$1)
		from (select 1) one left join conversations c
		  on ((c.user_a=$1 and c.user_b=$2) or (c.user_a=$2 and c.user_b=$1)) and c.status in ('request','active')`,
		viewerID, u.ID).Scan(&p.Relation.IsFave, &p.Relation.FavedMe, &convID, &convStatus, &called, &mine)
	if err != nil {
		return err
	}
	p.Relation.mine = mine
	p.Relation.ConversationID = convID
	reachable := u.Status == "active"
	p.Relation.CanTalk = reachable && (priv.WhoCanTalk == "everyone" || (priv.WhoCanTalk == "faves" && p.Relation.FavedMe))
	p.Relation.CanMessage = reachable && ((convStatus != nil && *convStatus == "active") ||
		priv.WhoCanMessage == "everyone" || (priv.WhoCanMessage == "called" && called))
	return nil
}

// me builds the Me object for the signed-in user.
func (s *svc) me(ctx context.Context, id string) (*Me, error) {
	a := s.app
	u, err := s.loadUser(ctx, a.DB, id)
	if err != nil {
		return nil, err
	}
	p, err := s.profile(ctx, u, id)
	if err != nil {
		return nil, err
	}
	m := &Me{UserProfile: p, ShortID: u.ShortID, Coins: u.Coins,
		Plan:      Plan{Tier: u.PlanTier, RenewsAt: u.PlanRenewsAt, ProductID: u.PlanProduct, Status: u.PlanStatus},
		GenderRaw: u.Gender, StateRaw: u.State, AvailableToTalk: u.Available,
		Wishlist: u.Wishlist, AvatarShape: u.AvatarShape, ProfileColor: u.ProfileColor}
	if u.BirthDate != nil {
		m.BirthYear = u.BirthDate.Year()
	}
	if u.NicknameChangedAt != nil {
		if next := u.NicknameChangedAt.AddDate(0, 0, a.Cfg.Limits.NicknameChangeDays); next.After(a.Now()) {
			next = next.UTC()
			m.NicknameChangeAt = &next
		}
	}
	rows, err := a.DB.Query(ctx, `select kind, value from identities where user_id=$1 and kind in ('phone','email') order by created_at`, id)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var kind, value string
		if err := rows.Scan(&kind, &value); err != nil {
			rows.Close()
			return nil, err
		}
		if masked := maskTarget(kind, value); kind == "phone" && m.PhoneMasked == nil {
			m.PhoneMasked = &masked
		} else if kind == "email" && m.EmailMasked == nil {
			m.EmailMasked = &masked
		}
	}
	if rows.Close(); rows.Err() != nil {
		return nil, rows.Err()
	}
	err = a.DB.QueryRow(ctx, `select (select count(*) from faves f join users x on x.id = f.fave_id where f.user_id=$1 and x.status='active')::int,
		count(*)::int, coalesce(bool_or(v.last_at > now() - interval '1 day'), false)
		from visits v join users u on u.id = v.visitor_id where `+visibleVisitSQL, id, a.Cfg.Limits.VisitorsDays).
		Scan(&m.FavesCount, &m.VisitorsCount, &m.NewVisitors)
	if err != nil {
		return nil, err
	}
	m.ProfileChecklist = []ChecklistItem{
		{"avatar", u.AvatarKey != nil || u.AvatarURL != nil},
		{"bio", u.Bio != ""},
		{"interests", len(u.Interests) >= a.Cfg.Limits.InterestsMin},
		{"state", u.State != nil},
		{"photos", len(p.Photos) > 0},
	}
	return m, nil
}

// visibleVisitSQL selects the visits to user $1 in the last $2 days that may
// be shown or counted: never blocked people or restricted accounts (P5).
// Private-browsing visits are never recorded in the first place.
var visibleVisitSQL = `v.user_id = $1 and v.last_at > now() - make_interval(days => $2) and u.status = 'active'
	and ` + core.NotBlockedSQL("v.visitor_id", "$1") + `
	and not exists(select 1 from restrictions r where r.user_id = v.visitor_id and r.active
		and r.level in ('limit','suspension','ban') and (r.ends_at is null or r.ends_at > now()))`
