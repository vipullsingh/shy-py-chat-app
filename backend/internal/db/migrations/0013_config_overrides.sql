-- Limits an admin changed from the console (config.Limits keys). Read once at
-- server start, after the LIMITS_JSON environment variable.
create table config_overrides (
  key text primary key,
  value double precision not null,
  updated_by uuid references users(id) on delete set null,
  updated_at timestamptz not null default now()
);
