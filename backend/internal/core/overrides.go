package core

import (
	"context"
	"log/slog"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/config"
)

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

// ApplyStoredLimits lays the stored limits over cfg at start-up. A stored
// entry that no longer names a limit, or is out of range, is skipped with a
// warning: an old row must not stop the server from starting.
func ApplyStoredLimits(ctx context.Context, db *pgxpool.Pool, cfg *config.Config) error {
	stored, err := StoredLimits(ctx, db)
	if err != nil {
		return err
	}
	for key, value := range stored {
		if err := cfg.Limits.Apply(map[string]float64{key: value}); err != nil {
			slog.Warn("stored limit skipped", "key", key, "err", err)
		}
	}
	if len(stored) > 0 {
		slog.Info("stored limits applied", "count", len(stored))
	}
	return nil
}
