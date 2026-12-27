-- K5: when a leader has been inactive, leadership is offered to the
-- longest-serving admin, who accepts or declines; it is never moved silently.
alter table clubs add column leader_offer_to uuid references users(id) on delete set null;
alter table clubs add column leader_offer_at timestamptz;
alter table clubs add column leader_offer_declined uuid[] not null default '{}';
