-- Promotion delivery (H5): "If ShyPy fails to deliver the promotion, coins
-- return automatically." promo_shown counts the times the topic was served in
-- a promoted feed slot during the current promotion; promo_started_at is when
-- that promotion began; promo_settled_at is when it was checked after ending.
alter table topics add column promo_shown int not null default 0;
alter table topics add column promo_started_at timestamptz;
alter table topics add column promo_settled_at timestamptz;
-- Promotions already running count from now and are checked when they end.
update topics set promo_started_at = now() where promoted_until > now();
-- Promotions that ended before this rule existed are not looked at again.
update topics set promo_settled_at = now() where promoted_until <= now();
create index topics_promo_unsettled_idx on topics (promoted_until) where promoted_until is not null and promo_settled_at is null;
