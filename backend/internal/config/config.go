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

	Limits   Limits
	Promote  []PromoteOption
	Plus     []PlusPlan
	Coins    []CoinPack
	Features Features
}

// Limits are remote-config defaults (PRD: "every number in this document is a remote-config default").
type Limits struct {
	NicknameMin            int     `json:"nicknameMin"`
	NicknameMax            int     `json:"nicknameMax"`
	NicknameChangeDays     int     `json:"nicknameChangeDays"`
	BioMax                 int     `json:"bioMax"`
	PhotosMax              int     `json:"photosMax"`
	InterestsMin           int     `json:"interestsMin"`
	InterestsMax           int     `json:"interestsMax"`
	TopicMin               int     `json:"topicMin"`
	TopicMax               int     `json:"topicMax"`
	TopicTTLHours          int     `json:"topicTtlHours"`
	FreeTopicsPerDay       int     `json:"freeTopicsPerDay"`
	CommentMax             int     `json:"commentMax"`
	FeedPage               int     `json:"feedPage"`
	PromotedEvery          int     `json:"promotedEvery"`
	RequestTTLSec          int     `json:"requestTtlSec"`
	RequestNoteMax         int     `json:"requestNoteMax"`
	MaxWaitingRequests     int     `json:"maxWaitingRequests"`
	ReaskAfterSec          int     `json:"reaskAfterSec"`
	FreeRequestsPerDay     int     `json:"freeRequestsPerDay"`
	FreeCarouselCards      int     `json:"freeCarouselCards"`
	FreeCarouselRequests   int     `json:"freeCarouselRequests"`
	CarouselActiveSec      int     `json:"carouselActiveSec"`
	AvailableIdleMin       int     `json:"availableIdleMin"`
	SkipReturnHours        int     `json:"skipReturnHours"`
	ConnectTimeoutSec      int     `json:"connectTimeoutSec"`
	ReconnectSec           int     `json:"reconnectSec"`
	RateMinCallSec         int     `json:"rateMinCallSec"`
	RatingMinCount         int     `json:"ratingMinCount"`
	RatingWindow           int     `json:"ratingWindow"`
	VideoMinVoiceSec       int     `json:"videoMinVoiceSec"`
	CallHistoryMax         int     `json:"callHistoryMax"`
	FavesMax               int     `json:"favesMax"`
	VisitorsDays           int     `json:"visitorsDays"`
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
	// Requests per minute: for one signed-in user, and for one IP address on
	// routes that need no sign-in. Zero turns the limit off.
	RateUserPerMin   int `json:"rateUserPerMin"`
	RatePublicPerMin int `json:"ratePublicPerMin"`
}

type PromoteOption struct {
	Hours int `json:"hours"`
	Coins int `json:"coins"`
}
type PlusPlan struct {
	ProductID string `json:"productId"`
	Months    int    `json:"months"`
	INR       int    `json:"inr"`
}
type CoinPack struct {
	ProductID string `json:"productId"`
	Coins     int    `json:"coins"`
	INR       int    `json:"inr"`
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
		ConnectTimeoutSec: 15, ReconnectSec: 20, RateMinCallSec: 60, RatingMinCount: 5, RatingWindow: 100,
		VideoMinVoiceSec: 120, CallHistoryMax: 100, FavesMax: 500, VisitorsDays: 30,
		ClubNameMin: 3, ClubNameMax: 40, ClubDescMax: 300, ClubCustomRulesMax: 5, ClubAdminsMax: 10,
		ClubMembersMax: 5000, ClubMinAccountDays: 7, ClubMinRating: 4.0, FreeClubsLed: 1, PlusClubsLed: 5,
		ClubVoiceMaxSec: 120, RoomSpeakers: 10, RoomListeners: 200, RoomOrphanSec: 120,
		MessageMax: 2000, VoiceMessageMaxSec: 300, PinnedChatsMax: 5, FreeMessageRequestsDay: 5,
		MessageRequestTTLDays: 14, DeleteForAllSec: 3600, ActivityDays: 90,
		GiftNoteMax: 80, ConfirmSpendOver: 500, PlusMonthlyCoins: 100,
		AppealMax: 1000, AppealDecisionDays: 3, AccountDeleteDays: 14, ReauthMinutes: 10, ExportDays: 7, GrievanceDays: 7, CallReportDays: 30,
		OTPTTLSec: 600, OTPResendSec: 30, OTPMaxWrong: 5, OTPLockMin: 30, PushPerDay: 10,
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
		Promote:     []PromoteOption{{1, 50}, {3, 120}, {12, 300}},
		Plus: []PlusPlan{
			{"plus_1m", 1, 149}, {"plus_3m", 3, 349}, {"plus_12m", 12, 999},
		},
		Coins: []CoinPack{
			{"coins_100", 100, 89}, {"coins_300", 300, 229}, {"coins_1000", 1000, 649},
		},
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
