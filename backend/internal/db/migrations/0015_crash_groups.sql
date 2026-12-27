-- Crashes the app reported (POST /v1/crashes), grouped by what failed and where.
-- No user id and no address is kept: a crash says what broke, not who it broke for.
create table crash_groups (
  fingerprint text primary key,
  message text not null,
  stack text not null default '',
  fatal boolean not null default false,
  platform text not null default '',
  app_version text not null default '',
  count bigint not null default 1,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now()
);
create index crash_groups_last_at on crash_groups(last_at desc);
