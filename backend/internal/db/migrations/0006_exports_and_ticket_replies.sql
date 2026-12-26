-- Data export archives (P9 "download my data"). The file lives under
-- DATA_DIR/exports/<key>.zip and is reachable only through its unguessable key.
create table exports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  ticket text not null,
  key text not null unique,
  status text not null default 'queued',          -- queued | ready | failed | expired
  size bigint not null default 0,
  created_at timestamptz not null default now(),
  ready_at timestamptz,
  expires_at timestamptz
);
create index exports_user_idx on exports (user_id, created_at desc);

-- Tickets get a deadline and a staff reply (grievances: 7 days under the IT Rules).
alter table tickets add column due_at timestamptz;
alter table tickets add column reply text;
alter table tickets add column replied_at timestamptz;
alter table tickets add column replied_by uuid references users(id) on delete set null;
update tickets set due_at = created_at + interval '7 days' where kind = 'grievance';
create index tickets_open_idx on tickets (status, due_at);
