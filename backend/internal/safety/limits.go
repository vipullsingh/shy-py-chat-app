package safety

import (
	"encoding/json"
	"net/http"

	"github.com/jackc/pgx/v5"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/config"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// Limits and prices in the console (admin only). An admin can store a
// different value for any limit or price list. A stored change is put in force
// at once on this server (core.App.ReloadConfig) and within a minute on any
// other; nothing needs a restart.

type limitView struct {
	Key     string   `json:"key"`
	Value   float64  `json:"value"`   // what this server is running with
	Default float64  `json:"default"` // what the server started with (compiled default, then LIMITS_JSON)
	Stored  *float64 `json:"stored"`  // what an admin stored, null when nothing is stored
}

func (s *service) limitViews(r *http.Request) (map[string]any, error) {
	stored, err := core.StoredLimits(r.Context(), s.app.DB)
	if err != nil {
		return nil, err
	}
	running, defaults := s.app.Limits().Values(), s.app.Cfg.Limits.Values()
	items := make([]limitView, 0, len(running))
	for _, key := range config.LimitKeys() {
		v := limitView{Key: key, Value: running[key], Default: defaults[key]}
		if st, ok := stored[key]; ok {
			v.Stored = &st
		}
		items = append(items, v)
	}
	return map[string]any{"items": items}, nil
}

func (s *service) adminLimits(w http.ResponseWriter, r *http.Request) error {
	out, err := s.limitViews(r)
	if err != nil {
		return err
	}
	return httpx.OK(w, out)
}

// adminSetLimits stores or clears limits: {limits: {key: number | null}}.
// null removes the stored value, so the limit falls back to its default.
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
	if err := s.app.ReloadConfig(ctx); err != nil {
		return err
	}
	return s.adminLimits(w, r)
}

// ---------- prices ----------

type priceView struct {
	Key     string `json:"key"`
	Value   any    `json:"value"`   // the list in force
	Default any    `json:"default"` // the compiled list
	Stored  bool   `json:"stored"`  // an admin stored this list
}

func (s *service) adminPrices(w http.ResponseWriter, r *http.Request) error {
	stored, err := core.StoredPrices(r.Context(), s.app.DB)
	if err != nil {
		return err
	}
	running, defaults := s.app.Prices(), s.app.Cfg.Prices
	items := make([]priceView, 0, len(config.PriceKeys()))
	for _, key := range config.PriceKeys() {
		_, ok := stored[key]
		items = append(items, priceView{Key: key, Value: running.Get(key), Default: defaults.Get(key), Stored: ok})
	}
	return httpx.OK(w, map[string]any{"items": items})
}

// adminSetPrices stores or clears price lists: {prices: {key: [rows] | null}}.
// Each list is replaced whole; null puts the compiled list back. Past
// purchases are not touched: the ledger keeps what was paid.
func (s *service) adminSetPrices(w http.ResponseWriter, r *http.Request) error {
	ctx, admin := r.Context(), httpx.UserID(r.Context())
	var in struct {
		Prices map[string]json.RawMessage `json:"prices"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if len(in.Prices) == 0 {
		return httpx.Validation("prices", "Send at least one price list.")
	}
	clear := func(raw json.RawMessage) bool { return string(raw) == "null" }
	var check config.Prices
	for key, raw := range in.Prices {
		if clear(raw) {
			if !isPriceKey(key) {
				return httpx.Validation("prices", "unknown price list "+key)
			}
			continue
		}
		if err := check.Set(key, raw); err != nil {
			return httpx.Validation("prices", err.Error())
		}
	}
	err := s.app.Tx(ctx, func(tx pgx.Tx) error {
		for key, raw := range in.Prices {
			var err error
			if clear(raw) {
				_, err = tx.Exec(ctx, `delete from config_prices where key = $1`, key)
			} else {
				_, err = tx.Exec(ctx, `insert into config_prices(key, value, updated_by) values($1,$2::jsonb,$3)
					on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`, key, string(raw), admin)
			}
			if err != nil {
				return err
			}
		}
		data, _ := json.Marshal(in.Prices)
		return s.audit(ctx, tx, admin, "prices.set", "config", "prices", map[string]any{"prices": json.RawMessage(data)})
	})
	if err != nil {
		return err
	}
	if err := s.app.ReloadConfig(ctx); err != nil {
		return err
	}
	return s.adminPrices(w, r)
}

func isPriceKey(key string) bool {
	for _, k := range config.PriceKeys() {
		if k == key {
			return true
		}
	}
	return false
}
