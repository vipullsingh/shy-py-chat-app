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
