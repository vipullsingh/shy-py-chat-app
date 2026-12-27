package account

import (
	"context"
	"log/slog"

	"github.com/jackc/pgx/v5"
)

// eraseBatch bounds how many accounts one sweep erases, so a sweep stays short.
const eraseBatch = 50

// sweep is the periodic housekeeping job: it switches off "Available to talk"
// for people who went idle, erases accounts whose deletion window has passed,
// and clears expired sign-in codes and old visits. Everything is driven by
// timestamps in the database, so a restart loses nothing.
func (s *svc) sweep(ctx context.Context) error {
	db := s.app.DB
	if _, err := db.Exec(ctx, `update users set available_until = null where available_until <= now()`); err != nil {
		return err
	}
	rows, err := db.Query(ctx, `select id::text from users where delete_scheduled_for <= now() and status <> 'deleted' order by delete_scheduled_for limit $1`, eraseBatch)
	if err != nil {
		return err
	}
	ids, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return err
	}
	for _, id := range ids {
		if err := s.erase(ctx, id); err != nil {
			slog.Error("erase account", "user", id, "err", err)
		}
	}
	if err := s.expireExports(ctx); err != nil {
		return err
	}
	if _, err := db.Exec(ctx, `delete from retained_records where purge_after <= now()`); err != nil {
		return err
	}
	if _, err := db.Exec(ctx, `delete from otp_requests where created_at < now() - interval '1 day'`); err != nil {
		return err
	}
	if _, err := db.Exec(ctx, `delete from otp_locks where locked_until < now() - interval '1 day'`); err != nil {
		return err
	}
	_, err = db.Exec(ctx, `delete from visits where last_at < now() - make_interval(days => $1)`, s.app.Cfg.Limits.VisitorsDays)
	return err
}

// erase removes a user's personal data once the deletion window has passed.
// The users row stays, anonymised with status 'deleted', so calls, ratings,
// the coin ledger, reports, restrictions and the audit log keep their
// references (law and open safety cases need them). Content under an open
// report is kept until that case closes; everything else personal goes.
// Registration details are held for Limits.RetentionDays in retained_records.
// A banned account keeps its sign-in identity so the ban cannot be escaped by
// deleting and signing up again.
func (s *svc) erase(ctx context.Context, id string) error {
	var keys, archives []string
	err := s.app.Tx(ctx, func(tx pgx.Tx) error {
		var status string
		err := tx.QueryRow(ctx, `select status from users where id=$1 and delete_scheduled_for <= now() and status <> 'deleted' for update`, id).Scan(&status)
		if err == pgx.ErrNoRows {
			return nil // cancelled in the meantime
		}
		if err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `select key from uploads where user_id=$1`, id)
		if err != nil {
			return err
		}
		if keys, err = pgx.CollectRows(rows, pgx.RowTo[string]); err != nil {
			return err
		}
		if rows, err = tx.Query(ctx, `delete from exports where user_id=$1 returning key`, id); err != nil {
			return err
		}
		if archives, err = pgx.CollectRows(rows, pgx.RowTo[string]); err != nil {
			return err
		}
		// Registration details and the devices used are kept for the legal
		// retention period, apart from the account, then purged by the sweep.
		if _, err := tx.Exec(ctx, `insert into retained_records(user_id, identities, devices, registered_at, purge_after)
			select u.id,
				coalesce((select jsonb_agg(jsonb_build_object('kind', i.kind, 'value', i.value, 'createdAt', i.created_at)) from identities i where i.user_id = u.id), '[]'),
				coalesce((select jsonb_agg(jsonb_build_object('platform', d.platform, 'model', d.model, 'appVersion', d.app_version, 'lastSeenAt', d.last_seen_at)) from devices d where d.user_id = u.id), '[]'),
				u.created_at, now() + make_interval(days => $2)
			from users u where u.id = $1`, id, s.app.Cfg.Limits.RetentionDays); err != nil {
			return err
		}
		steps := []string{
			`update users set nickname = 'Deleted user', avatar_kind = 'illustration', avatar_key = null, avatar_url = null,
				avatar_status = 'ok', birth_date = null, gender = 'na', state = null, bio = '', languages = '[]', interests = '{}',
				wishlist = '{}', avatar_shape = null, profile_color = null, status = 'deleted', available_until = null,
				nickname_changed_at = null, delete_scheduled_for = null, perm_notifications = false, perm_microphone = false,
				coin_monthly_limit = null, updated_at = now() where id = $1`,
			`delete from sessions where user_id = $1`,
			`delete from devices where user_id = $1`,
			`delete from photos where user_id = $1`,
			`delete from uploads where user_id = $1`,
			`delete from user_settings where user_id = $1`,
			`delete from faves where user_id = $1 or fave_id = $1`,
			`delete from visits where user_id = $1 or visitor_id = $1`,
			`delete from blocks where user_id = $1 or blocked_id = $1`,
			`delete from carousel_skips where user_id = $1 or skipped_id = $1`,
			`delete from search_recent where user_id = $1`,
			`delete from usage_counters where user_id = $1`,
			`delete from activity where user_id = $1`,
			`delete from analytics_events where user_id = $1`,
			`update talk_requests set status = 'cancelled', closed_at = now() where status = 'waiting' and (from_id = $1 or to_id = $1)`,
			`update topics t set status = 'deleted', body = case when exists(select 1 from reports r
				where r.target_type = 'topic' and r.target_id = t.id::text and r.status = 'open') then t.body else '' end where t.author_id = $1`,
			`update comments c set status = 'removed', body = case when exists(select 1 from reports r
				where r.target_type = 'comment' and r.target_id = c.id::text and r.status = 'open') then c.body else '' end where c.author_id = $1`,
			`update messages m set status = 'deleted', body = null, media_url = null where m.sender_id = $1
				and not exists(select 1 from reports r where r.target_type = 'message' and r.target_id = m.id::text and r.status = 'open')`,
			`update club_messages m set status = 'removed', body = null, media_url = null where m.author_id = $1
				and not exists(select 1 from reports r where r.target_type = 'club_message' and r.target_id = m.id::text and r.status = 'open')`,
			`with gone as (delete from club_members where user_id = $1 and role <> 'leader' returning club_id, status)
				update clubs c set member_count = greatest(c.member_count - 1, 0) from gone where gone.club_id = c.id and gone.status = 'member'`,
		}
		if status != "banned" {
			steps = append(steps, `delete from identities where user_id = $1`)
		}
		for _, sql := range steps {
			if _, err := tx.Exec(ctx, sql, id); err != nil {
				return err
			}
		}
		_, err = tx.Exec(ctx, `insert into audit_log(action, target_type, target_id) values('account_erased', 'user', $1::text)`, id)
		return err
	})
	if err != nil {
		return err
	}
	s.removeMedia(keys)
	s.removeExports(archives)
	s.app.Hub.Kick(id)
	return nil
}
