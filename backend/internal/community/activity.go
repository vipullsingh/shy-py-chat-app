package community

import (
	"net/http"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

func (s *svc) activityRoutes() {
	s.app.Route("GET /v1/activity", s.listActivity)
	s.app.Route("POST /v1/activity/read", s.readActivity)
}

// listActivity returns the last 90 days, newest first; the app groups by createdAt (Today, This week, Earlier).
func (s *svc) listActivity(w http.ResponseWriter, r *http.Request) error {
	ctx, uid := r.Context(), me(r)
	offset, limit := httpx.Page(r)
	rows, err := s.app.DB.Query(ctx, `select id, kind, actor_ids::text[], actor_count, body, target_type, target_id, read, sticky, created_at
		from activity where user_id = $1 and created_at > now() - make_interval(days => $2) and ($3 = '' or kind = $3)
		order by created_at desc, id limit $4 offset $5`, uid, s.app.Cfg.Limits.ActivityDays, r.URL.Query().Get("kind"), limit, offset)
	if err != nil {
		return err
	}
	defer rows.Close()
	items := []core.Activity{}
	var actorIDs [][]string
	var all []string
	for rows.Next() {
		var a core.Activity
		var actors []string
		var targetType, targetID *string
		if err := rows.Scan(&a.ID, &a.Kind, &actors, &a.ActorCount, &a.Text, &targetType, &targetID, &a.Read, &a.Sticky, &a.CreatedAt); err != nil {
			return err
		}
		if targetType != nil && targetID != nil {
			a.Target = &core.Target{Type: *targetType, ID: *targetID}
		}
		a.Actors = []core.UserBrief{}
		items = append(items, a)
		actorIDs = append(actorIDs, actors)
		all = append(all, actors...)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	rows.Close()
	briefs, err := s.app.Briefs(ctx, s.app.DB, all)
	if err != nil {
		return err
	}
	for i := range items {
		for _, id := range actorIDs[i] {
			if b, ok := briefs[id]; ok {
				items[i].Actors = append(items[i].Actors, b)
			}
		}
	}
	return httpx.OK(w, httpx.NewList(items, httpx.NextOffset(offset, limit, len(items))))
}

// readActivity marks items read. Without ids it marks everything except sticky
// moderation notices: those are only marked when opened, i.e. passed by id (M3).
func (s *svc) readActivity(w http.ResponseWriter, r *http.Request) error {
	ctx, uid := r.Context(), me(r)
	var in struct {
		IDs *[]string `json:"ids"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	var err error
	if in.IDs == nil {
		_, err = s.app.DB.Exec(ctx, `update activity set read = true where user_id = $1 and not read and not sticky`, uid)
	} else {
		for _, id := range *in.IDs {
			if !core.IsUUID(id) {
				return httpx.Validation("ids", "Unknown item.")
			}
		}
		_, err = s.app.DB.Exec(ctx, `update activity set read = true where user_id = $1 and not read and id = any($2::uuid[])`, uid, *in.IDs)
	}
	if err != nil {
		return err
	}
	s.app.SendBadges(ctx, uid)
	return httpx.NoContent(w)
}
