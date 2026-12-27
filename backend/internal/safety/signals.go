package safety

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/jackc/pgx/v5"
)

// Behaviour signals (PRD §10): many very short calls, most talk requests
// declined, and the same message pasted into many chats. A person who crosses
// a threshold gets one system report in the moderators' queue. That is all the
// job does: nobody is restricted automatically. While the report is open the
// feed ranks the person's topics lower (see talk/feed.go), which is the
// "reduced reach"; a moderator dismissing the report lifts it.
//
// The report carries counts only, never message text.

// signalBatch bounds how many reports one run files.
const signalBatch = 100

type behaviour struct {
	UserID        string
	Calls, Short  int
	Asked, Turned int
	Pasted        int
}

func (s *service) detectBehaviour(ctx context.Context) error {
	lim := s.app.Cfg.Limits
	rows, err := s.app.DB.Query(ctx, `
		with calls_by as (
			select p.uid, count(*) as calls,
				count(*) filter (where c.ended_at - c.connected_at < make_interval(secs => $2)) as short
			from calls c cross join lateral (values (c.user_a), (c.user_b)) p(uid)
			where c.status = 'ended' and c.connected_at is not null and c.created_at > now() - make_interval(days => $1)
			group by p.uid),
		asked_by as (
			select from_id as uid, count(*) as asked, count(*) filter (where status = 'declined') as turned
			from talk_requests where status in ('accepted', 'declined') and created_at > now() - make_interval(days => $1)
			group by from_id),
		pasted_by as (
			select uid, max(chats) as pasted from (
				select sender_id as uid, count(distinct conversation_id) as chats
				from messages where sender_id is not null and body is not null and char_length(body) >= $3
					and created_at > now() - make_interval(days => $1)
				group by sender_id, md5(lower(btrim(body)))) x
			group by uid)
		select u.id::text, coalesce(cb.calls, 0), coalesce(cb.short, 0), coalesce(ab.asked, 0), coalesce(ab.turned, 0), coalesce(pb.pasted, 0)
		from users u
		left join calls_by cb on cb.uid = u.id
		left join asked_by ab on ab.uid = u.id
		left join pasted_by pb on pb.uid = u.id
		where u.status = 'active' and u.role = 'user'
		  and ((cb.calls >= $4 and cb.short * 100 >= cb.calls * $5)
		    or (ab.asked >= $6 and ab.turned * 100 >= ab.asked * $7)
		    or pb.pasted >= $8)
		  -- one open report at a time, and not again until the window after the last one has passed
		  and not exists(select 1 from reports r where r.reporter_id is null and r.target_user_id = u.id
		    and r.evidence->>'kind' = 'behaviour' and (r.status = 'open' or r.created_at > now() - make_interval(days => $1)))
		order by u.id limit $9`,
		lim.SignalDays, lim.SignalShortCallSec, lim.SignalPasteMinChars, lim.SignalCallsMin, lim.SignalShortPct,
		lim.SignalRequestsMin, lim.SignalDeclinedPct, lim.SignalPastedChats, signalBatch)
	if err != nil {
		return err
	}
	found, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (behaviour, error) {
		var b behaviour
		return b, row.Scan(&b.UserID, &b.Calls, &b.Short, &b.Asked, &b.Turned, &b.Pasted)
	})
	if err != nil {
		return err
	}
	for _, b := range found {
		evidence, _ := json.Marshal(map[string]any{"kind": "behaviour", "days": lim.SignalDays, "calls": b.Calls, "shortCalls": b.Short,
			"requests": b.Asked, "declined": b.Turned, "pastedChats": b.Pasted})
		details := fmt.Sprintf("Behaviour signals over %d days: %d of %d calls were very short; %d of %d talk requests were declined; one message was sent to %d chats.",
			lim.SignalDays, b.Short, b.Calls, b.Turned, b.Asked, b.Pasted)
		if _, err := s.app.DB.Exec(ctx, `insert into reports(reporter_id, target_type, target_id, target_user_id, reason, details, evidence, priority)
			values(null, 'profile', $1::text, $1::uuid, 'other', $2, $3, 3)`, b.UserID, details, evidence); err != nil {
			return err
		}
	}
	return nil
}
