// Package config holds process configuration (from the environment) and the
// remote-config defaults for every limit and price in the PRD.
package config

import (
	"errors"
	"fmt"
	"os"
	"strconv"
	"strings"
)

type Config struct {
	Env         string // dev | prod
	Port        string
	DatabaseURL string // empty → embedded PostgreSQL under DataDir (dev only)
	DataDir     string
	PublicURL   string
	JWTSecret   string
	DevOTPCode  string // when set (dev), every OTP equals this code and is returned as devCode
	LiveKitURL  string
	LiveKitKey  string
	LiveKitSec  string
	CORSOrigins []string
	// TrustProxy: the API sits behind a load balancer, so the client address is
	// taken from X-Forwarded-For. Leave off when clients connect directly.
	TrustProxy bool

	// Limits and Prices are what the process starts with (compiled defaults, then
	// LIMITS_JSON). Handlers never read them: they call core.App.Limits and
	// core.App.Prices, which also hold what an admin stored and change without a restart.
	Limits   Limits
	Prices   Prices
	Features Features
	Storage  Storage
	Push     Push
	Mail     Mail
	Links    Links

	// limitsErr is why LIMITS_JSON was refused; Validate reports it in every environment.
	limitsErr error
}

// Storage is where uploads go. Kind "" keeps them on local disk (dev, single
// node); "s3" sends them to an S3-compatible bucket whose files are public
// through BaseURL (a CDN in front of the bucket).
type Storage struct {
	Kind     string // "" | "s3"
	Endpoint string // e.g. https://s3.ap-south-1.amazonaws.com
	Region   string
	Bucket   string
	// PrivateBucket holds "download my data" archives. It must not be public or
	// behind the CDN: the API reads it and serves each archive itself, so a
	// link stops working the moment the archive expires.
	PrivateBucket string
	AccessKey     string
	SecretKey     string
	BaseURL       string // public URL prefix of the files, without a trailing slash
}

// Push is how notifications reach phones. Each provider is on when its key
// file is set; with neither, pushes are only logged (dev).
type Push struct {
	FCMCredentialsFile string // Android: the Firebase service-account JSON file
	APNsKeyFile        string // iOS: the .p8 auth key
	APNsKeyID          string
	APNsTeamID         string
	APNsTopic          string // the app's bundle id
	APNsSandbox        bool   // development builds use Apple's sandbox server
}

// Mail is the SMTP server that sends sign-in codes by email. Host "" = no sender.
type Mail struct {
	Host string
	Port string
	User string
	Pass string
	From string // e.g. ShyPy <no-reply@shypy.in>
}

// Links is what lets a shared https://shypy.in link open the app (universal
// links on iOS, app links on Android). Empty values leave the well-known files
// without an app, so links open the web page instead.
type Links struct {
	BaseURL           string   // where shared links point, e.g. https://shypy.in (no trailing slash)
	AppleAppID        string   // <TeamID>.<bundle id>
	AndroidPackage    string   // in.shypy.app
	AndroidCertSHA256 []string // SHA-256 fingerprints of the signing certificates
	IOSStoreURL       string
	AndroidStoreURL   string
}

// Limits are remote-config defaults (PRD: "every number in this document is a remote-config default").
type Limits struct {
	NicknameMin          int `json:"nicknameMin"`
	NicknameMax          int `json:"nicknameMax"`
	NicknameChangeDays   int `json:"nicknameChangeDays"`
	BioMax               int `json:"bioMax"`
	PhotosMax            int `json:"photosMax"`
	InterestsMin         int `json:"interestsMin"`
	InterestsMax         int `json:"interestsMax"`
	TopicMin             int `json:"topicMin"`
	TopicMax             int `json:"topicMax"`
	TopicTTLHours        int `json:"topicTtlHours"`
	FreeTopicsPerDay     int `json:"freeTopicsPerDay"`
	CommentMax           int `json:"commentMax"`
	FeedPage             int `json:"feedPage"`
	PromotedEvery        int `json:"promotedEvery"`
	RequestTTLSec        int `json:"requestTtlSec"`
	RequestNoteMax       int `json:"requestNoteMax"`
	MaxWaitingRequests   int `json:"maxWaitingRequests"`
	ReaskAfterSec        int `json:"reaskAfterSec"`
	FreeRequestsPerDay   int `json:"freeRequestsPerDay"`
	FreeCarouselCards    int `json:"freeCarouselCards"`
	FreeCarouselRequests int `json:"freeCarouselRequests"`
	CarouselActiveSec    int `json:"carouselActiveSec"`
	AvailableIdleMin     int `json:"availableIdleMin"`
	SkipReturnHours      int `json:"skipReturnHours"`
	ConnectTimeoutSec    int `json:"connectTimeoutSec"`
	ReconnectSec         int `json:"reconnectSec"`
	MediaHoldSec         int `json:"mediaHoldSec"` // how long a call survives a dropped app connection while LiveKit still has the person
	RateMinCallSec       int `json:"rateMinCallSec"`
	RatingMinCount       int `json:"ratingMinCount"`
	RatingWindow         int `json:"ratingWindow"`
	VideoMinVoiceSec     int `json:"videoMinVoiceSec"`
	CallHistoryMax       int `json:"callHistoryMax"`
	FavesMax             int `json:"favesMax"`
	VisitorsDays         int `json:"visitorsDays"`
	// Behaviour signals: what puts a person in the moderators' queue for a look.
	// Not sent to the app, so the thresholds cannot be read and stepped around.
	// Not sent to the app, so the thresholds cannot be read and stepped around.
	SignalDays             int     `json:"-"`             // window looked at
	SignalShortCallSec     int     `json:"-"`             // a call shorter than this is "very short"
	SignalCallsMin         int     `json:"-"`             // calls needed before the share counts
	SignalShortPct         int     `json:"-"`             // share of very short calls
	SignalRequestsMin      int     `json:"-"`             // answered talk requests needed before the share counts
	SignalDeclinedPct      int     `json:"-"`             // share of their requests that were declined
	SignalPastedChats      int     `json:"-"`             // chats one identical message was sent to
	SignalPasteMinChars    int     `json:"-"`             // shorter messages ("hi") are ignored
	RetentionDays          int     `json:"retentionDays"` // how long registration details outlive an erased account
	ClubNameMin            int     `json:"clubNameMin"`
	ClubNameMax            int     `json:"clubNameMax"`
	ClubDescMax            int     `json:"clubDescMax"`
	ClubCustomRulesMax     int     `json:"clubCustomRulesMax"`
	ClubAdminsMax          int     `json:"clubAdminsMax"`
	ClubMembersMax         int     `json:"clubMembersMax"`
	ClubMinAccountDays     int     `json:"clubMinAccountDays"`
	ClubMinRating          float64 `json:"clubMinRating"`
	FreeClubsLed           int     `json:"freeClubsLed"`
	PlusClubsLed           int     `json:"plusClubsLed"`
	ClubVoiceMaxSec        int     `json:"clubVoiceMaxSec"`
	RoomSpeakers           int     `json:"roomSpeakers"`
	RoomListeners          int     `json:"roomListeners"`
	RoomOrphanSec          int     `json:"roomOrphanSec"`
	RoomIdleSec            int     `json:"roomIdleSec"`      // no open microphone for this long ends the room (K4); zero turns each of these four off
	RoomMaxSec             int     `json:"roomMaxSec"`       // a room ends this long after it started, active or not
	RoomCloseWarnSec       int     `json:"roomCloseWarnSec"` // the app shows its countdown this long before a close
	RoomGhostSec           int     `json:"roomGhostSec"`     // a person with no audio connection for this long is taken out
	MessageMax             int     `json:"messageMax"`
	VoiceMessageMaxSec     int     `json:"voiceMessageMaxSec"`
	PinnedChatsMax         int     `json:"pinnedChatsMax"`
	FreeMessageRequestsDay int     `json:"freeMessageRequestsPerDay"`
	MessageRequestTTLDays  int     `json:"messageRequestTtlDays"`
	DeleteForAllSec        int     `json:"deleteForAllSec"`
	ActivityDays           int     `json:"activityDays"`
	GiftNoteMax            int     `json:"giftNoteMax"`
	ConfirmSpendOver       int     `json:"confirmSpendOver"`
	PlusMonthlyCoins       int     `json:"plusMonthlyCoins"`
	AppealMax              int     `json:"appealMax"`
	AppealDecisionDays     int     `json:"appealDecisionDays"`
	AccountDeleteDays      int     `json:"accountDeleteDays"`
	ReauthMinutes          int     `json:"reauthMinutes"`
	ExportDays             int     `json:"exportDays"`
	GrievanceDays          int     `json:"grievanceDays"`
	CallReportDays         int     `json:"callReportDays"` // a call can be reported for this long after it (C8)
	OTPTTLSec              int     `json:"otpTtlSec"`
	OTPResendSec           int     `json:"otpResendSec"`
	OTPMaxWrong            int     `json:"otpMaxWrong"`
	OTPLockMin             int     `json:"otpLockMin"`
	PushPerDay             int     `json:"pushPerDay"`
	SearchMinChars         int     `json:"searchMinChars"`
	SearchMaxChars         int     `json:"searchMaxChars"`
	SearchDelayMs          int     `json:"searchDelayMs"` // pause after the last key before the app searches
	RecentSearches         int     `json:"recentSearches"`
	TrendingCount          int     `json:"trendingCount"`
	FirstMessageMax        int     `json:"firstMessageMax"` // a message request to someone you have not called
	LanguagesMax           int     `json:"languagesMax"`
	WishlistMax            int     `json:"wishlistMax"`
	SlowModeMinSec         int     `json:"slowModeMinSec"` // K2: slow mode is off, or one message per this many seconds…
	SlowModeMaxSec         int     `json:"slowModeMaxSec"` // …up to this many
	ClubDeleteDays         int     `json:"clubDeleteDays"` // K6: content goes this long after the leader deletes the club
	LeaderInactiveDays     int     `json:"leaderInactiveDays"`
	LeaderOfferDays        int     `json:"leaderOfferDays"` // K5: an unanswered leadership offer passes to the next admin after this long
	ClubRuleMax            int     `json:"clubRuleMax"`     // one custom club rule
	RoomTitleMax           int     `json:"roomTitleMax"`
	ClubBanReasonMax       int     `json:"clubBanReasonMax"`
	ClubInviteMax          int     `json:"clubInviteMax"`       // people invited in one request
	ClubVisitorMessages    int     `json:"clubVisitorMessages"` // K2: what a visitor of a public club can read
	ClubRecordDays         int     `json:"clubRecordDays"`      // K1: how far back upheld reports lower a club's ranking
	LegalNoticeHours       int     `json:"legalNoticeHours"`    // deadline for a court or government order, from when it was received
	PlanGraceDays          int     `json:"planGraceDays"`       // a lapsed Plus plan stays usable this long (S1)
	ScamCoinsPerDay        int     `json:"scamCoinsPerDay"`     // gifts from one person to another pause above this in 24 hours (S3)
	SpendLimitMax          int     `json:"spendLimitMax"`       // the highest monthly spending limit a person can set (S2)
	// Requests per minute: for one signed-in user, and for one IP address on
	// routes that need no sign-in. Zero turns the limit off.
	RateUserPerMin   int `json:"rateUserPerMin"`
	RatePublicPerMin int `json:"ratePublicPerMin"`
}

// Features lets later releases stay hidden (PRD section 12). Everything is on by default.
type Features struct {
	Clubs  bool `json:"clubs"`
	Money  bool `json:"money"`
	Video  bool `json:"video"`
	Games  bool `json:"games"`
	Limits bool `json:"limits"` // free daily limits (start with release 3)
}

func DefaultLimits() Limits {
	return Limits{
		NicknameMin: 2, NicknameMax: 20, NicknameChangeDays: 14, BioMax: 300, PhotosMax: 5,
		InterestsMin: 3, InterestsMax: 15,
		TopicMin: 5, TopicMax: 280, TopicTTLHours: 24, FreeTopicsPerDay: 5, CommentMax: 500,
		FeedPage: 20, PromotedEvery: 8,
		RequestTTLSec: 120, RequestNoteMax: 100, MaxWaitingRequests: 3, ReaskAfterSec: 3600,
		FreeRequestsPerDay: 20, FreeCarouselCards: 50, FreeCarouselRequests: 10,
		CarouselActiveSec: 300, AvailableIdleMin: 30, SkipReturnHours: 24,
		ConnectTimeoutSec: 15, ReconnectSec: 20, MediaHoldSec: 300, RateMinCallSec: 60, RatingMinCount: 5, RatingWindow: 100,
		VideoMinVoiceSec: 120, CallHistoryMax: 100, FavesMax: 500, VisitorsDays: 30, RetentionDays: 365,
		SignalDays: 7, SignalShortCallSec: 20, SignalCallsMin: 15, SignalShortPct: 80, SignalRequestsMin: 20, SignalDeclinedPct: 85,
		SignalPastedChats: 8, SignalPasteMinChars: 12,
		ClubNameMin: 3, ClubNameMax: 40, ClubDescMax: 300, ClubCustomRulesMax: 5, ClubAdminsMax: 10,
		ClubMembersMax: 5000, ClubMinAccountDays: 0, ClubMinRating: 4.0, FreeClubsLed: 1, PlusClubsLed: 5,
		ClubVoiceMaxSec: 120, RoomSpeakers: 10, RoomListeners: 200, RoomOrphanSec: 120,
		RoomIdleSec: 3600, RoomMaxSec: 43200, RoomCloseWarnSec: 300, RoomGhostSec: 120,
		MessageMax: 2000, VoiceMessageMaxSec: 300, PinnedChatsMax: 5, FreeMessageRequestsDay: 5,
		MessageRequestTTLDays: 14, DeleteForAllSec: 3600, ActivityDays: 90,
		GiftNoteMax: 80, ConfirmSpendOver: 500, PlusMonthlyCoins: 100,
		AppealMax: 1000, AppealDecisionDays: 3, AccountDeleteDays: 14, ReauthMinutes: 10, ExportDays: 7, GrievanceDays: 7, CallReportDays: 30,
		OTPTTLSec: 600, OTPResendSec: 30, OTPMaxWrong: 5, OTPLockMin: 30, PushPerDay: 10,
		SearchMinChars: 2, SearchMaxChars: 60, SearchDelayMs: 300, RecentSearches: 10, TrendingCount: 8,
		FirstMessageMax: 500, LanguagesMax: 5, WishlistMax: 20,
		SlowModeMinSec: 5, SlowModeMaxSec: 60, ClubDeleteDays: 7, LeaderInactiveDays: 60, LeaderOfferDays: 7, ClubRuleMax: 140,
		RoomTitleMax: 60, ClubBanReasonMax: 140, ClubInviteMax: 50, ClubVisitorMessages: 20, ClubRecordDays: 30, LegalNoticeHours: 3,
		PlanGraceDays: 3, ScamCoinsPerDay: 2000, SpendLimitMax: 1_000_000,
		RateUserPerMin: 600, RatePublicPerMin: 600,
	}
}

func env(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}

func envBool(key string, def bool) bool {
	if v := os.Getenv(key); v != "" {
		b, err := strconv.ParseBool(v)
		if err == nil {
			return b
		}
	}
	return def
}

// appID is the bundle id on iOS and the package name on Android.
const appID = "in.shypy.app"

// Development defaults. Validate refuses every one of them outside dev.
const (
	devJWTSecret  = "dev-secret-change-me"
	devLiveKitURL = "ws://localhost:7880"
	devLiveKitKey = "devkey"
	devLiveKitSec = "secret-secret-secret-secret-secret"
	minSecretLen  = 32
)

func Load() Config {
	c := Config{
		Env:         env("ENV", "dev"),
		Port:        env("PORT", "8080"),
		DatabaseURL: os.Getenv("DATABASE_URL"),
		DataDir:     env("DATA_DIR", ".data"),
		JWTSecret:   env("JWT_SECRET", devJWTSecret),
		LiveKitURL:  env("LIVEKIT_URL", devLiveKitURL),
		LiveKitKey:  env("LIVEKIT_API_KEY", devLiveKitKey),
		LiveKitSec:  env("LIVEKIT_API_SECRET", devLiveKitSec),
		CORSOrigins: strings.Split(env("CORS_ORIGINS", "*"), ","),
		TrustProxy:  envBool("TRUST_PROXY", false),
		Limits:      DefaultLimits(),
		Prices:      DefaultPrices(),
	}
	// Later releases (PRD §12) are built but stay hidden until they ship: outside
	// dev each one is off unless its flag is set. Dev shows everything.
	later := c.Env == "dev"
	c.Features = Features{
		Clubs:  envBool("FEATURE_CLUBS", later),
		Money:  envBool("FEATURE_MONEY", later),
		Video:  envBool("FEATURE_VIDEO", later),
		Games:  envBool("FEATURE_GAMES", later),
		Limits: envBool("FEATURE_LIMITS", true),
	}
	c.PublicURL = env("PUBLIC_URL", "http://localhost:"+c.Port)
	c.Storage = Storage{
		Kind: os.Getenv("STORAGE"), Endpoint: os.Getenv("S3_ENDPOINT"), Region: os.Getenv("S3_REGION"), Bucket: os.Getenv("S3_BUCKET"), PrivateBucket: os.Getenv("S3_PRIVATE_BUCKET"),
		AccessKey: os.Getenv("S3_ACCESS_KEY"), SecretKey: os.Getenv("S3_SECRET_KEY"), BaseURL: os.Getenv("MEDIA_BASE_URL"),
	}
	c.Push = Push{
		FCMCredentialsFile: os.Getenv("FCM_CREDENTIALS_FILE"),
		APNsKeyFile:        os.Getenv("APNS_KEY_FILE"), APNsKeyID: os.Getenv("APNS_KEY_ID"), APNsTeamID: os.Getenv("APNS_TEAM_ID"),
		APNsTopic: env("APNS_TOPIC", appID), APNsSandbox: envBool("APNS_SANDBOX", false),
	}
	c.Mail = Mail{Host: os.Getenv("SMTP_HOST"), Port: env("SMTP_PORT", "587"), User: os.Getenv("SMTP_USER"), Pass: os.Getenv("SMTP_PASS"), From: os.Getenv("EMAIL_FROM")}
	c.Links = Links{
		BaseURL:    strings.TrimRight(env("SHARE_BASE_URL", "https://shypy.in"), "/"),
		AppleAppID: os.Getenv("APPLE_APP_ID"), AndroidPackage: env("ANDROID_PACKAGE", appID),
		IOSStoreURL:     env("IOS_STORE_URL", "https://apps.apple.com/app/shypy"),
		AndroidStoreURL: env("ANDROID_STORE_URL", "https://play.google.com/store/apps/details?id="+appID),
	}
	for _, f := range strings.Split(os.Getenv("ANDROID_CERT_SHA256"), ",") {
		if f = strings.TrimSpace(f); f != "" {
			c.Links.AndroidCertSHA256 = append(c.Links.AndroidCertSHA256, f)
		}
	}
	c.limitsErr = c.Limits.applyLimitsJSON(os.Getenv("LIMITS_JSON"))
	if c.Env == "dev" {
		c.DevOTPCode = env("DEV_OTP_CODE", "123456")
	}
	return c
}

func (c Config) Dev() bool { return c.Env == "dev" }

// Validate reports every setting that is unsafe outside dev, so a deployment
// with a forgotten variable refuses to start instead of running on a default
// that anyone can read in this repository.
func (c Config) Validate() error {
	if c.limitsErr != nil {
		return c.limitsErr
	}
	switch st := c.Storage; st.Kind {
	case "":
	case "s3":
		if st.Endpoint == "" || st.Region == "" || st.Bucket == "" || st.AccessKey == "" || st.SecretKey == "" || st.BaseURL == "" {
			return errors.New("STORAGE=s3 needs S3_ENDPOINT, S3_REGION, S3_BUCKET, S3_ACCESS_KEY, S3_SECRET_KEY and MEDIA_BASE_URL")
		}
		if st.PrivateBucket == "" || st.PrivateBucket == st.Bucket {
			return errors.New("STORAGE=s3 needs S3_PRIVATE_BUCKET, a second bucket that is not public, for data-export archives")
		}
	default:
		return fmt.Errorf("STORAGE must be empty (local disk) or s3, not %q", st.Kind)
	}
	if p := c.Push; p.APNsKeyFile != "" && (p.APNsKeyID == "" || p.APNsTeamID == "") {
		return errors.New("APNS_KEY_FILE needs APNS_KEY_ID and APNS_TEAM_ID")
	}
	if m := c.Mail; m.Host != "" && m.From == "" {
		return errors.New("SMTP_HOST needs EMAIL_FROM")
	}
	if c.Dev() {
		return nil
	}
	var bad []string
	if c.DatabaseURL == "" {
		bad = append(bad, "DATABASE_URL is required")
	}
	if c.JWTSecret == devJWTSecret || len(c.JWTSecret) < minSecretLen {
		bad = append(bad, fmt.Sprintf("JWT_SECRET must be set to a secret of at least %d characters", minSecretLen))
	}
	if c.LiveKitURL == devLiveKitURL {
		bad = append(bad, "LIVEKIT_URL must be set")
	}
	if c.LiveKitKey == devLiveKitKey {
		bad = append(bad, "LIVEKIT_API_KEY must be set")
	}
	if c.LiveKitSec == devLiveKitSec || len(c.LiveKitSec) < minSecretLen {
		bad = append(bad, fmt.Sprintf("LIVEKIT_API_SECRET must be set to a secret of at least %d characters", minSecretLen))
	}
	for _, o := range c.CORSOrigins {
		if o = strings.TrimSpace(o); o == "" || o == "*" {
			bad = append(bad, "CORS_ORIGINS must list the allowed origins, not *")
			break
		}
	}
	if len(bad) > 0 {
		return errors.New("unsafe configuration outside dev: " + strings.Join(bad, "; "))
	}
	return nil
}
