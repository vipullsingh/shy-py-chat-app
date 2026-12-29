-- What must outlive an erased account. When an account is erased, its sign-in
-- identities, the dates it was opened and erased, and the devices it used are
-- kept here for Limits.RetentionDays (one year), then removed for good. Nothing
-- in the API reads this table: it exists only to answer a lawful request.
-- The row is not linked to sign-in, so the same phone or email can register again.
create table retained_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,                   -- the erased users row (anonymised, kept for references)
  identities jsonb not null default '[]',  -- [{kind, value, createdAt}]
  devices jsonb not null default '[]',     -- [{platform, model, appVersion, lastSeenAt}] (no push token)
  registered_at timestamptz not null,
  erased_at timestamptz not null default now(),
  purge_after timestamptz not null
);
create index retained_records_purge_idx on retained_records (purge_after);
