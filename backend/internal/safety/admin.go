package safety

import (
	"context"
	"encoding/json"
	"log/slog"
	"math"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

type targetRef struct {
	Type string `json:"type"`
	ID   string `json:"id"`
}

// adminUser is what moderators see about an account (never phone or email).
type adminUser struct {
	ID        string     `json:"id"`
	Nickname  string     `json:"nickname"`
	Status    string     `json:"status"`
	Role      string     `json:"role,omitempty"`
	CreatedAt *time.Time `json:"createdAt,omitempty"`
}

// reporterInfo carries the reporter-accuracy weighting: how many of this
// person's past reports were actioned or dismissed.
type reporterInfo struct {
	ID        string  `json:"id"`
	Actioned  int     `json:"actioned"`
	Dismissed int     `json:"dismissed"`
	Weight    float64 `json:"weight"` // 0–1, 0.5 for someone with no history
}

func newReporter(id *string, actioned, dismissed int) *reporterInfo {
	if id == nil {
		return nil // system report
	}
	w := float64(actioned+1) / float64(actioned+dismissed+2)
	return &reporterInfo{ID: *id, Actioned: actioned, Dismissed: dismissed, Weight: math.Round(w*100) / 100}
}

type queueItem struct {
	ID          string        `json:"id"`
	Target      targetRef     `json:"target"`
	TargetUser  *adminUser    `json:"targetUser"`
	Reason      string        `json:"reason"`
	Details     string        `json:"details"`
	Priority    int           `json:"priority"`
	ReportCount int           `json:"reportCount"` // open reports on the same target
	System      bool          `json:"system"`
	Reporter    *reporterInfo `json:"reporter"`
	CreatedAt   time.Time     `json:"createdAt"`
	DueAt       time.Time     `json:"dueAt"`
}

const accuracyCols = `
	(select count(*) from reports p where p.reporter_id = r.reporter_id and p.status = 'actioned')::int,
	(select count(*) from reports p where p.reporter_id = r.reporter_id and p.status = 'dismissed')::int`

// adminQueue lists open reports by priority, oldest first.
func (s *service) adminQueue(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	offset, limit := httpx.Page(r)
	prio, _ := strconv.Atoi(r.URL.Query().Get("priority"))
	if prio < 0 || prio > 3 {
		return httpx.Validation("priority", "Use 1, 2 or 3.")
	}
	rows, err := s.app.DB.Query(ctx, `select r.id, r.target_type, r.target_id, r.reason, r.details, r.priority, r.created_at,
			r.reporter_id::text, tu.id::text, tu.nickname, tu.status,
			(select count(*) from reports o where o.status='open' and o.target_type=r.target_type and o.target_id=r.target_id)::int,`+accuracyCols+`
		from reports r left join users tu on tu.id = r.target_user_id
		where r.status='open' and ($1 = 0 or r.priority = $1)
		order by r.priority, r.created_at, r.id offset $2 limit $3`, prio, offset, limit+1)
	if err != nil {
		return err
	}
	items, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (queueItem, error) {
		var q queueItem
		var reporter, tuID, tuNick, tuStatus *string
		var actioned, dismissed int
		err := row.Scan(&q.ID, &q.Target.Type, &q.Target.ID, &q.Reason, &q.Details, &q.Priority, &q.CreatedAt,
			&reporter, &tuID, &tuNick, &tuStatus, &q.ReportCount, &actioned, &dismissed)
		if tuID != nil {
			q.TargetUser = &adminUser{ID: *tuID, Nickname: *tuNick, Status: *tuStatus}
		}
		q.System, q.Reporter = reporter == nil, newReporter(reporter, actioned, dismissed)
		q.CreatedAt, q.DueAt = q.CreatedAt.UTC(), dueAt(q.CreatedAt, q.Priority)
		return q, err
	})
	if err != nil {
		return err
	}
	next := ""
	if len(items) > limit {
		items, next = items[:limit], httpx.NextOffset(offset, limit, limit)
	}
	late, err := s.overdue(ctx)
	if err != nil {
		return err
	}
	return httpx.OK(w, map[string]any{"items": items, "nextCursor": nullable(next), "overdue": late.Reports})
}

type caseReport struct {
	queueItem
	Status   string          `json:"status"`
	Decision *string         `json:"decision"`
	ClubID   *string         `json:"clubId"`
	Evidence json.RawMessage `json:"evidence"`
	ClosedAt *time.Time      `json:"closedAt"`
}

type historyReport struct {
	ID        string    `json:"id"`
	Target    targetRef `json:"target"`
	Reason    string    `json:"reason"`
	Status    string    `json:"status"`
	Decision  *string   `json:"decision"`
	CreatedAt time.Time `json:"createdAt"`
}

type historyRestriction struct {
	Restriction
	Active bool `json:"active"`
}

type templateView struct {
	Key string `json:"key"`
	reasonTemplate
}

func templateList() []templateView {
	out := make([]templateView, 0, len(templates))
	for k, t := range templates {
		out = append(out, templateView{k, t})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Key < out[j].Key })
	return out
}

// adminCase is the case view: the report with its evidence, the content as it
// is now, and the reported account's history. Opening a case is audited.
func (s *service) adminCase(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	id, err := core.PathID(r, "id")
	if err != nil {
		return err
	}
	var c caseReport
	var reporter, targetUser *string
	var actioned, dismissed int
	err = s.app.DB.QueryRow(ctx, `select r.id, r.target_type, r.target_id, r.reason, r.details, r.priority, r.created_at,
			r.reporter_id::text, r.target_user_id::text, r.status, r.decision, r.club_id::text, r.evidence, r.closed_at,
			(select count(*) from reports o where o.status='open' and o.target_type=r.target_type and o.target_id=r.target_id)::int,`+accuracyCols+`
		from reports r where r.id=$1`, id).Scan(&c.ID, &c.Target.Type, &c.Target.ID, &c.Reason, &c.Details, &c.Priority, &c.CreatedAt,
		&reporter, &targetUser, &c.Status, &c.Decision, &c.ClubID, &c.Evidence, &c.ClosedAt, &c.ReportCount, &actioned, &dismissed)
	if core.IsNoRows(err) {
		return httpx.ErrNotFound
	}
	if err != nil {
		return err
	}
	c.System, c.Reporter = reporter == nil, newReporter(reporter, actioned, dismissed)
	c.CreatedAt, c.DueAt, c.ClosedAt = c.CreatedAt.UTC(), dueAt(c.CreatedAt, c.Priority), utcPtr(c.ClosedAt)

	reports, restrictions := []historyReport{}, []historyRestriction{}
	if targetUser != nil {
		var u adminUser
		var created time.Time
		err = s.app.DB.QueryRow(ctx, `select id, nickname, status, role, created_at from users where id=$1`, *targetUser).Scan(&u.ID, &u.Nickname, &u.Status, &u.Role, &created)
		if err == nil {
			created = created.UTC()
			u.CreatedAt = &created
			c.TargetUser = &u
		} else if !core.IsNoRows(err) {
			return err
		}
		rows, err := s.app.DB.Query(ctx, `select id, target_type, target_id, reason, status, decision, created_at from reports
			where target_user_id=$1 and id <> $2 order by created_at desc limit 50`, *targetUser, id)
		if err != nil {
			return err
		}
		if reports, err = pgx.CollectRows(rows, func(row pgx.CollectableRow) (historyReport, error) {
			var h historyReport
			err := row.Scan(&h.ID, &h.Target.Type, &h.Target.ID, &h.Reason, &h.Status, &h.Decision, &h.CreatedAt)
			h.CreatedAt = h.CreatedAt.UTC()
			return h, err
		}); err != nil {
			return err
		}
		rows, err = s.app.DB.Query(ctx, `select `+restrictionCols+`, r.active and (r.ends_at is null or r.ends_at > now())`+restrictionFrom+`
			where r.user_id=$1 order by r.created_at desc limit 50`, *targetUser)
		if err != nil {
			return err
		}
		if restrictions, err = pgx.CollectRows(rows, func(row pgx.CollectableRow) (historyRestriction, error) {
			var h historyRestriction
			var err error
			h.Restriction, err = scanRestriction(row, &h.Active)
			return h, err
		}); err != nil {
			return err
		}
	}
	content, err := contentPreview(ctx, s.app.DB, c.Target.Type, c.Target.ID)
	if err != nil {
		return err
	}
	if err := s.audit(ctx, s.app.DB, httpx.UserID(ctx), "case.view", "report", id, nil); err != nil {
		return err
	}
	return httpx.OK(w, map[string]any{"report": c, "content": content,
		"history": map[string]any{"reports": reports, "restrictions": restrictions}, "templates": templateList()})
}

// contentPreview returns the current text of reported content, or nil when
// there is none (photos, calls, profiles) or it is gone.
func contentPreview(ctx context.Context, q core.Querier, typ, id string) (*string, error) {
	var sql string
	switch typ {
	case "topic":
		sql = `select body from topics where id=$1`
	case "comment":
		sql = `select body from comments where id=$1`
	case "club_message":
		sql = `select body from club_messages where id=$1`
	case "message":
		sql = `select body from messages where id=$1`
	case "gift_note":
		sql = `select note from user_gifts where id=$1`
	default:
		return nil, nil
	}
	var body *string
	if err := q.QueryRow(ctx, sql, id).Scan(&body); err != nil && !core.IsNoRows(err) {
		return nil, err
	}
	if body == nil || *body == "" {
		return nil, nil
	}
	t := truncate(*body, previewMax)
	return &t, nil
}

type actionReq struct {
	Action        string   `json:"action"`
	Features      []string `json:"features"`
	Days          int      `json:"days"`
	TemplateKey   string   `json:"templateKey"`
	Note          string   `json:"note"`
	RemoveContent bool     `json:"removeContent"`
}

var actionLevel = map[string]string{"warn": "warning", "limit": "limit", "suspend": "suspension", "ban": "ban", "remove_content": "warning"}
var limitFeatures = map[string]bool{"calls": true, "posting": true, "messages": true}

// removedContent describes content taken down by an action, for realtime fan-out.
type removedContent struct{ event, channel, id, parentKey, parentID string }

// actionResult is what must happen after the transaction commits.
type actionResult struct {
	status      string
	userID      string
	lang        string
	restriction *Restriction
	calls       []endedCall
	reqs        []closedRequest
	removed     *removedContent
	reporters   []string
	kick        bool
	released    string // a held topic that this decision put live
}

// adminAction closes a case. Every restriction is a moderator's decision with
// a templated reason: there is no automatic path to a ban.
func (s *service) adminAction(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	mod := httpx.UserID(ctx)
	id, err := core.PathID(r, "id")
	if err != nil {
		return err
	}
	var in actionReq
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	level, punitive := actionLevel[in.Action]
	if !punitive && in.Action != "dismiss" {
		return httpx.Validation("action", "Unknown action.")
	}
	tpl, hasTpl := templates[in.TemplateKey]
	if punitive && !hasTpl {
		return httpx.Validation("templateKey", "Choose a reason template.")
	}
	if utf8.RuneCountInString(in.Note) > reportDetailsMax {
		return httpx.Validation("note", "Too long.")
	}
	features := []string{}
	days := 0
	switch in.Action {
	case "limit":
		seen := map[string]bool{}
		for _, f := range in.Features {
			if !limitFeatures[f] {
				return httpx.Validation("features", "Use calls, posting or messages.")
			}
			if !seen[f] {
				seen[f] = true
				features = append(features, f)
			}
		}
		if len(features) == 0 {
			return httpx.Validation("features", "Choose at least one feature.")
		}
		if in.Days < 1 || in.Days > limitMaxDays {
			return httpx.Validation("days", "Use 1 to 30 days.")
		}
		days = in.Days
	case "suspend":
		if in.Days < 1 || in.Days > suspendMaxDays {
			return httpx.Validation("days", "Use 1 to 365 days.")
		}
		days = in.Days
	case "warn", "remove_content":
		days = warningDays
	}
	removeContent := in.Action == "remove_content" || (punitive && in.RemoveContent)

	var res actionResult
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		res = actionResult{status: "actioned", reporters: []string{}}
		var targetType, targetID, status string
		var targetUser *string
		err := tx.QueryRow(ctx, `select target_type, target_id, target_user_id::text, status from reports where id=$1 for update`, id).
			Scan(&targetType, &targetID, &targetUser, &status)
		if core.IsNoRows(err) {
			return httpx.ErrNotFound
		}
		if err != nil {
			return err
		}
		if status != "open" {
			return httpx.Conflict("case_closed", "This case is already closed.")
		}
		auditData := map[string]any{"action": in.Action, "templateKey": in.TemplateKey, "note": in.Note, "targetType": targetType, "targetId": targetID}

		if in.Action == "dismiss" {
			res.status = "dismissed"
			var reporter *string
			if err := tx.QueryRow(ctx, `update reports set status='dismissed', decision='dismiss', moderator_id=$2, closed_at=now(),
				club_status = case when club_status='open' then 'handled' else club_status end where id=$1 returning reporter_id::text`, id, mod).Scan(&reporter); err != nil {
				return err
			}
			if reporter != nil {
				res.reporters = append(res.reporters, *reporter)
			}
			// Dismissing the report on a held topic is the review passing: the topic goes live.
			if targetType == "topic" {
				var author string
				err := tx.QueryRow(ctx, `update topics set status='active' where id::text=$1 and status='held' returning author_id::text`, targetID).Scan(&author)
				if err == nil {
					res.released, res.userID = targetID, author
					res.lang = s.app.UserLanguage(ctx, author)
				} else if !core.IsNoRows(err) {
					return err
				}
			}
			return s.audit(ctx, tx, mod, "case.dismiss", "report", id, auditData)
		}

		// Restricting needs a person; removing content alone does not.
		if targetUser == nil && in.Action != "remove_content" {
			return httpx.Conflict("no_target_user", "This account no longer exists.")
		}
		if targetUser != nil {
			var role string
			if err := tx.QueryRow(ctx, `select role, coalesce((select app->>'language' from user_settings where user_id=$1), 'en') from users where id=$1 for update`,
				*targetUser).Scan(&role, &res.lang); err != nil {
				return err
			}
			if *targetUser == mod || role != "user" {
				return httpx.ErrForbidden // staff accounts are handled outside the console
			}
			res.userID = *targetUser
			auditData["targetUserId"] = *targetUser
		}
		content, err := contentPreview(ctx, tx, targetType, targetID)
		if err != nil {
			return err
		}
		if removeContent {
			if res.removed, err = removeTarget(ctx, tx, targetType, targetID, tpl.Rule); err != nil {
				return err
			}
			auditData["contentRemoved"] = true
		}
		if targetUser != nil {
			var restrictionID string
			if err := tx.QueryRow(ctx, `insert into restrictions(user_id, level, features, rule, reason, content, report_id, moderator_id, ends_at)
				values($1,$2,$3,$4,$5,$6,$7,$8, case when $9 > 0 then now() + make_interval(days => $9) end) returning id`,
				*targetUser, level, features, tpl.Rule, pick(res.lang, [2]string{tpl.EN, tpl.HI}), content, id, mod, days).Scan(&restrictionID); err != nil {
				return err
			}
			auditData["restrictionId"], auditData["level"], auditData["features"], auditData["days"] = restrictionID, level, features, days
			if level == "ban" {
				// The account stays signed in so the person can still delete it,
				// download their data and manage a subscription (R3).
				if _, err := tx.Exec(ctx, `update users set status='banned', available_until=null, updated_at=now() where id=$1`, *targetUser); err != nil {
					return err
				}
			}
			if level == "suspension" || level == "ban" {
				res.kick = true
				if res.calls, err = endCalls(ctx, tx, "moderation", nil, `(user_a=$3 or user_b=$3)`, *targetUser); err != nil {
					return err
				}
				if res.reqs, err = closeRequests(ctx, tx, `(from_id=$1 or to_id=$1)`, *targetUser); err != nil {
					return err
				}
				if _, err := tx.Exec(ctx, `update users set available_until=null where id=$1`, *targetUser); err != nil {
					return err
				}
			}
			x, err := s.restrictionByID(ctx, tx, restrictionID)
			if err != nil {
				return err
			}
			res.restriction = &x
		}
		// One decision closes every open report on the same target.
		rows, err := tx.Query(ctx, `update reports set status='actioned', decision=$4, moderator_id=$3, closed_at=now(),
				club_status = case when club_status='open' then 'handled' else club_status end
			where status='open' and target_type=$1 and target_id=$2 returning reporter_id::text`, targetType, targetID, mod, in.Action)
		if err != nil {
			return err
		}
		reporters, err := pgx.CollectRows(rows, pgx.RowTo[*string])
		if err != nil {
			return err
		}
		seen := map[string]bool{}
		for _, rp := range reporters {
			if rp != nil && !seen[*rp] {
				seen[*rp] = true
				res.reporters = append(res.reporters, *rp)
			}
		}
		return s.audit(ctx, tx, mod, "case."+in.Action, "report", id, auditData)
	})
	if err != nil {
		return err
	}
	s.afterAction(ctx, res)
	return httpx.OK(w, map[string]any{"report": map[string]any{"id": id, "status": res.status, "decision": in.Action}, "restriction": res.restriction})
}

// removeTarget takes reported content down.
func removeTarget(ctx context.Context, tx pgx.Tx, typ, id, rule string) (*removedContent, error) {
	var parent *string
	var err error
	switch typ {
	case "topic":
		_, err = tx.Exec(ctx, `update topics set status='rejected', reject_reason=$2, promoted_until=null where id=$1 and status <> 'deleted'`, id, rule)
	case "comment":
		err = tx.QueryRow(ctx, `update comments set status='removed' where id=$1 returning topic_id::text`, id).Scan(&parent)
		if err == nil {
			return &removedContent{"comment.removed", "topic:" + *parent, id, "topicId", *parent}, nil
		}
	case "club_message":
		err = tx.QueryRow(ctx, `update club_messages set status='removed' where id=$1 returning club_id::text`, id).Scan(&parent)
		if err == nil {
			return &removedContent{"club.message.removed", "club:" + *parent, id, "clubId", *parent}, nil
		}
	case "photo":
		var tag = func() (int64, error) {
			t, err := tx.Exec(ctx, `update photos set status='rejected', reason=$2 where id=$1`, id, rule)
			return t.RowsAffected(), err
		}
		var n int64
		if n, err = tag(); err == nil && n == 0 {
			// A reported profile picture carries the owner's user id.
			_, err = tx.Exec(ctx, `update users set avatar_status='rejected', updated_at=now() where id=$1`, id)
		}
	case "message":
		_, err = tx.Exec(ctx, `update messages set status='deleted', body=null, media_url=null where id=$1`, id)
	case "gift_note":
		_, err = tx.Exec(ctx, `update user_gifts set note='' where id=$1`, id)
	}
	if core.IsNoRows(err) {
		return nil, nil // already gone
	}
	return nil, err
}

// afterAction runs the side effects of a decision once it is committed.
func (s *service) afterAction(ctx context.Context, res actionResult) {
	if res.removed != nil {
		s.app.Hub.Publish(res.removed.channel, res.removed.event, map[string]string{"id": res.removed.id, res.removed.parentKey: res.removed.parentID})
	}
	s.announceClosed(ctx, res.calls, res.reqs)
	if res.released != "" {
		topicID, author, lang := res.released, res.userID, res.lang
		s.app.Go(func(ctx context.Context) {
			s.app.Notify(ctx, core.Notice{UserID: author, Kind: "moderation", Target: &core.Target{Type: "topic", ID: topicID},
				Text: pick(lang, [2]string{"Your topic passed our check and is now in the feed.", "आपका टॉपिक हमारी जाँच में पास हो गया है और अब फ़ीड में है।"})})
		})
	}
	if res.restriction != nil {
		s.app.Hub.Send(res.userID, "restriction.applied", res.restriction)
		s.app.Track(res.userID, core.EventRestriction, nil)
	}
	s.app.Go(func(ctx context.Context) {
		if res.restriction != nil {
			// A sticky notice: it stays until the person opens it. Pushed regardless of settings.
			s.app.Notify(ctx, core.Notice{UserID: res.userID, Kind: "moderation", Text: pick(res.lang, noticeText[res.restriction.Level]),
				Target: &core.Target{Type: "restriction", ID: res.restriction.ID}, Sticky: true})
			if res.kick {
				s.app.Hub.Kick(res.userID)
			}
		}
		// The reporter hears that the case closed, never what happened to whom.
		text, textHI := "Thanks for your report. We reviewed it and took action.", "रिपोर्ट करने के लिए धन्यवाद। हमने इसकी समीक्षा की और कार्रवाई की है।"
		if res.status == "dismissed" {
			text = "Thanks for your report. We reviewed it and didn't find a rule violation this time."
			textHI = "रिपोर्ट करने के लिए धन्यवाद। हमने इसकी समीक्षा की और इस बार नियमों का उल्लंघन नहीं पाया।"
		}
		for _, id := range res.reporters {
			s.app.Notify(ctx, core.Notice{UserID: id, Kind: "report_update", Text: text, TextHI: textHI, Target: &core.Target{Type: "rules", ID: "community"}})
		}
	})
}

type appealItem struct {
	ID          string      `json:"id"`
	User        adminUser   `json:"user"`
	Text        string      `json:"text"`
	CreatedAt   time.Time   `json:"createdAt"`
	DueAt       time.Time   `json:"dueAt"`
	Overdue     bool        `json:"overdue"`
	CanDecide   bool        `json:"canDecide"` // false for the moderator who took the action
	Restriction Restriction `json:"restriction"`
}

// adminAppeals lists pending appeals, oldest first.
func (s *service) adminAppeals(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	offset, limit := httpx.Page(r)
	rows, err := s.app.DB.Query(ctx, `select `+restrictionCols+`, ap.id, ap.created_at, u.id, u.nickname, u.status, r.moderator_id is distinct from $1::uuid`+
		restrictionFrom+`join users u on u.id = r.user_id
		where ap.status='pending' order by ap.created_at, ap.id offset $2 limit $3`, httpx.UserID(ctx), offset, limit+1)
	if err != nil {
		return err
	}
	items, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (appealItem, error) {
		var a appealItem
		var err error
		a.Restriction, err = scanRestriction(row, &a.ID, &a.CreatedAt, &a.User.ID, &a.User.Nickname, &a.User.Status, &a.CanDecide)
		a.Text = a.Restriction.Appeal.Text
		a.CreatedAt = a.CreatedAt.UTC()
		a.DueAt = a.CreatedAt.AddDate(0, 0, s.app.Cfg.Limits.AppealDecisionDays)
		a.Overdue = s.app.Now().After(a.DueAt)
		return a, err
	})
	if err != nil {
		return err
	}
	next := ""
	if len(items) > limit {
		items, next = items[:limit], httpx.NextOffset(offset, limit, limit)
	}
	late, err := s.overdue(ctx)
	if err != nil {
		return err
	}
	return httpx.OK(w, map[string]any{"items": items, "nextCursor": nullable(next), "overdue": late.Appeals})
}

// overdueCounts is how much open work has passed its deadline.
type overdueCounts struct{ Reports, Appeals, Tickets, Legal int }

// overdue counts open reports past their priority deadline (1, 12 or 48 hours),
// pending appeals past the decision window and open grievances past their due date.
func (s *service) overdue(ctx context.Context) (overdueCounts, error) {
	var c overdueCounts
	err := s.app.DB.QueryRow(ctx, `select
		(select count(*) from reports r where r.status='open'
			and r.created_at + make_interval(hours => case r.priority when 1 then $1::int when 2 then $2::int else $3::int end) < now()),
		(select count(*) from appeals ap where ap.status='pending' and ap.created_at + make_interval(days => $4::int) < now()),
		(select count(*) from tickets t where t.status='open' and t.due_at < now()),
		(select count(*) from legal_notices ln where ln.status='open' and ln.due_at < now())`,
		priorityHours[1], priorityHours[2], priorityHours[3], s.app.Cfg.Limits.AppealDecisionDays).Scan(&c.Reports, &c.Appeals, &c.Tickets, &c.Legal)
	return c, err
}

// alertOverdue is the hourly alert: it logs the counts (never any content) at
// warning level so the on-call owner's log alert fires when a deadline is missed.
func (s *service) alertOverdue(ctx context.Context) error {
	c, err := s.overdue(ctx)
	if err != nil {
		return err
	}
	if c.Reports+c.Appeals+c.Tickets+c.Legal > 0 {
		slog.Warn("moderation deadlines missed", "reports", c.Reports, "appeals", c.Appeals, "tickets", c.Tickets, "legal", c.Legal)
	}
	return nil
}

// adminDecideAppeal records the decision on an appeal. It must come from a
// different moderator than the one who acted, with a specific reply (R3).
func (s *service) adminDecideAppeal(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	mod := httpx.UserID(ctx)
	id, err := core.PathID(r, "id")
	if err != nil {
		return err
	}
	var in struct {
		Decision string `json:"decision"`
		Reply    string `json:"reply"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if in.Decision != "upheld" && in.Decision != "overturned" {
		return httpx.Validation("decision", "Use upheld or overturned.")
	}
	reply := strings.TrimSpace(in.Reply)
	if reply == "" {
		return httpx.Validation("reply", "Give a specific reason.")
	}
	if utf8.RuneCountInString(reply) > s.app.Cfg.Limits.AppealMax {
		return httpx.Validation("reply", "Too long.")
	}
	var x Restriction
	var userID, lang string
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		var status, restrictionID, level string
		var actedBy *string
		err := tx.QueryRow(ctx, `select ap.status, ap.user_id, r.id, r.level, r.moderator_id::text from appeals ap
			join restrictions r on r.id = ap.restriction_id where ap.id=$1 for update`, id).Scan(&status, &userID, &restrictionID, &level, &actedBy)
		if core.IsNoRows(err) {
			return httpx.ErrNotFound
		}
		if err != nil {
			return err
		}
		if status != "pending" {
			return httpx.Conflict("appeal_closed", "This appeal is already decided.")
		}
		if actedBy != nil && *actedBy == mod {
			return httpx.Err(http.StatusForbidden, "same_moderator", "An appeal must be decided by a different moderator.")
		}
		if _, err := tx.Exec(ctx, `update appeals set status=$2, reply=$3, moderator_id=$4, decided_at=now() where id=$1`, id, in.Decision, reply, mod); err != nil {
			return err
		}
		if in.Decision == "overturned" {
			if _, err := tx.Exec(ctx, `update restrictions set active=false where id=$1`, restrictionID); err != nil {
				return err
			}
			if level == "ban" {
				if _, err := tx.Exec(ctx, `update users set status='active', updated_at=now() where id=$1 and status='banned'
					and not exists(select 1 from restrictions where user_id=$1 and level='ban' and active)`, userID); err != nil {
					return err
				}
			}
		}
		if err := tx.QueryRow(ctx, `select coalesce((select app->>'language' from user_settings where user_id=$1), 'en')`, userID).Scan(&lang); err != nil {
			return err
		}
		if x, err = s.restrictionByID(ctx, tx, restrictionID); err != nil {
			return err
		}
		return s.audit(ctx, tx, mod, "appeal."+in.Decision, "appeal", id, map[string]any{"restrictionId": restrictionID, "userId": userID})
	})
	if err != nil {
		return err
	}
	s.app.Track(userID, core.EventAppealResult, nil)
	s.app.Go(func(ctx context.Context) {
		text := [2]string{"We reviewed your appeal and the decision stands. Tap to read why.", "हमने आपकी अपील की समीक्षा की और निर्णय बरकरार है। कारण पढ़ने के लिए टैप करें।"}
		if in.Decision == "overturned" {
			text = [2]string{"We reviewed your appeal and reversed the decision. Tap to read more.", "हमने आपकी अपील की समीक्षा की और निर्णय वापस ले लिया है। और जानने के लिए टैप करें।"}
		}
		s.app.Notify(ctx, core.Notice{UserID: userID, Kind: "moderation", Text: pick(lang, text), Target: &core.Target{Type: "restriction", ID: x.ID}, Sticky: true})
	})
	return httpx.OK(w, map[string]any{"id": id, "status": in.Decision, "restriction": x})
}

func (s *service) wordlist(ctx context.Context, q core.Querier, kind string) ([]string, error) {
	rows, err := q.Query(ctx, `select word from wordlist where kind=$1 order by word`, kind)
	if err != nil {
		return nil, err
	}
	words, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if words == nil {
		words = []string{}
	}
	return words, err
}

// adminGetWordlist returns both lists: "words" are refused outright, "watch"
// words hold a topic for review before it goes public.
func (s *service) adminGetWordlist(w http.ResponseWriter, r *http.Request) error {
	words, err := s.wordlist(r.Context(), s.app.DB, "banned")
	if err != nil {
		return err
	}
	watch, err := s.wordlist(r.Context(), s.app.DB, "watch")
	if err != nil {
		return err
	}
	return httpx.OK(w, map[string]any{"words": words, "watch": watch})
}

// cleanWords trims, lower-cases and de-duplicates a word list.
func cleanWords(field string, in []string) ([]string, error) {
	seen := map[string]bool{}
	words := []string{}
	for _, word := range in {
		word = strings.ToLower(strings.TrimSpace(word))
		if n := utf8.RuneCountInString(word); n < 2 || n > wordMaxLen {
			return nil, httpx.Validation(field, "Each word needs 2 to 64 characters.")
		}
		if !seen[word] {
			seen[word] = true
			words = append(words, word)
		}
	}
	if len(words) > wordlistMax {
		return nil, httpx.Validation(field, "Too many words.")
	}
	sort.Strings(words)
	return words, nil
}

// adminPutWordlist replaces the banned-word list, and the watch list when
// "watch" is sent, then reloads the cache. A word in both lists is banned.
func (s *service) adminPutWordlist(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	var in struct {
		Words []string  `json:"words"`
		Watch *[]string `json:"watch"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	words, err := cleanWords("words", in.Words)
	if err != nil {
		return err
	}
	var watch []string
	if in.Watch != nil {
		if watch, err = cleanWords("watch", *in.Watch); err != nil {
			return err
		}
	}
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		data := map[string]any{"count": len(words)}
		if in.Watch != nil {
			data["watch"] = len(watch)
			if _, err := tx.Exec(ctx, `delete from wordlist where kind='watch'`); err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, `insert into wordlist(word, kind) select w, 'watch' from unnest($1::text[]) w on conflict (word) do update set kind='watch'`, watch); err != nil {
				return err
			}
		}
		if _, err := tx.Exec(ctx, `delete from wordlist where kind='banned'`); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `insert into wordlist(word, kind) select w, 'banned' from unnest($1::text[]) w on conflict (word) do update set kind='banned'`, words); err != nil {
			return err
		}
		if in.Watch == nil {
			var err error
			watch, err = s.wordlist(ctx, tx, "watch")
			if err != nil {
				return err
			}
		}
		return s.audit(ctx, tx, httpx.UserID(ctx), "wordlist.update", "wordlist", "banned", data)
	})
	if err != nil {
		return err
	}
	if err := s.app.LoadWordlist(ctx); err != nil {
		return err
	}
	return httpx.OK(w, map[string]any{"words": words, "watch": watch})
}

type auditEntry struct {
	ID        string          `json:"id"`
	ActorID   *string         `json:"actorId"`
	Action    string          `json:"action"`
	Target    *targetRef      `json:"target"`
	Data      json.RawMessage `json:"data"`
	CreatedAt time.Time       `json:"createdAt"`
}

// adminAudit lists the audit log, newest first (?action= and ?actor= filter).
func (s *service) adminAudit(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	offset, limit := httpx.Page(r)
	action, actor := r.URL.Query().Get("action"), r.URL.Query().Get("actor")
	if actor != "" && !core.IsUUID(actor) {
		return httpx.Validation("actor", "Unknown moderator.")
	}
	rows, err := s.app.DB.Query(ctx, `select id, actor_id::text, action, target_type, target_id, data, created_at from audit_log
		where ($1 = '' or action = $1) and ($2 = '' or actor_id::text = $2)
		order by created_at desc, id desc offset $3 limit $4`, action, actor, offset, limit+1)
	if err != nil {
		return err
	}
	items, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (auditEntry, error) {
		var e auditEntry
		var tt, tid *string
		err := row.Scan(&e.ID, &e.ActorID, &e.Action, &tt, &tid, &e.Data, &e.CreatedAt)
		if tt != nil && tid != nil {
			e.Target = &targetRef{*tt, *tid}
		}
		e.CreatedAt = e.CreatedAt.UTC()
		return e, err
	})
	if err != nil {
		return err
	}
	next := ""
	if len(items) > limit {
		items, next = items[:limit], httpx.NextOffset(offset, limit, limit)
	}
	return httpx.OK(w, httpx.NewList(items, next))
}
