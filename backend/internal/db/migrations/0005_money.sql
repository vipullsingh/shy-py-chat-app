-- Money: the Idempotency-Key header of a purchase, so a retried request with a
-- fresh receipt string still maps to the first purchase.
alter table purchases add column idem_key text;
create unique index purchases_idem_idx on purchases (user_id, idem_key) where idem_key is not null;
create index purchases_user_idx on purchases (user_id, created_at desc);
