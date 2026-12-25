-- Talk package: "Wake me up" topics (PRD H3).
-- wake_fired_at: when the topic was announced to available users at its wake time.
-- wake_call_id: the call created by the first person who answered the wake-up.
alter table topics add column wake_fired_at timestamptz;
alter table topics add column wake_call_id uuid;
create index topics_wake_idx on topics (wake_at) where wake_at is not null and wake_fired_at is null;
