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
	a.Every(ctx, "rooms.sweep", 15*time.Second, s.sweepRooms)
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

// sweepRooms ends rooms whose "no moderator" countdown has run out.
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
	return nil
}

// expireMessageRequests removes requests (waiting or declined) after 14 days,
// so the sender may ask again and never learns which it was.
func (s *svc) expireMessageRequests(ctx context.Context) error {
	_, err := s.app.DB.Exec(ctx, `delete from conversations where status in ('request','declined') and created_at < now() - make_interval(days => $1)`,
		s.app.Cfg.Limits.MessageRequestTTLDays)
	return err
}

// trimActivity keeps 90 days of Activity.
func (s *svc) trimActivity(ctx context.Context) error {
	_, err := s.app.DB.Exec(ctx, `delete from activity where created_at < now() - make_interval(days => $1)`, s.app.Cfg.Limits.ActivityDays)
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

// offerLeadership hands a club to its longest-serving admin when the leader has
// been inactive for 60 days (K5). Both people are told. Admins who already lead
// as many clubs as their plan allows are skipped.
func (s *svc) offerLeadership(ctx context.Context) error {
	ids, err := stringIDs(ctx, s.app.DB, `select id from clubs where status = 'active' and leader_active_at < now() - make_interval(days => $1)`, leaderInactiveDays)
	if err != nil {
		return err
	}
	for _, id := range ids {
		var name, from, to string
		err := s.app.Tx(ctx, func(tx pgx.Tx) error {
			err := tx.QueryRow(ctx, `select name, leader_id from clubs where id = $1 and status = 'active'
				and leader_active_at < now() - make_interval(days => $2) for update`, id, leaderInactiveDays).Scan(&name, &from)
			if core.IsNoRows(err) {
				return nil
			}
			if err != nil {
				return err
			}
			admins, err := stringIDs(ctx, tx, `select m.user_id from club_members m join users u on u.id = m.user_id
				where m.club_id = $1 and m.status = 'member' and m.role = 'admin' and u.status = 'active' order by m.joined_at, m.user_id`, id)
			if err != nil {
				return err
			}
			for _, admin := range admins {
				_, _, reached, err := s.ledLimit(ctx, tx, admin)
				if err != nil {
					return err
				}
				if reached {
					continue
				}
				if err := s.moveLeadership(ctx, tx, id, from, admin); err != nil {
					return err
				}
				to = admin
				return audit(ctx, tx, "", "club.transfer.inactive", "club", id, map[string]any{"from": from, "to": admin})
			}
			return nil
		})
		if err != nil {
			return err
		}
		if to == "" {
			continue
		}
		target := &core.Target{Type: "club", ID: id}
		s.app.Notify(ctx, core.Notice{UserID: to, Kind: "club_role", Target: target,
			Text:   "You're now the leader of " + name + " because its leader has been away for a while.",
			TextHI: "अब आप " + name + " के लीडर हैं, क्योंकि इसके लीडर काफ़ी समय से सक्रिय नहीं थे।"})
		s.app.Notify(ctx, core.Notice{UserID: from, Kind: "club_role", Target: target,
			Text:   "Leadership of " + name + " passed to an admin because you were away.",
			TextHI: "आप सक्रिय नहीं थे, इसलिए " + name + " की लीडरशिप एक एडमिन को दे दी गई।"})
	}
	return nil
}
