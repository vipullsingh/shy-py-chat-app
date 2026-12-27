package safety

import (
	"net/http"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// Photo review (O6, P3). A photo the automated check could not clear is stored
// "in_review": other people do not see it and it cannot be sent in a chat. A
// moderator approves or rejects it here. Without this queue a held photo would
// stay hidden for good.

// photoReasons are the rejection reasons the app can explain (docs/api.md).
var photoReasons = []string{"nudity", "minor", "violence", "other"}

type reviewPhoto struct {
	ID        string    `json:"id"`
	UserID    string    `json:"userId"`
	Nickname  string    `json:"nickname"`
	Purpose   string    `json:"purpose"` // avatar | photo | cover | chat
	URL       string    `json:"url"`
	CreatedAt time.Time `json:"createdAt"`
}

func (s *service) adminPhotos(w http.ResponseWriter, r *http.Request) error {
	offset, limit := httpx.Page(r)
	rows, err := s.app.DB.Query(r.Context(), `select up.id, up.user_id, u.nickname, up.purpose, up.url, up.created_at
		from uploads up join users u on u.id = up.user_id
		where up.status = 'in_review' order by up.created_at, up.id offset $1 limit $2`, offset, limit+1)
	if err != nil {
		return err
	}
	items, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (reviewPhoto, error) {
		var p reviewPhoto
		return p, row.Scan(&p.ID, &p.UserID, &p.Nickname, &p.Purpose, &p.URL, &p.CreatedAt)
	})
	if err != nil {
		return err
	}
	next := ""
	if len(items) > limit {
		items, next = items[:limit], httpx.NextOffset(offset, limit, limit)
	}
	var waiting int
	if err := s.app.DB.QueryRow(r.Context(), `select count(*) from uploads where status = 'in_review'`).Scan(&waiting); err != nil {
		return err
	}
	return httpx.OK(w, map[string]any{"items": httpx.NewList(items, "").Items, "nextCursor": nullable(next), "waiting": waiting})
}

// adminDecidePhoto approves or rejects a held photo and carries the decision
// to wherever the photo is used: a profile photo, a profile picture or a club cover.
func (s *service) adminDecidePhoto(w http.ResponseWriter, r *http.Request) error {
	ctx, mod := r.Context(), httpx.UserID(r.Context())
	id, err := core.PathID(r, "id")
	if err != nil {
		return err
	}
	var in struct {
		Decision string `json:"decision"`
		Reason   string `json:"reason"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if in.Decision != "approve" && in.Decision != "reject" {
		return httpx.Validation("decision", "Approve or reject.")
	}
	if in.Decision == "reject" && !slices.Contains(photoReasons, in.Reason) {
		return httpx.Validation("reason", "Choose why this photo is rejected.")
	}
	status := "ok"
	if in.Decision == "reject" {
		status = "rejected"
	}
	var owner, url, purpose string
	err = s.app.Tx(ctx, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `update uploads set status = $2 where id = $1 and status = 'in_review' returning user_id, url, purpose`, id, status).
			Scan(&owner, &url, &purpose)
		if core.IsNoRows(err) {
			return httpx.Conflict("already_decided", "This photo was already reviewed.")
		}
		if err != nil {
			return err
		}
		var reason *string
		if status == "rejected" {
			reason = &in.Reason
		}
		if _, err := tx.Exec(ctx, `update photos set status = $3, reason = $4 where user_id = $1 and url = $2 and status = 'in_review'`, owner, url, status, reason); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `update users set avatar_status = $3 where id = $1 and avatar_url = $2 and avatar_status = 'in_review'`, owner, url, status); err != nil {
			return err
		}
		if status == "rejected" {
			// A club cover is shown while in review; a rejected one comes off.
			if _, err := tx.Exec(ctx, `update clubs set cover_url = null where cover_url = $1`, url); err != nil {
				return err
			}
		}
		return s.audit(ctx, tx, mod, "photo."+in.Decision, "upload", id, map[string]any{"userId": owner, "purpose": purpose, "reason": in.Reason})
	})
	if err != nil {
		return err
	}
	lang := s.app.UserLanguage(ctx, owner)
	text := [2]string{"Your photo was checked and is now visible.", "आपकी फ़ोटो जाँच ली गई है और अब दिख रही है।"}
	sticky := false
	if status == "rejected" {
		text = [2]string{"A photo you uploaded was removed because it breaks our community rules.", "आपकी अपलोड की हुई एक फ़ोटो हटा दी गई, क्योंकि वह हमारे समुदाय के नियमों के ख़िलाफ़ है।"}
		sticky = true
	}
	s.app.Notify(ctx, core.Notice{UserID: owner, Kind: "moderation", Text: pick(lang, text), Target: &core.Target{Type: "user", ID: owner}, Sticky: sticky, NoPush: status == "ok"})
	return httpx.OK(w, map[string]string{"id": id, "status": status})
}
