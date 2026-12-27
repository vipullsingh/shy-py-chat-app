package community

import (
	"context"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// The club reports queue (K6) is a view over the shared reports table: rows
// with this club_id and club_status = 'open'. Club actions only ever set
// club_status = 'handled'; reports.status belongs to ShyPy's moderators, so a
// club leader can never hide a report from them.

type reportTarget struct {
	Type    string `json:"type"`
	ID      string `json:"id"`
	Preview string `json:"preview"`
}

type clubReport struct {
	ID     string       `json:"id"`
	Target reportTarget `json:"target"`
	Reason string       `json:"reason"`
	Count  int          `json:"count"`
	LastAt time.Time    `json:"lastAt"`
}

// reportPreview shows the reported content (never to anyone outside the club's leaders and admins).
func (s *svc) reportPreview(ctx context.Context, typ, id string, targetUser *string) string {
	var out *string
	var err error
	switch {
	case typ == "club_message" && core.IsUUID(id):
		err = s.app.DB.QueryRow(ctx, `select coalesce(body, '[' || kind || ']') from club_messages where id = $1`, id).Scan(&out)
	case typ == "topic" && core.IsUUID(id):
		err = s.app.DB.QueryRow(ctx, `select body from topics where id = $1`, id).Scan(&out)
	case typ == "comment" && core.IsUUID(id):
		err = s.app.DB.QueryRow(ctx, `select body from comments where id = $1`, id).Scan(&out)
	case typ == "room" && core.IsUUID(id):
		err = s.app.DB.QueryRow(ctx, `select title from rooms where id = $1`, id).Scan(&out)
	case targetUser != nil:
		err = s.app.DB.QueryRow(ctx, `select nickname from users where id = $1`, *targetUser).Scan(&out)
	}
	if err != nil || out == nil {
		return ""
	}
	return truncate(*out, previewMax)
}

func (s *svc) listClubReports(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	c, err := s.clubFor(r)
	if err != nil {
		return err
	}
	if !can(c.role(), permModerate) {
		return httpx.ErrForbidden
	}
	offset, limit := httpx.Page(r)
	rows, err := s.app.DB.Query(ctx, `select (array_agg(id order by created_at desc))[1], target_type, target_id,
			(array_agg(reason order by created_at desc))[1], count(*)::int, max(created_at),
			(array_agg(target_user_id order by created_at desc))[1]
		from reports where club_id = $1 and club_status = 'open'
		group by target_type, target_id order by max(created_at) desc, target_id limit $2 offset $3`, c.ID, limit, offset)
	if err != nil {
		return err
	}
	defer rows.Close()
	items := []clubReport{}
	var users []*string
	for rows.Next() {
		var it clubReport
		var user *string
		if err := rows.Scan(&it.ID, &it.Target.Type, &it.Target.ID, &it.Reason, &it.Count, &it.LastAt, &user); err != nil {
			return err
		}
		items = append(items, it)
		users = append(users, user)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	rows.Close()
	for i := range items {
		items[i].Target.Preview = s.reportPreview(ctx, items[i].Target.Type, items[i].Target.ID, users[i])
	}
	return httpx.OK(w, httpx.NewList(items, httpx.NextOffset(offset, limit, len(items))))
}

func (s *svc) actOnClubReport(w http.ResponseWriter, r *http.Request) error {
	ctx, uid := r.Context(), me(r)
	c, err := s.clubFor(r)
	if err != nil {
		return err
	}
	rid, err := core.PathID(r, "rid")
	if err != nil {
		return err
	}
	if !can(c.role(), permModerate) {
		return httpx.ErrForbidden
	}
	var in struct {
		Action string `json:"action"`
		Reason string `json:"reason"` // for "ban": what the member is told (K6)
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	mutes := map[string]time.Duration{"mute_1h": muteDurations["1h"], "mute_1d": muteDurations["1d"], "mute_7d": muteDurations["7d"]}
	mute, isMute := mutes[in.Action]
	if !isMute && in.Action != "dismiss" && in.Action != "delete" && in.Action != "ban" {
		return httpx.Validation("action", "Unknown action.")
	}
	// What a banned member is told (K6): the moderator's own words, or else what the report was about.
	banReason := ""
	if in.Action == "ban" && strings.TrimSpace(in.Reason) != "" {
		if banReason, err = s.cleanReason(in.Reason); err != nil {
			return err
		}
	}
	var removedMessage, bannedUser string
	var rooms []string
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		var typ, targetID, why string
		var targetUser *string
		err := tx.QueryRow(ctx, `select target_type, target_id, target_user_id, reason from reports where id = $1 and club_id = $2 and club_status = 'open'`, rid, c.ID).Scan(&typ, &targetID, &targetUser, &why)
		if core.IsNoRows(err) {
			return httpx.ErrNotFound
		}
		if err != nil {
			return err
		}
		switch {
		case in.Action == "delete":
			if !core.IsUUID(targetID) {
				return httpx.Conflict("nothing_to_delete", "There is no content to delete for this report.")
			}
			switch typ {
			case "club_message":
				ok, err := removeClubMessage(ctx, tx, c.ID, targetID)
				if err != nil {
					return err
				}
				if ok {
					removedMessage = targetID
				}
			case "topic":
				if _, err := tx.Exec(ctx, `update topics set status = 'deleted' where id = $1 and club_id = $2 and status in ('active','closed','held')`, targetID, c.ID); err != nil {
					return err
				}
			case "comment":
				if _, err := tx.Exec(ctx, `update comments cm set status = 'removed' from topics t
					where cm.id = $1 and t.id = cm.topic_id and t.club_id = $2`, targetID, c.ID); err != nil {
					return err
				}
			default:
				return httpx.Conflict("nothing_to_delete", "There is no content to delete for this report.")
			}
		case isMute || in.Action == "ban":
			if targetUser == nil {
				return httpx.Conflict("no_member", "This report is not about a member.")
			}
			if isMute {
				if err := s.muteMember(ctx, tx, c.ID, uid, c.role(), *targetUser, &mute); err != nil {
					return err
				}
			} else {
				if banReason == "" {
					banReason = reportedFor(why)
				}
				if rooms, err = s.banMember(ctx, tx, c.ID, uid, c.role(), *targetUser, banReason); err != nil {
					return err
				}
				bannedUser = *targetUser
			}
		}
		// Only the club's own queue state changes; ShyPy's moderators still see every report.
		if _, err := tx.Exec(ctx, `update reports set club_status = 'handled'
			where club_id = $1 and club_status = 'open' and target_type = $2 and target_id = $3`, c.ID, typ, targetID); err != nil {
			return err
		}
		return audit(ctx, tx, uid, "club.report."+in.Action, typ, targetID, map[string]any{"clubId": c.ID, "reportId": rid})
	})
	if err != nil {
		return err
	}
	if removedMessage != "" {
		s.app.Hub.Publish("club:"+c.ID, "club.message.removed", map[string]string{"id": removedMessage, "clubId": c.ID})
	}
	if bannedUser != "" {
		s.afterBan(c.ID, c.Name, bannedUser, "Reported content", rooms)
	}
	return httpx.NoContent(w)
}

// reportedFor words a ban reason from the reason of the report that led to it.
func reportedFor(reason string) string {
	labels := map[string]string{
		"underage": "someone may be under 18", "sexual": "sexual content", "harassment": "harassment or hate",
		"threat": "a threat", "self_harm": "a self-harm concern", "scam": "scam or spam",
		"personal_data": "sharing personal data", "impersonation": "impersonation",
	}
	if l, ok := labels[reason]; ok {
		return "Reported for " + l + "."
	}
	return "Reported for breaking the club rules."
}
