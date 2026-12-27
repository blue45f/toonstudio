#![forbid(unsafe_code)]
//! `membership_wallet` PostgreSQL 17 SQL 정본 (`0075`/`0077` 컬럼 최소권한 ACL 준수, 자동 DDL 금지).
//! - `wallet_ledger_entry`: `SELECT, INSERT` 전용 (`UPDATE`/`DELETE` 금지, 허용 `entryType` 9종만).
//! - `membership_policy_change`: 트리거 소유 이력 테이블 — 쓰기 금지.
//! - `wallet_*`/`member_level`/`membership_*`: `DELETE`/`TRUNCATE` 금지.
//! - `creator_profile`/`creator_work`/`creator_asset`/`commerce_product_price`/`creator_marketplace_*`: 읽기 전용.
//! - `commerce_entitlement`: TS `marketplace-credit-payment.service.ts`와 동일한 철회 복구 upsert만 허용.

// 1. Advisory locks (5종)
pub const ADVISORY_LOCK_MEMBERSHIP_CREDIT_SQL: &str =
    r#"SELECT pg_advisory_xact_lock(hashtext('membership-credit:' || $1::text || ':' || $2::text))"#;
pub const ADVISORY_LOCK_WALLET_RESERVATION_SQL: &str =
    r#"SELECT pg_advisory_xact_lock(hashtext('wallet-reservation:' || $1::text || ':' || $2::text))"#;
pub const ADVISORY_LOCK_MEMBERSHIP_ACTIVITY_SQL: &str =
    r#"SELECT pg_advisory_xact_lock(hashtext('membership-activity:' || $1::text || ':' || $2::text))"#;
pub const ADVISORY_LOCK_ACTIVITY_CREDIT_POOL_SQL: &str =
    r#"SELECT pg_advisory_xact_lock(hashtext('activity-credit-pool:' || $1::text))"#;
pub const ADVISORY_LOCK_APP_SETTING_SQL: &str =
    r#"SELECT pg_advisory_xact_lock(hashtext('app-setting:' || $1::text))"#;

// 2. Auth (`"user"`, `FOR SHARE`) & admin audit log
pub const CHECK_STAFF_FOR_SHARE_SQL: &str = r#"SELECT LOWER("role")::text FROM public."user"
WHERE "id" = $1::text AND "status" = 'active' AND LOWER("role") IN ('admin', 'operator') FOR SHARE"#;
pub const CHECK_ADMIN_FOR_SHARE_SQL: &str = r#"SELECT LOWER("role")::text FROM public."user"
WHERE "id" = $1::text AND "status" = 'active' AND LOWER("role") = 'admin' FOR SHARE"#;
pub const SELECT_AUDIT_ACTOR_SQL: &str = r#"SELECT "id"::text, "email"::text FROM public."user"
WHERE "id" = $1::text AND "status" = 'active' AND LOWER("role") IN ('admin', 'operator') LIMIT 1"#;
// `public."user"."createdAt"`은 naive `timestamp without time zone`(UTC 저장)이므로 세션 TimeZone 변환 없이 직렬화한다.
pub const SELECT_USER_CREATED_AT_SQL: &str = r#"SELECT to_char("createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public."user" WHERE "id" = $1::text LIMIT 1"#;
pub const SELECT_ACTIVE_USER_SQL: &str = r#"SELECT "id"::text FROM public."user"
WHERE "id" = $1::text AND "status" = 'active' LIMIT 1"#;
pub const INSERT_ADMIN_AUDIT_LOG_SQL: &str = r#"INSERT INTO public.admin_audit_logs
  (id, "adminId", "adminEmail", action, "targetType", "targetId", details, "createdAt")
VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::jsonb, now())"#;

// 3. `public.app_setting` (paid_operations_enabled, waitlist, referral_claims, team_quotas)
pub const SELECT_APP_SETTING_SQL: &str =
    r#"SELECT "value" FROM public.app_setting WHERE "key" = $1::text LIMIT 1"#;
pub const UPSERT_APP_SETTING_SQL: &str = r#"INSERT INTO public.app_setting ("key", "value", "updatedAt")
VALUES ($1::text, $2::jsonb, now())
ON CONFLICT ("key") DO UPDATE SET "value" = EXCLUDED."value", "updatedAt" = now()"#;

// 4. `public.wallet_account` (UPDATE: availableAmount, reservedAmount, lifetimeGranted, lifetimeSpent, updatedAt)
pub const INSERT_WALLET_ACCOUNT_SQL: &str = r#"INSERT INTO public.wallet_account
  (id, "userId", asset, "availableAmount", "reservedAmount", "lifetimeGranted", "lifetimeSpent")
VALUES ($1::text, $2::text, $3::text, 0, 0, 0, 0) ON CONFLICT ("userId", asset) DO NOTHING"#;
pub const LOCK_WALLET_ACCOUNT_SQL: &str = r#"SELECT id::text, "userId"::text, asset::text,
  "availableAmount", "reservedAmount", "lifetimeGranted", "lifetimeSpent"
FROM public.wallet_account WHERE "userId" = $1::text AND asset = $2::text FOR UPDATE"#;
pub const SELECT_WALLET_ACCOUNTS_SQL: &str = r#"SELECT asset::text, "availableAmount", "reservedAmount", "lifetimeGranted", "lifetimeSpent"
FROM public.wallet_account WHERE "userId" = $1::text"#;
pub const UPDATE_WALLET_ACCOUNT_GRANT_SQL: &str = r#"UPDATE public.wallet_account
SET "availableAmount" = "availableAmount" + $2::bigint, "lifetimeGranted" = "lifetimeGranted" + $2::bigint, "updatedAt" = now()
WHERE id = $1::text"#;
pub const UPDATE_WALLET_ACCOUNT_DEBIT_SQL: &str = r#"UPDATE public.wallet_account
SET "availableAmount" = "availableAmount" - $2::bigint, "updatedAt" = now()
WHERE id = $1::text AND "availableAmount" >= $2::bigint RETURNING id::text"#;
pub const UPDATE_WALLET_ACCOUNT_RESERVE_SQL: &str = r#"UPDATE public.wallet_account
SET "availableAmount" = "availableAmount" - $2::bigint, "reservedAmount" = "reservedAmount" + $2::bigint, "updatedAt" = now()
WHERE id = $1::text AND "availableAmount" >= $2::bigint RETURNING id::text"#;
pub const UPDATE_WALLET_ACCOUNT_SETTLE_SQL: &str = r#"UPDATE public.wallet_account
SET "reservedAmount" = "reservedAmount" - $2::bigint, "availableAmount" = "availableAmount" + $3::bigint, "lifetimeSpent" = "lifetimeSpent" + $4::bigint, "updatedAt" = now()
WHERE id = $1::text AND "reservedAmount" >= $2::bigint"#;
pub const UPDATE_WALLET_ACCOUNT_EXPIRE_BATCH_SQL: &str = r#"UPDATE public.wallet_account AS wa
SET "availableAmount" = wa."availableAmount" - u.expired, "updatedAt" = now()
FROM unnest($1::text[], $2::bigint[]) AS u(id, expired)
WHERE wa.id = u.id AND wa."availableAmount" >= u.expired RETURNING wa.id::text"#;

// 5. `public.wallet_lot` (UPDATE: remainingAmount, reservedAmount ONLY; FIFO lock + unnest batch)
pub const INSERT_WALLET_LOT_SQL: &str = r#"INSERT INTO public.wallet_lot
  (id, "accountId", "userId", asset, source, "sourceKey", "sourceRef",
   "grantedAmount", "remainingAmount", "reservedAmount", "spendPriority", "expiresAt", metadata)
VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text,
        $8::bigint, $8::bigint, 0, $9::int4, $10::text::timestamptz, $11::jsonb)
ON CONFLICT ("accountId", "sourceKey") DO NOTHING RETURNING id::text"#;
pub const SELECT_WALLET_LOT_ID_BY_KEY_SQL: &str = r#"SELECT id::text FROM public.wallet_lot
WHERE "accountId" = $1::text AND "sourceKey" = $2::text LIMIT 1"#;
pub const SELECT_WALLET_LOT_BY_USER_ASSET_KEY_SQL: &str = r#"SELECT id::text FROM public.wallet_lot
WHERE "userId" = $1::text AND asset = $2::text AND "sourceKey" = $3::text LIMIT 1"#;
pub const SUM_WALLET_LOTS_BY_SOURCE_SQL: &str = r#"SELECT asset::text, source::text, COALESCE(SUM("remainingAmount"), 0)::bigint
FROM public.wallet_lot WHERE "userId" = $1::text AND ("expiresAt" IS NULL OR "expiresAt" > now()) GROUP BY asset, source"#;
pub const SUM_MEMBERSHIP_CYCLE_GRANTED_SQL: &str = r#"SELECT COALESCE(SUM("grantedAmount"), 0)::bigint
FROM public.wallet_lot WHERE "userId" = $1::text AND asset = 'studio_credit' AND source = 'membership' AND "sourceRef" = $2::text"#;
pub const SUM_ALLOCATABLE_LOTS_SQL: &str = r#"SELECT COALESCE(SUM("remainingAmount"), 0)::bigint
FROM public.wallet_lot WHERE "accountId" = $1::text AND "remainingAmount" > 0 AND ("expiresAt" IS NULL OR "expiresAt" > $2::text::timestamptz)"#;
pub const LOCK_FIFO_LOTS_FOR_DEBIT_SQL: &str = r#"SELECT id::text, "remainingAmount" FROM public.wallet_lot
WHERE "accountId" = $1::text AND "remainingAmount" > 0 AND ("expiresAt" IS NULL OR "expiresAt" > now())
ORDER BY "spendPriority" ASC, "expiresAt" ASC NULLS LAST, "createdAt" ASC FOR UPDATE"#;
pub const LOCK_FIFO_LOTS_FOR_RESERVE_SQL: &str = r#"SELECT id::text, "remainingAmount" FROM public.wallet_lot
WHERE "accountId" = $1::text AND "remainingAmount" > 0 AND ("expiresAt" IS NULL OR "expiresAt" > $2::text::timestamptz)
ORDER BY "spendPriority" ASC, "expiresAt" ASC NULLS LAST, "createdAt" ASC FOR UPDATE"#;
pub const LOCK_EXPIRED_LOTS_SQL: &str = r#"SELECT id::text, "accountId"::text, "remainingAmount", "sourceKey"::text FROM public.wallet_lot
WHERE "userId" = $1::text AND ($2::text = '' OR asset = $2::text)
  AND "expiresAt" IS NOT NULL AND "expiresAt" <= now() AND "remainingAmount" > 0
ORDER BY "expiresAt" ASC, id ASC FOR UPDATE"#;
pub const UPDATE_LOTS_DEBIT_BATCH_SQL: &str = r#"UPDATE public.wallet_lot AS wl
SET "remainingAmount" = wl."remainingAmount" - u.take
FROM unnest($1::text[], $2::bigint[]) AS u(id, take)
WHERE wl.id = u.id AND wl."remainingAmount" >= u.take"#;
pub const UPDATE_LOTS_RESERVE_BATCH_SQL: &str = r#"UPDATE public.wallet_lot AS wl
SET "remainingAmount" = wl."remainingAmount" - u.allocated, "reservedAmount" = wl."reservedAmount" + u.allocated
FROM unnest($1::text[], $2::bigint[]) AS u(id, allocated)
WHERE wl.id = u.id AND wl."remainingAmount" >= u.allocated"#;
pub const UPDATE_LOTS_SETTLE_BATCH_SQL: &str = r#"UPDATE public.wallet_lot AS wl
SET "reservedAmount" = wl."reservedAmount" - u.allocated, "remainingAmount" = wl."remainingAmount" + u.released
FROM unnest($1::text[], $2::bigint[], $3::bigint[]) AS u(id, allocated, released)
WHERE wl.id = u.id AND wl."reservedAmount" >= u.allocated"#;
pub const UPDATE_LOTS_EXPIRE_BATCH_SQL: &str =
    r#"UPDATE public.wallet_lot SET "remainingAmount" = 0 WHERE id = ANY($1::text[])"#;
pub const COUNT_ACTIVITY_LOTS_IN_WINDOW_SQL: &str = r#"SELECT COUNT(*)::bigint,
  to_char((MAX("createdAt") AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.wallet_lot WHERE "userId" = $1::text AND asset = $2::text AND source = $3::text
  AND "createdAt" >= $4::text::timestamptz AND "createdAt" < $5::text::timestamptz"#;
pub const SUM_MONTHLY_ACTIVITY_CREDIT_POOL_SQL: &str = r#"SELECT COALESCE(SUM("grantedAmount"), 0)::bigint
FROM public.wallet_lot WHERE asset = 'studio_credit' AND source LIKE 'activity:%'
  AND "createdAt" >= $1::text::timestamptz AND "createdAt" < $2::text::timestamptz"#;

// 6. `public.wallet_reservation` (UPDATE: capturedAmount, status, updatedAt; status 4종)
pub const LOCK_RESERVATION_BY_IDEMPOTENCY_SQL: &str = r#"SELECT id::text, "accountId"::text, "userId"::text, "featureKey"::text,
  "requestedAmount", "capturedAmount", "idempotencyKey"::text, status::text,
  to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.wallet_reservation WHERE "userId" = $1::text AND "idempotencyKey" = $2::text FOR UPDATE"#;
pub const SELECT_RESERVATION_OWNER_BY_ID_SQL: &str = r#"SELECT r."userId"::text, a.asset::text
FROM public.wallet_reservation AS r
INNER JOIN public.wallet_account AS a ON a.id = r."accountId"
WHERE r.id = $1::text LIMIT 1"#;
pub const LOCK_RESERVATION_BY_ID_SQL: &str = r#"SELECT id::text, "accountId"::text, "userId"::text, "featureKey"::text,
  "requestedAmount", "capturedAmount", "idempotencyKey"::text, status::text,
  to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.wallet_reservation WHERE id = $1::text FOR UPDATE"#;
pub const SELECT_LATEST_ACTIVE_RESERVATION_TS_SQL: &str = r#"SELECT to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.wallet_reservation WHERE "accountId" = $1::text AND status IN ('reserved', 'captured')
ORDER BY "createdAt" DESC LIMIT 1"#;
pub const SUM_DAILY_CREDIT_USAGE_SQL: &str = r#"SELECT COALESCE(SUM(
  CASE WHEN r.status = 'reserved' THEN r."requestedAmount"
       WHEN r.status = 'captured' THEN r."capturedAmount" ELSE 0 END
), 0)::bigint
FROM public.wallet_reservation AS r
INNER JOIN public.wallet_account AS a ON a.id = r."accountId"
WHERE r."userId" = $1::text AND a.asset = 'studio_credit'
  AND r."createdAt" >= $2::text::timestamptz AND r."createdAt" < $3::text::timestamptz
  AND NOT EXISTS (
    SELECT 1 FROM public.wallet_ledger_entry AS e
    WHERE e."accountId" = r."accountId" AND e."entryType" = 'refund' AND e."referenceKey" = r.id
  )"#;
pub const LIST_EXPIRED_RESERVATION_IDS_SQL: &str = r#"SELECT id::text FROM public.wallet_reservation
WHERE "userId" = $1::text AND status = 'reserved' AND "expiresAt" <= now()
ORDER BY "expiresAt" ASC, id ASC LIMIT 100"#;
pub const INSERT_WALLET_RESERVATION_SQL: &str = r#"INSERT INTO public.wallet_reservation
  (id, "accountId", "userId", "featureKey", "requestedAmount", "capturedAmount",
   "idempotencyKey", status, "expiresAt", metadata)
VALUES ($1::text, $2::text, $3::text, $4::text, $5::bigint, 0,
        $6::text, 'reserved', $7::text::timestamptz, $8::jsonb)"#;
pub const UPDATE_WALLET_RESERVATION_SETTLE_SQL: &str = r#"UPDATE public.wallet_reservation
SET "capturedAmount" = $2::bigint, status = $3::text, "updatedAt" = now()
WHERE id = $1::text AND status = 'reserved'
RETURNING id::text, "accountId"::text, "userId"::text, "featureKey"::text,
  "requestedAmount", "capturedAmount", "idempotencyKey"::text, status::text,
  to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

// 7. `public.wallet_reservation_allocation` (UPDATE: capturedAmount ONLY)
pub const INSERT_RESERVATION_ALLOCATIONS_BATCH_SQL: &str = r#"INSERT INTO public.wallet_reservation_allocation
  (id, "reservationId", "lotId", "allocatedAmount", "capturedAmount")
SELECT u.id, $2::text, u.lot_id, u.allocated, 0
FROM unnest($1::text[], $3::text[], $4::bigint[]) AS u(id, lot_id, allocated)"#;
pub const LOCK_RESERVATION_ALLOCATIONS_SQL: &str = r#"SELECT id::text, "lotId"::text, "allocatedAmount", "capturedAmount"
FROM public.wallet_reservation_allocation WHERE "reservationId" = $1::text ORDER BY "createdAt" ASC FOR UPDATE"#;
pub const UPDATE_RESERVATION_ALLOCATIONS_BATCH_SQL: &str = r#"UPDATE public.wallet_reservation_allocation AS wra
SET "capturedAmount" = u.captured FROM unnest($1::text[], $2::bigint[]) AS u(id, captured) WHERE wra.id = u.id"#;
pub const SELECT_RESERVATION_LOT_EXPIRIES_SQL: &str = r#"SELECT to_char((wl."expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.wallet_reservation_allocation AS wra JOIN public.wallet_lot AS wl ON wl.id = wra."lotId"
WHERE wra."reservationId" = $1::text AND wra."capturedAmount" > 0"#;

// 8. `public.wallet_ledger_entry` (SELECT, INSERT ONLY; entryType 9종 외 금지)
pub const SELECT_LEDGER_ENTRY_BY_KEY_SQL: &str = r#"SELECT id::text FROM public.wallet_ledger_entry
WHERE "accountId" = $1::text AND "idempotencyKey" = $2::text LIMIT 1"#;
pub const LIST_RECENT_LEDGER_SQL: &str = r#"SELECT account.asset::text, entry.id::text, entry."entryType"::text,
  entry.amount, entry."deltaAvailable", entry."deltaReserved", entry.reason::text, entry."referenceKey"::text,
  to_char((entry."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.wallet_ledger_entry AS entry INNER JOIN public.wallet_account AS account ON account.id = entry."accountId"
WHERE entry."userId" = $1::text ORDER BY entry."createdAt" DESC LIMIT 100"#;
pub const INSERT_WALLET_LEDGER_ENTRY_SQL: &str = r#"INSERT INTO public.wallet_ledger_entry
  (id, "accountId", "userId", "lotId", "reservationId", "entryType", amount,
   "deltaAvailable", "deltaReserved", reason, "referenceKey", "idempotencyKey", metadata)
VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::bigint,
        $8::bigint, $9::bigint, $10::text, $11::text, $12::text, $13::jsonb)"#;
pub const INSERT_EXPIRED_LEDGER_BATCH_SQL: &str = r#"INSERT INTO public.wallet_ledger_entry
  (id, "accountId", "userId", "lotId", "entryType", amount,
   "deltaAvailable", "deltaReserved", reason, "referenceKey", "idempotencyKey", metadata)
SELECT u.id, u.account_id, $2::text, u.lot_id, 'expire', u.amount,
       -u.amount, 0, $3::text, u.source_key, u.idempotency_key, '{}'::jsonb
FROM unnest($1::text[], $4::text[], $5::text[], $6::bigint[], $7::text[], $8::text[])
  AS u(id, account_id, lot_id, amount, source_key, idempotency_key)
ON CONFLICT ("accountId", "idempotencyKey") DO NOTHING"#;

// 9. `public.membership_grant` (UPDATE: status, updatedAt)
pub const LIST_ACTIVE_MEMBERSHIP_GRANTS_SQL: &str = r#"SELECT id::text, "planId"::text, source::text, "grantKey"::text, "sourceRef"::text,
  to_char(("startsAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("endsAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), "autoRenew"
FROM public.membership_grant
WHERE "userId" = $1::text AND status = 'active' AND "startsAt" <= now() AND ("endsAt" IS NULL OR "endsAt" > now())
ORDER BY "startsAt" DESC"#;
pub const INSERT_MEMBERSHIP_GRANT_SQL: &str = r#"INSERT INTO public.membership_grant
  (id, "userId", "planId", source, "grantKey", "sourceRef", status, "startsAt", "endsAt", "autoRenew", "createdBy")
VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, 'active',
        $7::text::timestamptz, $8::text::timestamptz, false, $9::text)
ON CONFLICT ("userId", "grantKey") DO NOTHING RETURNING id::text"#;
pub const CANCEL_MEMBERSHIP_GRANT_SQL: &str = r#"UPDATE public.membership_grant
SET status = 'cancelled', "updatedAt" = now()
WHERE id = $1::text AND "userId" = $2::text AND status = 'active' RETURNING id::text"#;

// 10. `public.member_level` (UPDATE: creatorLevel, trustLevel, sellerLevel, trustScore, updatedBy, updatedAt)
pub const ENSURE_MEMBER_LEVEL_SQL: &str =
    r#"INSERT INTO public.member_level ("userId") VALUES ($1::text) ON CONFLICT ("userId") DO NOTHING"#;
pub const SELECT_MEMBER_LEVEL_SQL: &str = r#"SELECT "creatorLevel"::text, "trustLevel"::text, "sellerLevel"::text, "trustScore", "updatedBy"::text,
  to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.member_level WHERE "userId" = $1::text LIMIT 1"#;
pub const SELECT_MEMBER_TRUST_LEVEL_SQL: &str =
    r#"SELECT "trustLevel"::text FROM public.member_level WHERE "userId" = $1::text LIMIT 1"#;
pub const UPSERT_MEMBER_LEVEL_SQL: &str = r#"INSERT INTO public.member_level
  ("userId", "creatorLevel", "trustLevel", "sellerLevel", "trustScore", "updatedBy", "updatedAt")
VALUES ($1::text, $2::text, $3::text, $4::text, $5::int4, $6::text, now())
ON CONFLICT ("userId") DO UPDATE SET
  "creatorLevel" = EXCLUDED."creatorLevel", "trustLevel" = EXCLUDED."trustLevel",
  "sellerLevel" = EXCLUDED."sellerLevel", "trustScore" = EXCLUDED."trustScore",
  "updatedBy" = EXCLUDED."updatedBy", "updatedAt" = now()"#;

// 11. `public.membership_policy_override` (UPDATE: value, active, updatedBy, updatedAt)
pub const SELECT_ACTIVE_POLICY_OVERRIDES_SQL: &str =
    r#"SELECT key::text, value FROM public.membership_policy_override WHERE active = true"#;
pub const LIST_ALL_POLICY_OVERRIDES_SQL: &str = r#"SELECT key::text, value, active, "updatedBy"::text,
  to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.membership_policy_override ORDER BY key ASC"#;
pub const UPSERT_POLICY_OVERRIDE_SQL: &str = r#"INSERT INTO public.membership_policy_override
  (key, value, active, "updatedBy", "updatedAt")
VALUES ($1::text, $2::jsonb, $3::boolean, $4::text, now())
ON CONFLICT (key) DO UPDATE SET
  value = EXCLUDED.value, active = EXCLUDED.active, "updatedBy" = EXCLUDED."updatedBy", "updatedAt" = now()"#;

// 12. RO `creator_*` / `commerce_*` & `commerce_entitlement` 철회 복구 upsert
pub const SELECT_CREATOR_LEVEL_SIGNALS_SQL: &str = r#"SELECT
  EXISTS(SELECT 1 FROM public.creator_profile WHERE "userId" = $1::text AND "isVerifiedCreator" = true),
  (SELECT COUNT(*)::bigint FROM public.creator_work WHERE "userId" = $1::text AND status = 'published' AND hidden = false),
  (SELECT COALESCE(SUM("grantedAmount"), 0)::bigint FROM public.wallet_lot WHERE "userId" = $1::text AND asset = 'reward_point' AND source LIKE 'activity:%')"#;
pub const SELECT_GROWTH_MILESTONE_COUNTS_SQL: &str = r#"SELECT
  (SELECT COUNT(*)::bigint FROM public.creator_work WHERE "userId" = $1::text AND status = 'published' AND hidden = false),
  (SELECT COUNT(*)::bigint FROM public.creator_work WHERE "userId" = $1::text AND status = 'published' AND hidden = false AND "seriesId" IS NOT NULL AND "episodeNo" IS NOT NULL),
  (SELECT COUNT(*)::bigint FROM public.creator_asset WHERE "userId" = $1::text AND "moderationStatus" <> 'rejected' AND hidden = false)"#;
pub const SELECT_WORK_CONTENT_KIND_SQL: &str = r#"SELECT format::text, "seriesId"::text,
  CASE WHEN jsonb_typeof(pages) = 'array' THEN jsonb_array_length(pages) ELSE 0 END::int4
FROM public.creator_work WHERE id = $1::text LIMIT 1"#;
pub const SELECT_MARKETPLACE_RELEASE_SQL: &str = r#"SELECT id::text, "publisherId"::text, "packageId"::text, name::text, hidden, ("delistedAt" IS NOT NULL)
FROM public.creator_marketplace_resource WHERE id = $1::text LIMIT 1"#;
pub const SELECT_MARKETPLACE_HEAD_ID_SQL: &str = r#"SELECT id::text FROM public.creator_marketplace_resource
WHERE "publisherId" = $1::text AND "packageId" = $2::text AND hidden = false AND "delistedAt" IS NULL
ORDER BY "releaseOrdinal" DESC LIMIT 1"#;
pub const SELECT_COMMERCE_PRICE_OVERRIDE_SQL: &str = r#"SELECT amount FROM public.commerce_product_price
WHERE "productType" = 'market-resource' AND "productId" = $1::text AND active = true LIMIT 1"#;
pub const SELECT_LEGACY_LIBRARY_ITEM_SQL: &str = r#"SELECT id::text FROM public.creator_marketplace_library_item
WHERE "userId" = $1::text AND "publisherId" = $2::text AND "packageId" = $3::text LIMIT 1"#;
pub const SELECT_COMMERCE_ENTITLEMENT_SQL: &str = r#"SELECT id::text FROM public.commerce_entitlement
WHERE "userId" = $1::text AND "productType" = $2::text AND "productId" = $3::text AND "revokedAt" IS NULL LIMIT 1"#;
pub const UPSERT_COMMERCE_ENTITLEMENT_SQL: &str = r#"INSERT INTO public.commerce_entitlement
  (id, "userId", "productType", "productId", "sourceOrderId", "grantedAt", "revokedAt", "updatedAt")
VALUES ($1::text, $2::text, $3::text, $4::text, NULL, now(), NULL, now())
ON CONFLICT ("userId", "productType", "productId") DO UPDATE SET
  "sourceOrderId" = NULL, "grantedAt" = now(), "revokedAt" = NULL, "updatedAt" = now()
WHERE public.commerce_entitlement."revokedAt" IS NOT NULL
RETURNING id::text"#;

#[cfg(test)]
mod tests {
    use super::*;

    const ALL_SQL: [&str; 62] = [
        ADVISORY_LOCK_MEMBERSHIP_CREDIT_SQL, ADVISORY_LOCK_WALLET_RESERVATION_SQL,
        ADVISORY_LOCK_MEMBERSHIP_ACTIVITY_SQL, ADVISORY_LOCK_ACTIVITY_CREDIT_POOL_SQL,
        ADVISORY_LOCK_APP_SETTING_SQL, CHECK_STAFF_FOR_SHARE_SQL, CHECK_ADMIN_FOR_SHARE_SQL,
        SELECT_AUDIT_ACTOR_SQL, SELECT_USER_CREATED_AT_SQL, SELECT_ACTIVE_USER_SQL,
        INSERT_ADMIN_AUDIT_LOG_SQL, SELECT_APP_SETTING_SQL, UPSERT_APP_SETTING_SQL,
        INSERT_WALLET_ACCOUNT_SQL, LOCK_WALLET_ACCOUNT_SQL, SELECT_WALLET_ACCOUNTS_SQL,
        UPDATE_WALLET_ACCOUNT_GRANT_SQL, UPDATE_WALLET_ACCOUNT_DEBIT_SQL,
        UPDATE_WALLET_ACCOUNT_RESERVE_SQL, UPDATE_WALLET_ACCOUNT_SETTLE_SQL,
        UPDATE_WALLET_ACCOUNT_EXPIRE_BATCH_SQL, INSERT_WALLET_LOT_SQL,
        SELECT_WALLET_LOT_ID_BY_KEY_SQL, SELECT_WALLET_LOT_BY_USER_ASSET_KEY_SQL,
        SUM_WALLET_LOTS_BY_SOURCE_SQL, SUM_MEMBERSHIP_CYCLE_GRANTED_SQL, SUM_ALLOCATABLE_LOTS_SQL,
        LOCK_FIFO_LOTS_FOR_DEBIT_SQL, LOCK_FIFO_LOTS_FOR_RESERVE_SQL, LOCK_EXPIRED_LOTS_SQL,
        UPDATE_LOTS_DEBIT_BATCH_SQL, UPDATE_LOTS_RESERVE_BATCH_SQL, UPDATE_LOTS_SETTLE_BATCH_SQL,
        UPDATE_LOTS_EXPIRE_BATCH_SQL, COUNT_ACTIVITY_LOTS_IN_WINDOW_SQL,
        SUM_MONTHLY_ACTIVITY_CREDIT_POOL_SQL, LOCK_RESERVATION_BY_IDEMPOTENCY_SQL,
        SELECT_RESERVATION_OWNER_BY_ID_SQL, LOCK_RESERVATION_BY_ID_SQL,
        SELECT_LATEST_ACTIVE_RESERVATION_TS_SQL, SUM_DAILY_CREDIT_USAGE_SQL,
        LIST_EXPIRED_RESERVATION_IDS_SQL, INSERT_WALLET_RESERVATION_SQL,
        UPDATE_WALLET_RESERVATION_SETTLE_SQL, INSERT_RESERVATION_ALLOCATIONS_BATCH_SQL,
        LOCK_RESERVATION_ALLOCATIONS_SQL, UPDATE_RESERVATION_ALLOCATIONS_BATCH_SQL,
        SELECT_RESERVATION_LOT_EXPIRIES_SQL, SELECT_LEDGER_ENTRY_BY_KEY_SQL, LIST_RECENT_LEDGER_SQL,
        INSERT_WALLET_LEDGER_ENTRY_SQL, INSERT_EXPIRED_LEDGER_BATCH_SQL,
        LIST_ACTIVE_MEMBERSHIP_GRANTS_SQL, INSERT_MEMBERSHIP_GRANT_SQL, CANCEL_MEMBERSHIP_GRANT_SQL,
        ENSURE_MEMBER_LEVEL_SQL, SELECT_MEMBER_LEVEL_SQL, SELECT_MEMBER_TRUST_LEVEL_SQL,
        UPSERT_MEMBER_LEVEL_SQL, SELECT_ACTIVE_POLICY_OVERRIDES_SQL, LIST_ALL_POLICY_OVERRIDES_SQL,
        UPSERT_POLICY_OVERRIDE_SQL,
    ];
    const RO_AND_CHECKOUT_SQL: [&str; 9] = [
        SELECT_CREATOR_LEVEL_SIGNALS_SQL, SELECT_GROWTH_MILESTONE_COUNTS_SQL,
        SELECT_WORK_CONTENT_KIND_SQL, SELECT_MARKETPLACE_RELEASE_SQL,
        SELECT_MARKETPLACE_HEAD_ID_SQL, SELECT_COMMERCE_PRICE_OVERRIDE_SQL,
        SELECT_LEGACY_LIBRARY_ITEM_SQL, SELECT_COMMERCE_ENTITLEMENT_SQL,
        UPSERT_COMMERCE_ENTITLEMENT_SQL,
    ];
    const ALLOWED_INSERTS: [&str; 11] = [
        "public.wallet_account", "public.wallet_lot", "public.wallet_reservation",
        "public.wallet_reservation_allocation", "public.wallet_ledger_entry",
        "public.membership_grant", "public.member_level", "public.membership_policy_override",
        "public.app_setting", "public.admin_audit_logs", "public.commerce_entitlement",
    ];
    const UPDATE_ACL: [(&str, &[&str]); 9] = [
        ("public.membership_grant", &["status", "updatedAt"]),
        ("public.member_level", &["creatorLevel", "trustLevel", "sellerLevel", "trustScore", "updatedBy", "updatedAt"]),
        ("public.wallet_account", &["availableAmount", "reservedAmount", "lifetimeGranted", "lifetimeSpent", "updatedAt"]),
        ("public.wallet_lot", &["remainingAmount", "reservedAmount"]),
        ("public.wallet_reservation", &["capturedAmount", "status", "updatedAt"]),
        ("public.wallet_reservation_allocation", &["capturedAmount"]),
        ("public.membership_policy_override", &["value", "active", "updatedBy", "updatedAt"]),
        ("public.app_setting", &["value", "updatedAt"]),
        ("public.commerce_entitlement", &["sourceOrderId", "grantedAt", "revokedAt", "updatedAt"]),
    ];

    fn parse_set_lhs(fragment: &str) -> Vec<String> {
        let up = fragment.to_ascii_uppercase();
        let end = ["\nFROM ", " FROM ", "\nWHERE ", " WHERE ", "\nRETURNING ", " RETURNING "]
            .iter()
            .filter_map(|kw| up.find(kw))
            .min()
            .unwrap_or(fragment.len());
        fragment[..end]
            .split(',')
            .map(|a| a.split('=').next().unwrap_or("").trim().trim_matches('"').to_string())
            .filter(|c| !c.is_empty())
            .collect()
    }

    #[test]
    fn enforces_0075_0077_acls_utc_iso_and_zero_ddl_or_deletes() {
        for stmt in ALL_SQL.into_iter().chain(RO_AND_CHECKOUT_SQL) {
            let u = stmt.to_ascii_uppercase();
            for bad in ["CREATE ", "ALTER ", "DROP ", "TRUNCATE ", "DELETE ", "GRANT ", "REVOKE ", "SETVAL(", "NEXTVAL(", "DEBT_OFFSET", "CLAWBACK", "MEMBERSHIP_POLICY_CHANGE"] {
                assert!(!u.contains(bad), "forbidden token {bad:?} in:\n{stmt}");
            }
            if let Some(pos) = u.find("INSERT INTO ") {
                let table = stmt[pos + 12..].split(|c: char| c.is_whitespace() || c == '(').next().unwrap();
                assert!(ALLOWED_INSERTS.contains(&table), "disallowed INSERT table {table:?}");
                if let Some(upos) = u.find("DO UPDATE SET") {
                    let allowed = UPDATE_ACL.iter().find(|(t, _)| *t == table).expect("upsert table missing").1;
                    for col in parse_set_lhs(&stmt[upos + 13..]) {
                        assert!(allowed.contains(&col.as_str()), "disallowed upsert col {col:?} on {table}");
                    }
                }
            }
            if stmt.trim_start().to_ascii_uppercase().starts_with("UPDATE ") {
                let table = stmt.trim_start()[7..].split_whitespace().next().unwrap();
                assert_ne!(table, "public.wallet_ledger_entry");
                let allowed = UPDATE_ACL.iter().find(|(t, _)| *t == table).expect("update table missing").1;
                let spos = u.find("SET ").expect("UPDATE missing SET");
                for col in parse_set_lhs(&stmt[spos + 4..]) {
                    assert!(allowed.contains(&col.as_str()), "disallowed update col {col:?} on {table}");
                }
            } else {
                for (idx, _) in u.match_indices("UPDATE ") {
                    let prev = u[..idx].trim_end();
                    assert!(prev.ends_with("FOR") || prev.ends_with("DO"), "unexpected UPDATE in:\n{stmt}");
                }
            }
            let tc = stmt.matches("to_char(").count();
            if stmt == SELECT_USER_CREATED_AT_SQL {
                assert!(stmt.contains(r#"to_char("createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#));
                assert!(!stmt.contains("AT TIME ZONE 'UTC'"));
            } else {
                assert_eq!(tc, stmt.matches("AT TIME ZONE 'UTC'").count(), "UTC missing in:\n{stmt}");
                assert_eq!(tc, stmt.matches(r#"'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'"#).count(), "ISO fmt missing in:\n{stmt}");
            }
        }
        assert!(LOCK_FIFO_LOTS_FOR_DEBIT_SQL.contains(r#"ORDER BY "spendPriority" ASC, "expiresAt" ASC NULLS LAST, "createdAt" ASC"#));
        assert!(LOCK_FIFO_LOTS_FOR_RESERVE_SQL.contains(r#"ORDER BY "spendPriority" ASC, "expiresAt" ASC NULLS LAST, "createdAt" ASC"#));
        assert!(LOCK_EXPIRED_LOTS_SQL.contains(r#"ORDER BY "expiresAt" ASC, id ASC FOR UPDATE"#));
        assert!(LOCK_EXPIRED_LOTS_SQL.contains(r#"($2::text = '' OR asset = $2::text)"#));
        assert!(LIST_EXPIRED_RESERVATION_IDS_SQL.contains(r#"ORDER BY "expiresAt" ASC, id ASC LIMIT 100"#));
        assert!(!SELECT_RESERVATION_OWNER_BY_ID_SQL.to_ascii_uppercase().contains("FOR UPDATE"));
        assert!(!INSERT_WALLET_LEDGER_ENTRY_SQL.to_ascii_uppercase().contains("DO NOTHING"));
        assert!(SELECT_ACTIVE_USER_SQL.contains(r#""status" = 'active'"#));
        assert!(LOCK_RESERVATION_ALLOCATIONS_SQL.contains(r#"ORDER BY "createdAt" ASC FOR UPDATE"#));
        assert!(CHECK_STAFF_FOR_SHARE_SQL.contains("IN ('admin', 'operator')") && CHECK_STAFF_FOR_SHARE_SQL.contains("FOR SHARE"));
        assert!(CHECK_ADMIN_FOR_SHARE_SQL.contains("= 'admin'") && CHECK_ADMIN_FOR_SHARE_SQL.contains("FOR SHARE"));
    }
}
