-- Price lists an admin changed from the console (config.Prices keys: promote,
-- plusPlans, coinPacks, spendLimits). Each value is the whole list as JSON.
-- Read at server start and on every reload, like config_overrides.
create table config_prices (
  key text primary key,
  value jsonb not null,
  updated_by uuid references users(id) on delete set null,
  updated_at timestamptz not null default now()
);
