package safety

import (
	"encoding/json"
	"net/http"

	"github.com/jackc/pgx/v5"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/config"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// Limits in the console (admin only). An admin can store a different value
// for any limit; the server reads limits once at start-up, so a stored change
// applies from the next restart. The page shows both, so nobody mistakes a
// stored value for a live one.

type limitView struct {
	Key     string   `json:"key"`
	Value   float64  `json:"value"`   // what this server is running with
	Default float64  `json:"default"` // compiled default
	Stored  *float64 `json:"stored"`  // what an admin stored, null when nothing is stored
	Pending bool     `json:"pending"` // stored differs from running: waits for a restart
}

func (s *service) limitViews(r *http.Request) (map[string]any, error) {
	stored, err := core.StoredLimits(r.Context(), s.app.DB)
	if err != nil {
		return nil, err
	}
	running, defaults := s.app.Cfg.Limits.Values(), config.DefaultLimits().Values()
	items := make([]limitView, 0, len(running))
	pending := 0
	for _, key := range config.LimitKeys() {
		v := limitView{Key: key, Value: running[key], Default: defaults[key]}
		if st, ok := stored[key]; ok {
			v.Stored = &st
			v.Pending = st != v.Value
		}
		if v.Pending {
			pending++
		}
		items = append(items, v)
	}
	return map[string]any{"items": items, "pending": pending}, nil
}

func (s *service) adminLimits(w http.ResponseWriter, r *http.Request) error {
	out, err := s.limitViews(r)
	if err != nil {
		return err
	}
	return httpx.OK(w, out)
}

// adminSetLimits stores or clears limits: {limits: {key: number | null}}.
// null removes the stored value, so the limit falls back at the next restart.
func (s *service) adminSetLimits(w http.ResponseWriter, r *http.Request) error {
	ctx, admin := r.Context(), httpx.UserID(r.Context())
	var in struct {
		Limits map[string]*float64 `json:"limits"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if len(in.Limits) == 0 {
		return httpx.Validation("limits", "Send at least one limit.")
	}
	for key, value := range in.Limits {
		v := 0.0
		if value != nil {
			v = *value
		}
		if err := config.CheckLimit(key, v); err != nil {
			return httpx.Validation("limits", err.Error())
		}
	}
	err := s.app.Tx(ctx, func(tx pgx.Tx) error {
		for key, value := range in.Limits {
			var err error
			if value == nil {
				_, err = tx.Exec(ctx, `delete from config_overrides where key = $1`, key)
			} else {
				_, err = tx.Exec(ctx, `insert into config_overrides(key, value, updated_by) values($1,$2,$3)
					on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`, key, *value, admin)
			}
			if err != nil {
				return err
			}
		}
		data, _ := json.Marshal(in.Limits)
		return s.audit(ctx, tx, admin, "limits.set", "config", "limits", map[string]any{"limits": json.RawMessage(data)})
	})
	if err != nil {
		return err
	}
	return s.adminLimits(w, r)
}
