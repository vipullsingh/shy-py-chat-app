package config

import (
	"strings"
	"testing"
)

// Outside dev the server must not start on a development default.
func TestValidateRefusesDevDefaultsOutsideDev(t *testing.T) {
	good := Load()
	good.Env = "prod"
	good.DatabaseURL = "postgres://db/shypy"
	good.JWTSecret = strings.Repeat("j", minSecretLen)
	good.LiveKitURL = "wss://media.example.in"
	good.LiveKitKey = "APIkey"
	good.LiveKitSec = strings.Repeat("s", minSecretLen)
	good.CORSOrigins = []string{"https://admin.example.in"}
	if err := good.Validate(); err != nil {
		t.Fatalf("a complete production config was refused: %v", err)
	}

	dev := Load()
	dev.Env = "dev"
	if err := dev.Validate(); err != nil {
		t.Fatalf("dev defaults were refused in dev: %v", err)
	}

	cases := map[string]struct {
		change func(*Config)
		want   string
	}{
		"no database":       {func(c *Config) { c.DatabaseURL = "" }, "DATABASE_URL"},
		"default jwt":       {func(c *Config) { c.JWTSecret = devJWTSecret }, "JWT_SECRET"},
		"short jwt":         {func(c *Config) { c.JWTSecret = "short" }, "JWT_SECRET"},
		"default media url": {func(c *Config) { c.LiveKitURL = devLiveKitURL }, "LIVEKIT_URL"},
		"default media key": {func(c *Config) { c.LiveKitKey = devLiveKitKey }, "LIVEKIT_API_KEY"},
		"default media sec": {func(c *Config) { c.LiveKitSec = devLiveKitSec }, "LIVEKIT_API_SECRET"},
		"any origin":        {func(c *Config) { c.CORSOrigins = []string{"*"} }, "CORS_ORIGINS"},
		"any origin mixed":  {func(c *Config) { c.CORSOrigins = []string{"https://a.example.in", " * "} }, "CORS_ORIGINS"},
	}
	for name, tc := range cases {
		c := good
		tc.change(&c)
		err := c.Validate()
		if err == nil || !strings.Contains(err.Error(), tc.want) {
			t.Errorf("%s: got %v, want an error naming %s", name, err, tc.want)
		}
	}
}

// PRD §12: later releases are built but hidden until they ship. Outside dev
// each is off unless its flag is set; dev shows everything.
func TestLaterReleasesAreOffOutsideDev(t *testing.T) {
	for _, k := range []string{"FEATURE_CLUBS", "FEATURE_MONEY", "FEATURE_VIDEO", "FEATURE_GAMES", "FEATURE_LIMITS"} {
		t.Setenv(k, "")
	}
	t.Setenv("ENV", "dev")
	if f := Load().Features; !f.Clubs || !f.Money || !f.Video || !f.Games || !f.Limits {
		t.Fatalf("dev features = %+v, want everything on", f)
	}
	t.Setenv("ENV", "prod")
	if f := Load().Features; f.Clubs || f.Money || f.Video || f.Games || !f.Limits {
		t.Fatalf("prod features = %+v, want only limits on", f)
	}
	t.Setenv("FEATURE_CLUBS", "true")
	if f := Load().Features; !f.Clubs || f.Money {
		t.Fatalf("prod features with clubs released = %+v", f)
	}
}

func TestLimitOverrides(t *testing.T) {
	l := DefaultLimits()
	if err := l.Apply(map[string]float64{"clubMinAccountDays": 0, "clubMinRating": 3.5, "signalDays": 14}); err != nil {
		t.Fatal(err)
	}
	if l.ClubMinAccountDays != 0 || l.ClubMinRating != 3.5 || l.SignalDays != 14 {
		t.Fatalf("applied = %d %v %d", l.ClubMinAccountDays, l.ClubMinRating, l.SignalDays)
	}
	// One bad entry changes nothing.
	before := l
	for _, bad := range []map[string]float64{{"favesMax": 9, "nope": 1}, {"favesMax": -1}, {"favesMax": 1.5}} {
		if err := l.Apply(bad); err == nil || l != before {
			t.Fatalf("bad override %v was applied (err %v)", bad, err)
		}
	}
	if err := l.applyLimitsJSON(`{"favesMax": 7}`); err != nil || l.FavesMax != 7 {
		t.Fatalf("LIMITS_JSON: %v, favesMax %d", err, l.FavesMax)
	}
	if err := l.applyLimitsJSON(`not json`); err == nil {
		t.Fatal("bad LIMITS_JSON accepted")
	}
	if len(LimitKeys()) != len(l.Values()) {
		t.Fatalf("keys %d, values %d: a limit has a type Values does not handle", len(LimitKeys()), len(l.Values()))
	}
}

// Object storage needs a second, private bucket for data-export archives (issue 031).
func TestS3NeedsAPrivateBucket(t *testing.T) {
	st := Storage{Kind: "s3", Endpoint: "https://s3.example.com", Region: "ap-south-1", Bucket: "media", AccessKey: "k", SecretKey: "s", BaseURL: "https://cdn.example.com"}
	c := Config{Env: "dev", Storage: st}
	if c.Validate() == nil {
		t.Fatal("s3 without S3_PRIVATE_BUCKET was accepted")
	}
	c.Storage.PrivateBucket = "media"
	if c.Validate() == nil {
		t.Fatal("the private bucket must not be the public one")
	}
	c.Storage.PrivateBucket = "private"
	if err := c.Validate(); err != nil {
		t.Fatal(err)
	}
}
