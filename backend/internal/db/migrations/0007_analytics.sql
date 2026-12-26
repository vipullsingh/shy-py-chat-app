-- Product analytics (PRD §11 "Analytics events"). One row per event, written
-- only for people who have given the analytics consent. Rows hold no message
-- text, topic text, notes or audio: an event is a name and its context.
create table analytics_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references users(id) on delete cascade,
  name text not null,
  screen text not null default '',
  app_version text not null default '',
  platform text not null default '',
  country text not null default '',
  plan text not null default '',
  created_at timestamptz not null default now()
);
create index analytics_events_name_idx on analytics_events (name, created_at);
create index analytics_events_user_idx on analytics_events (user_id, created_at);
