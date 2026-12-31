package community

import (
	"context"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
)

// startJobs registers the periodic work. Every in-memory timer in this package
// has a sweep here, so a restart loses nothing.
func (s *svc) startJobs(ctx context.Context) {
	a := s.app
	a.Every(ctx, "rooms.sweep", roomSweepEvery, s.sweepRooms)
	a.Every(ctx, "rooms.media", mediaCheckEvery, s.checkRooms)
	a.Every(ctx, "requests.expire", time.Hour, s.expireMessageRequests)
	a.Every(ctx, "activity.trim", 6*time.Hour, s.trimActivity)
	a.Every(ctx, "clubs.purge", time.Hour, s.purgeDeletedClubs)
	a.Every(ctx, "clubs.leaders", 6*time.Hour, s.offerLeadership)
	// Rooms whose countdown ran out while the server was down end right away.
	a.Go(func(ctx context.Context) {
		if err := s.sweepRooms(ctx); err != nil {
			slog.Error("job failed", "job", "rooms.sweep", "err", err)
		}
	})
}

// sweepRooms ends rooms whose "no moderator" countdown has run out, and rooms
// that have been open for RoomMaxSec, active or not. (A room that is inactive
// for too long is ended by checkRoomMedia, which first asks the media server.)
func (s *svc) sweepRooms(ctx context.Context) error {
	ids, err := stringIDs(ctx, s.app.DB, `select id from rooms where status = 'ending' and ends_at <= now()`)
	if err != nil {
		return err
	}
	for _, id := range ids {
		if err := s.endRoom(ctx, id, "no_moderator", true); err != nil {
			return err
		}
	}
	maxSec := s.app.Limits().RoomMaxSec
	if maxSec <= 0 {
		return nil
	}
	// Rooms past the limit end now. Rooms that reach it before the next sweep
	// get a timer, so they end when their countdown reaches zero.
	rows, err := s.app.DB.Query(ctx, `select id::text, extract(epoch from started_at + make_interval(secs => $1) - now())::float8 from rooms
		where status <> 'ended' and started_at <= now() - make_interval(secs => $1) + make_interval(secs => $2)`, float64(maxSec), roomSweepEvery.Seconds())
	if err != nil {
		return err
	}
	due := map[string]float64{}
	for rows.Next() {
		var id string
		var in float64
		if err := rows.Scan(&id, &in); err != nil {
			rows.Close()
			return err
		}
		due[id] = in
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for id, in := range due {
		if in > 0 {
			time.AfterFunc(time.Duration(in*float64(time.Second))+roomTimerSlack, func() {
				s.app.Go(func(ctx context.Context) {
					if err := s.endRoom(ctx, id, "max_duration", true); err != nil {
						slog.Error("end old room", "err", err)
					}
				})
			})
			continue
		}
		if err := s.endRoom(ctx, id, "max_duration", true); err != nil {
			return err
		}
	}
	return nil
}

// expireMessageRequests removes requests (waiting or declined) after 14 days,
// so the sender may ask again and never learns which it was.
func (s *svc) expireMessageRequests(ctx context.Context) error {
	_, err := s.app.DB.Exec(ctx, `delete from conversations where status in ('request','declined') and created_at < now() - make_interval(days => $1)`,
		s.app.Limits().MessageRequestTTLDays)
	return err
}

// trimActivity keeps 90 days of Activity.
func (s *svc) trimActivity(ctx context.Context) error {
	_, err := s.app.DB.Exec(ctx, `delete from activity where created_at < now() - make_interval(days => $1)`, s.app.Limits().ActivityDays)
	return err
}

// purgeDeletedClubs removes the content of clubs whose 7-day delete window has passed.
// The club row stays (status 'removed') so reports and audit entries keep their reference.
func (s *svc) purgeDeletedClubs(ctx context.Context) error {
	ids, err := stringIDs(ctx, s.app.DB, `select id from clubs where status = 'deleting' and delete_at <= now()`)
	if err != nil {
		return err
	}
	for _, id := range ids {
		err := s.app.Tx(ctx, func(tx pgx.Tx) error {
			for _, sql := range []string{
				`delete from club_messages where club_id = $1`,
				`delete from topics where club_id = $1`,
				`delete from rooms where club_id = $1`,
				`delete from club_members where club_id = $1`,
				`update clubs set status = 'removed', member_count = 0, description = '', cover_url = null, rules = '{}' where id = $1`,
			} {
				if _, err := tx.Exec(ctx, sql, id); err != nil {
					return err
				}
			}
			return audit(ctx, tx, "", "club.purge", "club", id, nil)
		})
		if err != nil {
			return err
		}
	}
	return nil
}

// offerLeadership offers a club to its longest-serving admin when the leader
// has been inactive for LeaderInactiveDays (K5). Nothing moves until that admin
// accepts (answerLeadershipOffer). An offer left unanswered for
// LeaderOfferDays, or declined, passes to the next admin. Admins who already
// lead as many clubs as their plan allows are skipped. A leader who comes back
// ends the offer.
func (s *svc) offerLeadership(ctx context.Context) error {
	lim := s.app.Limits()
	// The leader is active again: withdraw any offer and forget who declined.
	if _, err := s.app.DB.Exec(ctx, `update clubs set leader_offer_to = null, leader_offer_at = null, leader_offer_declined = '{}'
		where (leader_offer_to is not null or leader_offer_declined <> '{}') and leader_active_at >= now() - make_interval(days => $1)`, lim.LeaderInactiveDays); err != nil {
		return err
	}
	ids, err := stringIDs(ctx, s.app.DB, `select id from clubs where status = 'active' and leader_active_at < now() - make_interval(days => $1)
		and (leader_offer_to is null or leader_offer_at < now() - make_interval(days => $2))`, lim.LeaderInactiveDays, lim.LeaderOfferDays)
	if err != nil {
		return err
	}
	for _, id := range ids {
		var name, to string
		err := s.app.Tx(ctx, func(tx pgx.Tx) error {
			to = ""
			var from string
			var prev *string
			var declined []string
			err := tx.QueryRow(ctx, `select name, leader_id, leader_offer_to::text, leader_offer_declined::text[] from clubs where id = $1 and status = 'active'
				and leader_active_at < now() - make_interval(days => $2)
				and (leader_offer_to is null or leader_offer_at < now() - make_interval(days => $3)) for update`,
				id, lim.LeaderInactiveDays, lim.LeaderOfferDays).Scan(&name, &from, &prev, &declined)
			if core.IsNoRows(err) {
				return nil
			}
			if err != nil {
				return err
			}
			if prev != nil { // the last offer ran out unanswered
				declined = append(declined, *prev)
			}
			admins, err := stringIDs(ctx, tx, `select m.user_id from club_members m join users u on u.id = m.user_id
				where m.club_id = $1 and m.status = 'member' and m.role = 'admin' and u.status = 'active'
				  and not (m.user_id = any($2::uuid[])) order by m.joined_at, m.user_id`, id, declined)
			if err != nil {
				return err
			}
			for _, admin := range admins {
				_, _, reached, err := s.ledLimit(ctx, tx, admin)
				if err != nil {
					return err
				}
				if !reached {
					to = admin
					break
				}
			}
			var offerTo *string
			if to != "" {
				offerTo = &to
			}
			if _, err := tx.Exec(ctx, `update clubs set leader_offer_to = $2, leader_offer_at = case when $2::uuid is null then null else now() end,
				leader_offer_declined = $3::uuid[] where id = $1`, id, offerTo, declined); err != nil {
				return err
			}
			if to == "" {
				return nil
			}
			return audit(ctx, tx, "", "club.leadership.offered", "club", id, map[string]any{"from": from, "to": to})
		})
		if err != nil {
			return err
		}
		if to == "" {
			continue
		}
		s.app.Notify(ctx, core.Notice{UserID: to, Kind: "club_role", Target: &core.Target{Type: "club", ID: id},
			Text:   "The leader of " + name + " has been away for a while. Would you like to lead the club? Open it to answer.",
			TextHI: name + " के लीडर काफ़ी समय से सक्रिय नहीं हैं। क्या आप क्लब के लीडर बनना चाहेंगे? जवाब देने के लिए क्लब खोलें।"})
	}
	return nil
}
