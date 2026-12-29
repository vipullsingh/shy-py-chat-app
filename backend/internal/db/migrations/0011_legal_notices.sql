-- Legal notices (court and government orders). The IT Rules give 3 hours for
-- some orders, so each notice has its own deadline and shows in the moderator
-- console until someone records what was done. Entered by staff; the notice
-- text never goes to logs or analytics.
create table legal_notices (
  id uuid primary key default gen_random_uuid(),
  reference text not null,                 -- the authority's own reference number
  authority text not null,                 -- who issued it
  summary text not null,                   -- what it orders, in the staff member's words
  target_type text,                        -- topic | comment | message | club_message | photo | gift_note | user | club (optional)
  target_id text,
  received_at timestamptz not null default now(),
  due_at timestamptz not null,
  status text not null default 'open',     -- open | done
  action_taken text,
  created_by uuid references users(id) on delete set null,
  closed_by uuid references users(id) on delete set null,
  closed_at timestamptz,
  created_at timestamptz not null default now()
);
create index legal_notices_open_idx on legal_notices (due_at) where status = 'open';
