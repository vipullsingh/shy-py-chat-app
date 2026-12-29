package core

import (
	"context"
	"log/slog"
	"reflect"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/config"
)

// Live configuration: the limits and prices in force. They start as what the
// process was given (compiled defaults, then LIMITS_JSON) and are overlaid with
// what an admin stored from the console (tables config_overrides and
// config_prices). ReloadConfig rebuilds them; it runs at start-up, right after
// an admin saves a change, and every minute, so a change needs no restart and
// reaches every node. Readers get a snapshot through an atomic pointer.
type liveConfig struct {
	limits config.Limits
	prices config.Prices
}

// Limits returns the limits in force now. Read it once per request when a
// handler uses several, so they all come from the same snapshot.
func (a *App) Limits() config.Limits { return a.live.Load().limits }

// Prices returns the price lists in force now. The slices are shared: do not change them.
func (a *App) Prices() config.Prices { return a.live.Load().prices }

// StoredLimits reads the limits an admin stored (table config_overrides).
func StoredLimits(ctx context.Context, db *pgxpool.Pool) (map[string]float64, error) {
	rows, err := db.Query(ctx, `select key, value from config_overrides`)
	if err != nil {
		return nil, err
	}
	out := map[string]float64{}
	var key string
	var value float64
	_, err = pgx.ForEachRow(rows, []any{&key, &value}, func() error {
		out[key] = value
		return nil
	})
	return out, err
}

// StoredPrices reads the price lists an admin stored (table config_prices), as JSON by key.
func StoredPrices(ctx context.Context, db *pgxpool.Pool) (map[string][]byte, error) {
	rows, err := db.Query(ctx, `select key, value from config_prices`)
	if err != nil {
		return nil, err
	}
	out := map[string][]byte{}
	var key string
	var value []byte
	_, err = pgx.ForEachRow(rows, []any{&key, &value}, func() error {
		out[key] = append([]byte(nil), value...)
		return nil
	})
	return out, err
}

// ReloadConfig lays the stored limits and prices over the start-up values and
// puts the result in force. A stored entry that no longer names a limit or a
// price list, or is out of range, is skipped with a warning: an old row must
// not stop the server. When the database cannot be read nothing changes.
func (a *App) ReloadConfig(ctx context.Context) error {
	limits, err := StoredLimits(ctx, a.DB)
	if err != nil {
		return err
	}
	prices, err := StoredPrices(ctx, a.DB)
	if err != nil {
		return err
	}
	a.cfgMu.Lock()
	defer a.cfgMu.Unlock()
	next := &liveConfig{limits: a.Cfg.Limits, prices: a.Cfg.Prices}
	for key, value := range limits {
		if err := next.limits.Apply(map[string]float64{key: value}); err != nil {
			slog.Warn("stored limit skipped", "key", key, "err", err)
		}
	}
	for key, raw := range prices {
		if err := next.prices.Set(key, raw); err != nil {
			slog.Warn("stored price list skipped", "key", key, "err", err)
		}
	}
	if cur := a.live.Load(); cur.limits != next.limits || !reflect.DeepEqual(cur.prices, next.prices) {
		slog.Info("configuration changed", "storedLimits", len(limits), "storedPriceLists", len(prices))
	}
	a.live.Store(next)
	return nil
}

// EditLimits changes limits in place, for tests. The change is made to the
// start-up values too, so a later ReloadConfig keeps it.
func (a *App) EditLimits(fn func(*config.Limits)) {
	a.cfgMu.Lock()
	defer a.cfgMu.Unlock()
	fn(&a.Cfg.Limits)
	next := *a.live.Load()
	fn(&next.limits)
	a.live.Store(&next)
}
