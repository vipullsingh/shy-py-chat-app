-- A speaker muted by a room moderator cannot unmute themselves (K4): the
-- moderator's mute is recorded apart from the speaker's own.
alter table room_people add column muted_by_mod boolean not null default false;
