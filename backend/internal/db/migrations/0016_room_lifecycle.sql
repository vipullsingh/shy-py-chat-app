-- Rooms that close by themselves (K4): inactive for too long, or open for too long.

-- When the media server last had no open microphone in the room; null while one is on.
alter table rooms add column idle_since timestamptz;
-- When the media server last listed this person in the room. A person it has not
-- listed for a while has lost the audio and is taken out.
alter table room_people add column seen_at timestamptz not null default now();
-- The sweeps look only at rooms that have not ended; ended ones pile up.
create index rooms_open_idx on rooms (started_at) where status <> 'ended';
