-- ShyPy schema v1. One file per migration; never edit an applied migration, add a new one.

create table users (
  id uuid primary key default gen_random_uuid(),
  short_id text not null unique,
  nickname text not null default '',
  avatar_kind text not null default 'illustration',
  avatar_key text,
  avatar_url text,
  avatar_status text not null default 'ok',
  birth_date date,
  gender text not null default 'na',
  state text,
  bio text not null default '',
  languages jsonb not null default '[]',
  interests text[] not null default '{}',
  wishlist text[] not null default '{}',
  avatar_shape text,
  profile_color text,
  rating_avg numeric(3,2),
  rating_count int not null default 0,
  call_count int not null default 0,
  plan_tier text not null default 'free',
  plan_product text,
  plan_renews_at timestamptz,
  plan_status text not null default 'none',
  plan_coins_granted_at timestamptz,
  coins int not null default 0,
  coin_monthly_limit int,
  role text not null default 'user',              -- user | moderator | admin
  status text not null default 'active',          -- active | underage | break | banned | deleted
  onboarding_step text not null default 'age',    -- age | rules | profile | interests | permissions | done
  rules_version text,
  rules_accepted_at timestamptz,
  perm_notifications boolean not null default false,
  perm_microphone boolean not null default false,
  available_until timestamptz,
  last_seen_at timestamptz not null default now(),
  nickname_changed_at timestamptz,
  delete_scheduled_for timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index users_available_idx on users (available_until) where available_until is not null;
create index users_nickname_idx on users (lower(nickname) text_pattern_ops);

create table user_settings (
  user_id uuid primary key references users(id) on delete cascade,
  privacy jsonb not null default '{}',
  notifications jsonb not null default '{}',
  app jsonb not null default '{}'
);

create table identities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  kind text not null,                             -- phone | email | google | apple
  value text not null,
  verified boolean not null default true,
  created_at timestamptz not null default now(),
  unique (kind, value)
);
create index identities_user_idx on identities (user_id);

create table otp_requests (
  id uuid primary key default gen_random_uuid(),
  channel text not null,
  target text not null,
  code_hash text not null,
  attempts int not null default 0,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);
create index otp_target_idx on otp_requests (target, created_at desc);
create table otp_locks (target text primary key, wrong_attempts int not null default 0, locked_until timestamptz);

create table devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  platform text not null default '',
  push_token text,
  model text not null default '',
  app_version text not null default '',
  last_seen_at timestamptz not null default now()
);
create table sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  refresh_hash text not null unique,
  device_id uuid references devices(id) on delete set null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz not null default now(),
  revoked_at timestamptz
);
create index sessions_user_idx on sessions (user_id);

create table uploads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  purpose text not null,
  key text not null,
  url text not null,
  content_type text not null default '',
  size bigint not null default 0,
  status text not null default 'ok',              -- ok | in_review | rejected
  created_at timestamptz not null default now()
);
create table photos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  url text not null,
  status text not null default 'ok',
  reason text,
  position int not null default 0,
  created_at timestamptz not null default now()
);
create table consents (
  user_id uuid not null references users(id) on delete cascade,
  key text not null,
  granted boolean not null,
  at timestamptz not null default now(),
  primary key (user_id, key)
);
create table tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references users(id) on delete set null,
  kind text not null,                             -- grievance | contact
  subject text not null,
  body text not null,
  email text,
  ticket text not null unique,
  status text not null default 'open',
  created_at timestamptz not null default now()
);

create table faves (
  user_id uuid not null references users(id) on delete cascade,
  fave_id uuid not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, fave_id)
);
create index faves_fave_idx on faves (fave_id);
create table blocks (
  user_id uuid not null references users(id) on delete cascade,
  blocked_id uuid not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, blocked_id)
);
create index blocks_blocked_idx on blocks (blocked_id);
create table visits (
  visitor_id uuid not null references users(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  last_at timestamptz not null default now(),
  count int not null default 1,
  primary key (visitor_id, user_id)
);
create index visits_user_idx on visits (user_id, last_at desc);

create table usage_counters (
  user_id uuid not null references users(id) on delete cascade,
  key text not null,
  day date not null,
  count int not null default 0,
  primary key (user_id, key, day)
);

-- Clubs come before topics because a topic can target a club.
create table clubs (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text not null default '',
  cover_url text,
  language text not null default 'en',
  category text not null default 'other',
  access text not null default 'public',          -- public | request | private
  room_starters text not null default 'admins',   -- members | admins | leader
  rules text[] not null default '{}',
  slow_mode_sec int not null default 0,
  rooms_paused boolean not null default false,
  leader_id uuid not null references users(id),
  member_count int not null default 0,
  status text not null default 'active',          -- active | deleting | removed
  delete_at timestamptz,
  leader_active_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create table club_members (
  club_id uuid not null references clubs(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  role text not null default 'member',            -- leader | admin | member
  status text not null default 'member',          -- member | requested | invited | banned
  notif_muted boolean not null default false,
  muted_until timestamptz,
  ban_reason text,
  last_message_at timestamptz,
  joined_at timestamptz not null default now(),
  primary key (club_id, user_id)
);
create index club_members_user_idx on club_members (user_id, status);
create table club_messages (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references clubs(id) on delete cascade,
  author_id uuid references users(id) on delete set null,
  kind text not null default 'text',
  body text,
  media_url text,
  duration_sec int,
  reply_to uuid,
  status text not null default 'active',          -- active | removed
  created_at timestamptz not null default now()
);
create index club_messages_idx on club_messages (club_id, created_at desc);
create table club_message_reactions (
  message_id uuid not null references club_messages(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  emoji text not null,
  primary key (message_id, user_id)
);
create table rooms (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references clubs(id) on delete cascade,
  title text not null,
  status text not null default 'live',            -- live | ending | ended
  started_by uuid not null references users(id),
  started_at timestamptz not null default now(),
  ends_at timestamptz,
  ended_at timestamptz
);
create index rooms_club_idx on rooms (club_id, status);
create table room_people (
  room_id uuid not null references rooms(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  role text not null default 'listener',          -- speaker | listener
  moderator boolean not null default false,
  muted boolean not null default true,
  hand_raised boolean not null default false,
  invited boolean not null default false,
  removed boolean not null default false,
  present boolean not null default true,
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  primary key (room_id, user_id)
);

create table topics (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references users(id) on delete cascade,
  body text not null,
  language text not null,
  category text not null,
  audience text not null default 'everyone',      -- everyone | faves | club
  club_id uuid references clubs(id) on delete cascade,
  calls_allowed boolean not null default true,
  comments_allowed boolean not null default true,
  promoted_until timestamptz,
  promo_design text,
  status text not null default 'active',          -- active | closed | held | rejected | deleted
  reject_reason text,
  comment_count int not null default 0,
  like_count int not null default 0,
  wake_at timestamptz,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index topics_feed_idx on topics (status, created_at desc);
create index topics_author_idx on topics (author_id, created_at desc);
create index topics_club_idx on topics (club_id, created_at desc) where club_id is not null;
create table topic_likes (topic_id uuid not null references topics(id) on delete cascade, user_id uuid not null references users(id) on delete cascade, primary key (topic_id, user_id));
create table topic_hides (user_id uuid not null references users(id) on delete cascade, topic_id uuid not null references topics(id) on delete cascade, primary key (user_id, topic_id));
create table comments (
  id uuid primary key default gen_random_uuid(),
  topic_id uuid not null references topics(id) on delete cascade,
  author_id uuid references users(id) on delete set null,
  parent_id uuid references comments(id) on delete cascade,
  body text not null,
  status text not null default 'active',          -- active | removed
  like_count int not null default 0,
  created_at timestamptz not null default now()
);
create index comments_topic_idx on comments (topic_id, created_at);
create table comment_likes (comment_id uuid not null references comments(id) on delete cascade, user_id uuid not null references users(id) on delete cascade, primary key (comment_id, user_id));
create table search_recent (user_id uuid not null references users(id) on delete cascade, q text not null, at timestamptz not null default now(), primary key (user_id, q));

create table calls (
  id uuid primary key default gen_random_uuid(),
  type text not null default 'voice',
  user_a uuid not null references users(id),      -- requester / caller
  user_b uuid not null references users(id),      -- accepter / callee
  topic_id uuid references topics(id) on delete set null,
  topic_text text,
  status text not null default 'connecting',      -- connecting | active | ended
  room text not null,
  video boolean not null default false,
  first_call boolean not null default false,
  created_at timestamptz not null default now(),
  connected_at timestamptz,
  ended_at timestamptz,
  ended_by uuid,
  end_reason text
);
create index calls_a_idx on calls (user_a, created_at desc);
create index calls_b_idx on calls (user_b, created_at desc);
create index calls_live_idx on calls (status) where status <> 'ended';
create table call_hidden (call_id uuid not null references calls(id) on delete cascade, user_id uuid not null references users(id) on delete cascade, primary key (call_id, user_id));
create table talk_requests (
  id uuid primary key default gen_random_uuid(),
  from_id uuid not null references users(id) on delete cascade,
  to_id uuid not null references users(id) on delete cascade,
  topic_id uuid references topics(id) on delete set null,
  note text not null default '',
  source text not null default 'feed',
  status text not null default 'waiting',         -- waiting | accepted | declined | cancelled | expired (final states never change)
  call_id uuid references calls(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  closed_at timestamptz
);
create index talk_requests_to_idx on talk_requests (to_id, status, created_at desc);
create index talk_requests_from_idx on talk_requests (from_id, status, created_at desc);
create table ratings (
  call_id uuid not null references calls(id) on delete cascade,
  from_id uuid not null references users(id) on delete cascade,
  to_id uuid not null references users(id) on delete cascade,
  stars int not null check (stars between 1 and 5),
  tags text[] not null default '{}',
  weight numeric(3,2) not null default 1,
  created_at timestamptz not null default now(),
  primary key (call_id, from_id)
);
create index ratings_to_idx on ratings (to_id, created_at desc);
create table carousel_skips (user_id uuid not null references users(id) on delete cascade, skipped_id uuid not null references users(id) on delete cascade, at timestamptz not null default now(), primary key (user_id, skipped_id));

create table conversations (
  id uuid primary key default gen_random_uuid(),
  user_a uuid not null references users(id) on delete cascade,   -- user_a < user_b
  user_b uuid not null references users(id) on delete cascade,
  status text not null default 'request',         -- request | active | declined
  requested_by uuid not null,
  last_message_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_a, user_b)
);
create table conversation_state (
  conversation_id uuid not null references conversations(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  pinned boolean not null default false,
  muted boolean not null default false,
  unread int not null default 0,
  deleted_at timestamptz,
  cleared_at timestamptz,
  last_read_at timestamptz,
  primary key (conversation_id, user_id)
);
create index conversation_state_user_idx on conversation_state (user_id);
create table messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations(id) on delete cascade,
  sender_id uuid references users(id) on delete set null,
  kind text not null default 'text',
  body text,
  media_url text,
  duration_sec int,
  reply_to uuid,
  client_id text,
  status text not null default 'sent',            -- sent | delivered | read | deleted
  deleted_for uuid[] not null default '{}',
  unblurred boolean not null default false,
  created_at timestamptz not null default now()
);
create index messages_conv_idx on messages (conversation_id, created_at desc);
create unique index messages_client_idx on messages (conversation_id, sender_id, client_id) where client_id is not null;
create table message_reactions (message_id uuid not null references messages(id) on delete cascade, user_id uuid not null references users(id) on delete cascade, emoji text not null, primary key (message_id, user_id));

create table activity (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  kind text not null,
  actor_ids uuid[] not null default '{}',
  actor_count int not null default 0,
  body text not null default '',
  target_type text,
  target_id text,
  group_key text,
  read boolean not null default false,
  sticky boolean not null default false,
  created_at timestamptz not null default now()
);
create index activity_user_idx on activity (user_id, created_at desc);

create table user_gifts (
  id uuid primary key default gen_random_uuid(),
  to_id uuid not null references users(id) on delete cascade,
  from_id uuid references users(id) on delete set null,
  gift_id text not null,
  coins int not null,
  note text not null default '',
  context_type text,
  context_id text,
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create index user_gifts_to_idx on user_gifts (to_id, created_at desc);
create index user_gifts_from_idx on user_gifts (from_id, created_at desc);

-- Append-only. Never update or delete rows; the balance on users.coins is derived from the last entry.
create table coin_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  amount int not null,
  reason text not null,
  note text not null default '',
  reference text,
  idem_key text,
  balance_after int not null,
  created_at timestamptz not null default now()
);
create unique index coin_ledger_idem_idx on coin_ledger (user_id, idem_key) where idem_key is not null;
create index coin_ledger_user_idx on coin_ledger (user_id, created_at desc);
create table purchases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  platform text not null,
  product_id text not null,
  kind text not null,                             -- plus | coins
  receipt_hash text not null unique,
  status text not null default 'verified',        -- verified | refunded
  created_at timestamptz not null default now()
);

create table reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid references users(id) on delete set null,
  target_type text not null,
  target_id text not null,
  target_user_id uuid references users(id) on delete set null,
  club_id uuid references clubs(id) on delete set null,
  reason text not null,
  details text not null default '',
  evidence jsonb not null default '{}',
  priority int not null default 3,                -- 1 = within 1 hour, 2 = within 12 hours, 3 = within 48 hours
  status text not null default 'open',            -- open | actioned | dismissed
  club_status text,                               -- open | handled (null when it skips the club queue)
  decision text,
  moderator_id uuid,
  created_at timestamptz not null default now(),
  closed_at timestamptz
);
create index reports_queue_idx on reports (status, priority, created_at);
create index reports_club_idx on reports (club_id, club_status) where club_id is not null;
create table restrictions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  level text not null,                            -- warning | limit | suspension | ban
  features text[] not null default '{}',
  rule text not null,
  reason text not null default '',
  content text,
  report_id uuid references reports(id) on delete set null,
  moderator_id uuid,
  active boolean not null default true,
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  created_at timestamptz not null default now()
);
create index restrictions_user_idx on restrictions (user_id, active);
create table appeals (
  id uuid primary key default gen_random_uuid(),
  restriction_id uuid not null unique references restrictions(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  body text not null,
  status text not null default 'pending',         -- pending | upheld | overturned
  reply text,
  moderator_id uuid,
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create table audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid,
  action text not null,
  target_type text,
  target_id text,
  data jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create table wordlist (word text primary key, kind text not null default 'banned');
