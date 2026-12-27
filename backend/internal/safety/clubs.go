package safety

import (
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// Club oversight for ShyPy's moderators (K1–K6). Leaders and admins moderate
// their own club; this is the view from above: every club with its report
// record, and the one action that is not a leader's to take, removing a club.

const clubRemoveReasonMax = 500

type adminClub struct {
	ID             string    `json:"id"`
	Name           string    `json:"name"`
	Category       string    `json:"category"`
	Access         string    `json:"access"`
	Status         string    `json:"status"`
	MemberCount    int       `json:"memberCount"`
	LeaderID       string    `json:"leaderId"`
	LeaderNickname string    `json:"leaderNickname"`
	OpenReports    int       `json:"openReports"`   // reports about the club or its content waiting for ShyPy
	UpheldReports  int       `json:"upheldReports"` // actioned by ShyPy in the last ClubRecordDays
	LiveRoom       bool      `json:"liveRoom"`
	CreatedAt      time.Time `json:"createdAt"`
	LeaderActiveAt time.Time `json:"leaderActiveAt"`
}

// adminClubs lists clubs, the ones with the most open reports first.
func (s *service) adminClubs(w http.ResponseWriter, r *http.Request) error {
	q := r.URL.Query()
	status := q.Get("status")
	if status == "" {
		status = "active"
	}
	if status != "active" && status != "deleting" && status != "removed" {
		return httpx.Validation("status", "Use status active, deleting or removed.")
	}
	search := strings.TrimSpace(q.Get("q"))
	if utf8.RuneCountInString(search) > 64 {
		return httpx.Validation("q", "Too long.")
	}
	like := ""
	if search != "" {
		like = "%" + strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(search) + "%"
	}
	offset, limit := httpx.Page(r)
	rows, err := s.app.DB.Query(r.Context(), `select c.id, c.name, c.category, c.access, c.status, c.member_count, c.leader_id, u.nickname,
			(select count(*) from reports rp where rp.club_id = c.id and rp.status = 'open')::int as open_reports,
			(select count(*) from reports rp where rp.club_id = c.id and rp.status = 'actioned' and rp.closed_at > now() - make_interval(days => $5))::int,
			exists(select 1 from rooms rm where rm.club_id = c.id and rm.status <> 'ended'),
			c.created_at, c.leader_active_at
		from clubs c join users u on u.id = c.leader_id
		where c.status = $1 and ($2 = '' or c.name ilike $2)
		order by open_reports desc, c.member_count desc, c.id offset $3 limit $4`, status, like, offset, limit+1, s.app.Cfg.Limits.ClubRecordDays)
	if err != nil {
		return err
	}
	items, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (adminClub, error) {
		var c adminClub
		return c, row.Scan(&c.ID, &c.Name, &c.Category, &c.Access, &c.Status, &c.MemberCount, &c.LeaderID, &c.LeaderNickname,
			&c.OpenReports, &c.UpheldReports, &c.LiveRoom, &c.CreatedAt, &c.LeaderActiveAt)
	})
	if err != nil {
		return err
	}
	next := ""
	if len(items) > limit {
		items, next = items[:limit], httpx.NextOffset(offset, limit, limit)
	}
	return httpx.OK(w, map[string]any{"items": httpx.NewList(items, "").Items, "nextCursor": nullable(next)})
}

// adminRemoveClub takes a club down for breaking the rules: it leaves the
// lists at once, its live room ends, and its content is purged by the club
// clean-up job. The leader is told why and can write to the Grievance Officer.
func (s *service) adminRemoveClub(w http.ResponseWriter, r *http.Request) error {
	ctx, mod := r.Context(), httpx.UserID(r.Context())
	id, err := core.PathID(r, "id")
	if err != nil {
		return err
	}
	var in struct {
		Reason string `json:"reason"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	in.Reason = strings.TrimSpace(in.Reason)
	if n := utf8.RuneCountInString(in.Reason); n < 3 || n > clubRemoveReasonMax {
		return httpx.Validation("reason", "Say why the club is removed.")
	}
	var name, leader string
	var rooms []string
	var people []string
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `update clubs set status = 'deleting', delete_at = now() where id = $1 and status = 'active' returning name, leader_id`, id).Scan(&name, &leader)
		if core.IsNoRows(err) {
			return httpx.ErrNotFound
		}
		if err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `update rooms set status = 'ended', ended_at = now() where club_id = $1 and status <> 'ended' returning id::text`, id)
		if err != nil {
			return err
		}
		if rooms, err = pgx.CollectRows(rows, pgx.RowTo[string]); err != nil {
			return err
		}
		if len(rooms) > 0 {
			prows, err := tx.Query(ctx, `update room_people set present = false, left_at = now() where room_id = any($1::uuid[]) and present returning user_id::text`, rooms)
			if err != nil {
				return err
			}
			if people, err = pgx.CollectRows(prows, pgx.RowTo[string]); err != nil {
				return err
			}
		}
		// Reports about the club are settled by its removal.
		if _, err := tx.Exec(ctx, `update reports set status = 'actioned', decision = 'club_removed', moderator_id = $2, closed_at = now()
			where club_id = $1 and status = 'open'`, id, mod); err != nil {
			return err
		}
		return s.audit(ctx, tx, mod, "club.remove", "club", id, map[string]any{"leaderId": leader, "rooms": len(rooms)})
	})
	if err != nil {
		return err
	}
	for _, room := range rooms {
		s.app.EndMedia("room-" + room)
		s.app.Hub.SendMany(people, "room.ended", map[string]string{"roomId": room, "reason": "club_removed"})
	}
	lang := s.app.UserLanguage(ctx, leader)
	s.app.Notify(ctx, core.Notice{UserID: leader, Kind: "moderation", Sticky: true, Target: &core.Target{Type: "rules", ID: id},
		Text: pick(lang, [2]string{
			"Your club " + name + " was removed for breaking our community rules: " + in.Reason + " If you think this is a mistake, write to the Grievance Officer from Settings.",
			"आपका क्लब " + name + " हमारे समुदाय के नियम तोड़ने के कारण हटा दिया गया: " + in.Reason + " अगर आपको यह ग़लती लगती है, तो सेटिंग्स से शिकायत अधिकारी को लिखें।",
		})})
	return httpx.OK(w, map[string]string{"id": id, "status": "deleting"})
}
