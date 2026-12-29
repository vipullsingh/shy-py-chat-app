// Package safety — reports, blocks, restrictions, appeals and the moderator
// console API (PRD §10, docs/api.md "Safety" and "Moderator console API").
// Register wires this domain's routes and jobs.
package safety

import (
	"context"
	"time"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
)

// Numbers that have no remote-config field yet (config is owned by another package).
const (
	reportDetailsMax = 1000 // characters of optional detail on a report
	reportMergeHours = 24   // the same reporter + target inside this window is one report
	evidenceMessages = 20   // R1: a chat report attaches the last 20 messages
	previewMax       = 280  // characters of content shown back on a restriction
	warningDays      = 7    // how long a warning stays on the R3 screen
	limitMaxDays     = 30   // R3: feature limit for 1 to 30 days
	suspendMaxDays   = 365
	// brigadeReporters: this many distinct reporters with good accuracy on one
	// target inside the merge window raise the case to priority 1 for review.
	// It never restricts anyone: the number of reports alone never triggers a ban.
	brigadeReporters = 3
	wordMaxLen       = 64
	wordlistMax      = 5000
	jobEvery         = 5 * time.Minute
)

type service struct{ app *core.App }

// Register adds this package's HTTP routes and background jobs.
// ctx is cancelled on shutdown.
func Register(ctx context.Context, a *core.App) {
	s := &service{app: a}

	a.Route("POST /v1/reports", s.postReport)
	a.Route("PUT /v1/blocks/{userId}", s.putBlock)
	a.Route("DELETE /v1/blocks/{userId}", s.deleteBlock)
	a.Route("GET /v1/restriction", s.getRestriction)
	a.Route("GET /v1/restriction/{id}", s.getRestrictionByID)
	a.Route("POST /v1/restriction/{id}/appeal", s.postAppeal)

	// Crash reports come from the app before anyone is signed in too, so the route is public (and limited per address).
	a.Public("POST /v1/crashes", s.postCrash)
	a.Admin("GET /v1/admin/crashes", s.adminCrashes)

	a.Admin("GET /v1/admin/queue", s.adminQueue)
	a.Admin("GET /v1/admin/cases/{id}", s.adminCase)
	a.Admin("POST /v1/admin/cases/{id}/action", s.adminAction)
	a.Admin("GET /v1/admin/appeals", s.adminAppeals)
	a.Admin("POST /v1/admin/appeals/{id}", s.adminDecideAppeal)
	a.Admin("GET /v1/admin/wordlist", s.adminGetWordlist)
	a.AdminOnly("PUT /v1/admin/wordlist", s.adminPutWordlist)
	a.AdminOnly("GET /v1/admin/audit", s.adminAudit)
	a.Admin("GET /v1/admin/tickets", s.adminTickets)
	a.Admin("POST /v1/admin/tickets/{id}/reply", s.adminReplyTicket)
	a.Admin("GET /v1/admin/photos", s.adminPhotos)
	a.Admin("POST /v1/admin/photos/{id}", s.adminDecidePhoto)
	a.Admin("GET /v1/admin/legal", s.adminLegal)
	a.Admin("POST /v1/admin/legal", s.adminAddLegal)
	a.Admin("POST /v1/admin/legal/{id}/close", s.adminCloseLegal)
	a.AdminOnly("GET /v1/admin/limits", s.adminLimits)
	a.AdminOnly("PUT /v1/admin/limits", s.adminSetLimits)
	a.AdminOnly("GET /v1/admin/prices", s.adminPrices)
	a.AdminOnly("PUT /v1/admin/prices", s.adminSetPrices)
	a.Admin("GET /v1/admin/clubs", s.adminClubs)
	a.AdminOnly("POST /v1/admin/clubs/{id}/remove", s.adminRemoveClub)

	a.Every(ctx, "restrictions-expire", jobEvery, s.expireRestrictions)
	a.Every(ctx, "ban-evasion", jobEvery, s.detectBanEvasion)
	a.Every(ctx, "overdue-alert", time.Hour, s.alertOverdue)
	a.Every(ctx, "crashes-purge", time.Hour, s.purgeCrashes)
	a.Every(ctx, "behaviour-signals", time.Hour, s.detectBehaviour)
}

// audit appends to the audit log (inside or outside a transaction).
func (s *service) audit(ctx context.Context, q core.Querier, actorID, action, targetType, targetID string, data map[string]any) error {
	if data == nil {
		data = map[string]any{}
	}
	var actor, tt, tid *string
	if actorID != "" {
		actor = &actorID
	}
	if targetType != "" {
		tt, tid = &targetType, &targetID
	}
	_, err := q.Exec(ctx, `insert into audit_log(actor_id, action, target_type, target_id, data) values($1,$2,$3,$4,$5)`, actor, action, tt, tid, data)
	return err
}

func truncate(s string, n int) string {
	r := []rune(s)
	if len(r) <= n {
		return s
	}
	return string(r[:n]) + "…"
}
