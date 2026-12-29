// Package account owns identity and the user's own data: sign-in (OTP, OAuth,
// sessions), onboarding, uploads, profiles, Faves, visitors, settings, the
// account screen (devices, export, break, deletion), consents and tickets.
// See docs/api.md sections "Meta and auth", "Onboarding", "Uploads" and
// "Me, profiles, faves, visitors, settings".
package account

import (
	"context"
	"log/slog"
	"net/http"
	"path/filepath"
	"time"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// RulesVersion is the current version of the community rules and privacy
// notice. Changing it sends every user back through O5 on their next launch.
const RulesVersion = "2026-12"

// Deliver sends sign-in codes. The default only logs that a code was issued;
// wire an SMS (DLT-registered) and email provider here before release.
var Deliver Sender = logSender{}

// Tokens verifies Google/Apple ID tokens. The default verifies real tokens
// against the providers' published keys when GOOGLE_CLIENT_IDS / APPLE_CLIENT_IDS
// are set, and accepts "dev:<subject>" in dev.
var Tokens TokenVerifier = newDefaultVerifier()

// Export is called when a user asks for a copy of their data (P9). Register
// sets the default, which builds the archive on this server (export.go).
var Export Exporter

type svc struct {
	app       *core.App
	mediaDir  string
	store     Storage // nil = local disk under mediaDir
	exportDir string
	// archives is where data exports are kept when STORAGE=s3: a private
	// bucket. nil = local disk under exportDir.
	archives *s3Storage
}

// Register adds this package's HTTP routes and background jobs.
// ctx is cancelled on shutdown.
func Register(ctx context.Context, a *core.App) {
	s := &svc{app: a, mediaDir: filepath.Join(a.Cfg.DataDir, "media"), exportDir: filepath.Join(a.Cfg.DataDir, "exports")}
	if a.Cfg.Storage.Kind == "s3" {
		s.store = newS3Storage(a.Cfg.Storage)
		s.archives = newPrivateS3(a.Cfg.Storage)
	}
	// Email codes go through SMTP when it is configured, unless a test or
	// another wiring already replaced the default.
	if _, unset := Deliver.(logSender); unset && a.Cfg.Mail.Host != "" {
		sender, err := newSMTPSender(a.Cfg.Mail, func() int { return a.Limits().OTPTTLSec / 60 })
		if err != nil {
			slog.Error("email sender not started", "err", err)
		} else {
			Deliver = sender
		}
	}
	if Export == nil {
		Export = archiveExporter{s}
	}
	// On the mux directly, like media: the link is opened by a browser, with no sign-in.
	a.Mux.Handle("GET /v1/exports/{key}", httpx.H(s.exportDownload))

	// Shared links: the files that let a link open the app, and the page shown when it cannot.
	a.Public("GET /.well-known/apple-app-site-association", s.appleAppSiteAssociation)
	a.Public("GET /.well-known/assetlinks.json", s.assetLinks)
	a.Public("GET /t/{id}", s.shareLanding("topic"))
	a.Public("GET /u/{id}", s.shareLanding("user"))

	// Meta and auth
	a.Public("GET /v1/meta", s.meta)
	a.Public("POST /v1/auth/otp/start", s.otpStart)
	a.Public("POST /v1/auth/otp/verify", s.otpVerify)
	a.Public("POST /v1/auth/oauth", s.oauth)
	a.Public("POST /v1/auth/refresh", s.refresh)
	a.Route("POST /v1/auth/logout", s.logout)
	s.authed("GET /v1/bootstrap", s.bootstrap)

	// Onboarding
	s.authed("POST /v1/onboarding/age", s.onboardingAge)
	s.authed("POST /v1/onboarding/rules", s.onboardingRules)
	s.authed("POST /v1/onboarding/profile", s.onboardingProfile)
	s.authed("POST /v1/onboarding/interests", s.onboardingInterests)
	s.authed("POST /v1/onboarding/permissions", s.onboardingPermissions)

	// Uploads
	s.authed("POST /v1/uploads", s.upload)
	// Straight on the mux: a screen of photos is many requests from one address,
	// and must not count against the per-address limit of the public routes.
	a.Mux.Handle("GET /v1/media/{key}", httpx.H(s.media))

	// Me and profiles
	s.authed("GET /v1/me", s.getMe)
	s.member("PATCH /v1/me", s.patchMe)
	s.member("POST /v1/me/photos", s.addPhoto)
	s.member("DELETE /v1/me/photos/{id}", s.deletePhoto)
	s.member("PUT /v1/me/availability", s.setAvailability)
	s.member("GET /v1/me/topics", s.myTopics)
	s.member("GET /v1/users/{id}", s.getUser)
	s.member("GET /v1/users/{id}/topics", s.userTopics)
	s.member("GET /v1/users/{id}/clubs", s.userClubs)

	// Faves, visitors, blocks
	s.member("GET /v1/faves", s.listFaves)
	s.member("PUT /v1/faves/{userId}", s.addFave)
	s.member("DELETE /v1/faves/{userId}", s.removeFave)
	s.member("DELETE /v1/fans/{userId}", s.removeFan)
	s.member("GET /v1/visitors", s.visitors)
	s.authed("GET /v1/blocks", s.listBlocks)

	// Settings
	s.authed("GET /v1/settings/privacy", s.getPrivacy)
	s.authed("PATCH /v1/settings/privacy", s.patchPrivacy)
	s.authed("GET /v1/settings/notifications", s.getNotifications)
	s.authed("PATCH /v1/settings/notifications", s.patchNotifications)
	s.authed("GET /v1/settings/app", s.getAppSettings)
	s.authed("PATCH /v1/settings/app", s.patchAppSettings)

	// Account
	s.authed("POST /v1/devices", s.registerDevice)
	s.authed("GET /v1/account", s.getAccount)
	s.authed("DELETE /v1/account/devices/{id}", s.removeDevice)
	s.authed("POST /v1/account/methods", s.linkMethod)
	s.authed("DELETE /v1/account/methods/{kind}", s.unlinkMethod)
	s.authed("POST /v1/account/export", s.exportData)
	s.authed("POST /v1/account/break", s.takeBreak)
	s.authed("POST /v1/account/delete", s.deleteAccount)
	s.authed("POST /v1/account/delete/cancel", s.cancelDelete)
	s.authed("GET /v1/consents", s.listConsents)
	s.authed("PUT /v1/consents/{key}", s.putConsent)
	s.authed("POST /v1/grievances", s.grievance)
	s.authed("GET /v1/tickets", s.myTickets)
	s.authed("POST /v1/support/contact", s.contact)

	a.Every(ctx, "account-sweep", time.Minute, s.sweep)
}

// gate is what every authenticated request in this package checks first.
type gate struct {
	Status, Step, Role string
}

// loadGate rejects closed accounts and revoked sessions, so logging out or
// removing a device takes effect at once instead of when the access token expires.
func (s *svc) loadGate(r *http.Request) (gate, error) {
	ctx := r.Context()
	var g gate
	sid := httpx.SessionID(ctx)
	sessionOK := true
	var err error
	if sid == "" {
		err = s.app.DB.QueryRow(ctx, `select status, onboarding_step, role from users where id=$1`, httpx.UserID(ctx)).Scan(&g.Status, &g.Step, &g.Role)
	} else {
		if !core.IsUUID(sid) {
			return g, httpx.ErrUnauthorized
		}
		err = s.app.DB.QueryRow(ctx, `select u.status, u.onboarding_step, u.role,
			exists(select 1 from sessions x where x.id=$2 and x.user_id=u.id and x.revoked_at is null)
			from users u where u.id=$1`, httpx.UserID(ctx), sid).Scan(&g.Status, &g.Step, &g.Role, &sessionOK)
	}
	if core.IsNoRows(err) {
		return g, httpx.ErrUnauthorized
	}
	if err != nil {
		return g, err
	}
	// Under-age comes first: that account's sessions are revoked, and the app must show the closed screen.
	if g.Status == "underage" {
		return g, errUnderage
	}
	if !sessionOK || g.Status == "deleted" {
		return g, httpx.ErrUnauthorized
	}
	return g, nil
}

var (
	errUnderage           = httpx.Err(http.StatusForbidden, "underage", "ShyPy is for adults.")
	errOnboardingRequired = httpx.Err(http.StatusForbidden, "onboarding_required", "Finish setting up your profile first.")
	errAccountInactive    = httpx.Err(http.StatusForbidden, "account_inactive", "Your account is paused. Cancel the deletion to use ShyPy again.")
	errBanned             = httpx.Err(http.StatusForbidden, "restricted", "Your account is restricted.")
)

// authed registers a route for any signed-in account that is not closed:
// people still onboarding, on a break, or banned (who must reach R3 and P9).
func (s *svc) authed(pattern string, fn httpx.HandlerFunc) {
	s.app.Route(pattern, func(w http.ResponseWriter, r *http.Request) error {
		if _, err := s.loadGate(r); err != nil {
			return err
		}
		return fn(w, r)
	})
}

// member registers a route for active, fully onboarded users only.
func (s *svc) member(pattern string, fn httpx.HandlerFunc) {
	s.app.Route(pattern, func(w http.ResponseWriter, r *http.Request) error {
		g, err := s.loadGate(r)
		if err != nil {
			return err
		}
		switch {
		case g.Status == "banned":
			return errBanned
		case g.Status != "active":
			return errAccountInactive
		case g.Step != "done":
			return errOnboardingRequired
		}
		return fn(w, r)
	})
}

func uid(r *http.Request) string { return httpx.UserID(r.Context()) }
