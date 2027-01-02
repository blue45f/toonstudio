#![forbid(unsafe_code)]
//! `commerce` PostgreSQL 17 SQL 정본 (`0073_commerce_payments.sql` · 자동 DDL 금지).
//! - `commerce_product_price`, `commerce_order`, `commerce_entitlement`, `commerce_payment_event`,
//!   `creator_marketplace_resource`, `creator_marketplace_library_item`: `timestamptz`.
//! - `public.app_setting."updatedAt"` 및 `public.admin_audit_logs."createdAt"`은 naive UTC
//!   `timestamp without time zone`이므로 반드시 `timezone('UTC', now())`를 기록한다.
//! - 조회 전용(`with_query_client`) 상수에는 `FOR SHARE`/`FOR UPDATE`를 절대 넣지 않는다.

pub use crate::pg_rw::membership_wallet::sql::{
    ADVISORY_LOCK_APP_SETTING_SQL, SELECT_APP_SETTING_SQL, SELECT_AUDIT_ACTOR_SQL,
    SELECT_COMMERCE_ENTITLEMENT_SQL, SELECT_COMMERCE_PRICE_OVERRIDE_SQL,
    SELECT_LEGACY_LIBRARY_ITEM_SQL, SELECT_MARKETPLACE_HEAD_ID_SQL,
    SELECT_MARKETPLACE_RELEASE_SQL,
};

// 1. naive UTC timestamp without time zone 전용 쓰기 (`app_setting`, `admin_audit_logs`).
pub const UPSERT_APP_SETTING_UTC_SQL: &str = r#"INSERT INTO public.app_setting ("key", "value", "updatedAt")
VALUES ($1::text, $2::jsonb, timezone('UTC', now()))
ON CONFLICT ("key") DO UPDATE SET "value" = EXCLUDED."value", "updatedAt" = timezone('UTC', now())"#;

pub const INSERT_ADMIN_AUDIT_LOG_UTC_SQL: &str = r#"INSERT INTO public.admin_audit_logs
  (id, "adminId", "adminEmail", action, "targetType", "targetId", details, "createdAt")
VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::jsonb, timezone('UTC', now()))"#;

// 2. 읽기 전용 주문·라이브러리·웹훅 조회 (`with_query_client` 안전 — 행 잠금 0건).
pub const SELECT_ORDER_BY_CREATE_KEY_SQL: &str = r#"SELECT
  id::text, "orderId"::text, "userId"::text, "productType"::text, "productId"::text,
  "resourceId"::text, "productName"::text, amount, "balanceAmount", currency::text,
  provider::text, "providerMode"::text, "providerStatus"::text, "paymentKey"::text,
  method::text, "receiptUrl"::text, "termsVersion"::text, "createIdempotencyKey"::text,
  "confirmIdempotencyKey"::text, "cancelIdempotencyKey"::text, "cancelReason"::text,
  to_char(("approvedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("canceledAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("webhookVerifiedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.commerce_order
WHERE "userId" = $1::text AND "createIdempotencyKey" = $2::text
LIMIT 1"#;

pub const SELECT_ORDER_BY_ID_SQL: &str = r#"SELECT
  id::text, "orderId"::text, "userId"::text, "productType"::text, "productId"::text,
  "resourceId"::text, "productName"::text, amount, "balanceAmount", currency::text,
  provider::text, "providerMode"::text, "providerStatus"::text, "paymentKey"::text,
  method::text, "receiptUrl"::text, "termsVersion"::text, "createIdempotencyKey"::text,
  "confirmIdempotencyKey"::text, "cancelIdempotencyKey"::text, "cancelReason"::text,
  to_char(("approvedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("canceledAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("webhookVerifiedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.commerce_order
WHERE "orderId" = $1::text
LIMIT 1"#;

pub const LIST_USER_ORDERS_SQL: &str = r#"SELECT
  id::text, "orderId"::text, "userId"::text, "productType"::text, "productId"::text,
  "resourceId"::text, "productName"::text, amount, "balanceAmount", currency::text,
  provider::text, "providerMode"::text, "providerStatus"::text, "paymentKey"::text,
  method::text, "receiptUrl"::text, "termsVersion"::text, "createIdempotencyKey"::text,
  "confirmIdempotencyKey"::text, "cancelIdempotencyKey"::text, "cancelReason"::text,
  to_char(("approvedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("canceledAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("webhookVerifiedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.commerce_order
WHERE "userId" = $1::text
ORDER BY "createdAt" DESC, id DESC
LIMIT 100"#;

pub const LIST_ADMIN_ORDERS_SQL: &str = r#"SELECT
  id::text, "orderId"::text, "userId"::text, "productType"::text, "productId"::text,
  "resourceId"::text, "productName"::text, amount, "balanceAmount", currency::text,
  provider::text, "providerMode"::text, "providerStatus"::text, "paymentKey"::text,
  method::text, "receiptUrl"::text, "termsVersion"::text, "createIdempotencyKey"::text,
  "confirmIdempotencyKey"::text, "cancelIdempotencyKey"::text, "cancelReason"::text,
  to_char(("approvedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("canceledAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("webhookVerifiedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.commerce_order
WHERE ($1::text = '' OR "providerStatus" = $1::text)
  AND ($2::text = '' OR provider = $2::text)
  AND ($3::text = '' OR "userId" = $3::text)
  AND ($4::text = '' OR "productId" = $4::text)
ORDER BY "createdAt" DESC, id DESC
LIMIT $5::int4"#;

pub const SELECT_USER_LIBRARY_CONSUMPTION_SQL: &str = r#"SELECT
  "publisherId"::text, "packageId"::text, "addedFromReleaseId"::text, "lastConfirmedReleaseId"::text,
  to_char(("addedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("archivedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("lastConfirmedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.creator_marketplace_library_item
WHERE "userId" = $1::text"#;

pub const SELECT_ORDER_CONSUMPTION_LIBRARY_SQL: &str = r#"SELECT
  "publisherId"::text, "packageId"::text, "addedFromReleaseId"::text, "lastConfirmedReleaseId"::text,
  to_char(("addedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("archivedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("lastConfirmedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.creator_marketplace_library_item
WHERE "userId" = $1::text
  AND (
    ($2::text <> '' AND $3::text <> '' AND "publisherId" = $2::text AND "packageId" = $3::text)
    OR ($4::text <> '' AND ("addedFromReleaseId" = $4::text OR "lastConfirmedReleaseId" = $4::text))
  )"#;

pub const FIND_WEBHOOK_ORDER_BY_ORDER_ID_SQL: &str = r#"SELECT
  id::text, "orderId"::text, "userId"::text, amount, provider::text,
  "providerMode"::text, "providerStatus"::text, "paymentKey"::text
FROM public.commerce_order
WHERE "orderId" = $1::text
LIMIT 1"#;

pub const FIND_WEBHOOK_ORDER_BY_PAYMENT_KEY_SQL: &str = r#"SELECT
  id::text, "orderId"::text, "userId"::text, amount, provider::text,
  "providerMode"::text, "providerStatus"::text, "paymentKey"::text
FROM public.commerce_order
WHERE "paymentKey" = $1::text
LIMIT 1"#;

pub const FIND_WEBHOOK_ORDER_BY_IDENTITY_SQL: &str = r#"SELECT
  id::text, "orderId"::text, "userId"::text, amount, provider::text,
  "providerMode"::text, "providerStatus"::text, "paymentKey"::text
FROM public.commerce_order
WHERE "orderId" = $1::text OR "paymentKey" = $2::text
LIMIT 2"#;

// 3. 쓰기·잠금 트랜잭션 전용 (`with_rw_tx` 전용, 락 순서: commerce_order -> commerce_entitlement -> commerce_payment_event -> admin_audit_logs).
pub const LOCK_COMMERCE_ORDER_BY_ORDER_ID_SQL: &str = r#"SELECT
  id::text, "orderId"::text, "userId"::text, "productType"::text, "productId"::text,
  "resourceId"::text, "productName"::text, amount, "balanceAmount", currency::text,
  provider::text, "providerMode"::text, "providerStatus"::text, "paymentKey"::text,
  method::text, "receiptUrl"::text, "termsVersion"::text, "createIdempotencyKey"::text,
  "confirmIdempotencyKey"::text, "cancelIdempotencyKey"::text, "cancelReason"::text,
  to_char(("approvedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("canceledAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("webhookVerifiedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.commerce_order
WHERE "orderId" = $1::text
FOR UPDATE"#;

pub const INSERT_COMMERCE_ORDER_SQL: &str = r#"INSERT INTO public.commerce_order
  (id, "orderId", "userId", "productType", "productId", "resourceId", "productName",
   amount, "balanceAmount", currency, provider, "providerMode", "providerStatus",
   "paymentKey", "termsVersion", "createIdempotencyKey", "confirmIdempotencyKey")
VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text,
        $8::int4, $8::int4, 'KRW', $9::text, $10::text, 'READY',
        $11::text, $12::text, $13::text, $14::text)
ON CONFLICT ("userId", "createIdempotencyKey") DO NOTHING
RETURNING
  id::text, "orderId"::text, "userId"::text, "productType"::text, "productId"::text,
  "resourceId"::text, "productName"::text, amount, "balanceAmount", currency::text,
  provider::text, "providerMode"::text, "providerStatus"::text, "paymentKey"::text,
  method::text, "receiptUrl"::text, "termsVersion"::text, "createIdempotencyKey"::text,
  "confirmIdempotencyKey"::text, "cancelIdempotencyKey"::text, "cancelReason"::text,
  to_char(("approvedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("canceledAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("webhookVerifiedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

pub const UPDATE_ORDER_CANCEL_PREP_SQL: &str = r#"UPDATE public.commerce_order
SET "cancelIdempotencyKey" = $2::text, "updatedAt" = now()
WHERE id = $1::text"#;

pub const UPDATE_ORDER_PAYMENT_SQL: &str = r#"UPDATE public.commerce_order
SET "providerStatus" = $2::text,
    "paymentKey" = $3::text,
    "balanceAmount" = $4::int4,
    method = $5::text,
    "receiptUrl" = $6::text,
    "approvedAt" = $7::text::timestamptz,
    "canceledAt" = $8::text::timestamptz,
    "webhookVerifiedAt" = $9::text::timestamptz,
    "cancelReason" = $10::text,
    "updatedAt" = now()
WHERE id = $1::text
RETURNING
  id::text, "orderId"::text, "userId"::text, "productType"::text, "productId"::text,
  "resourceId"::text, "productName"::text, amount, "balanceAmount", currency::text,
  provider::text, "providerMode"::text, "providerStatus"::text, "paymentKey"::text,
  method::text, "receiptUrl"::text, "termsVersion"::text, "createIdempotencyKey"::text,
  "confirmIdempotencyKey"::text, "cancelIdempotencyKey"::text, "cancelReason"::text,
  to_char(("approvedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("canceledAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("webhookVerifiedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

pub const UPSERT_COMMERCE_ENTITLEMENT_ORDER_SQL: &str = r#"INSERT INTO public.commerce_entitlement
  (id, "userId", "productType", "productId", "sourceOrderId", "grantedAt", "revokedAt", "updatedAt")
VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, COALESCE($6::text::timestamptz, now()), NULL, now())
ON CONFLICT ("userId", "productType", "productId") DO UPDATE SET
  "sourceOrderId" = EXCLUDED."sourceOrderId",
  "grantedAt" = EXCLUDED."grantedAt",
  "revokedAt" = NULL,
  "updatedAt" = now()
WHERE (commerce_entitlement."sourceOrderId" = EXCLUDED."sourceOrderId" AND commerce_entitlement."revokedAt" IS NULL)
  OR ($7::boolean AND commerce_entitlement."revokedAt" IS NOT NULL)"#;

pub const REVOKE_COMMERCE_ENTITLEMENT_BY_ORDER_SQL: &str = r#"UPDATE public.commerce_entitlement
SET "revokedAt" = now(), "updatedAt" = now()
WHERE "userId" = $1::text
  AND "productType" = $2::text
  AND "productId" = $3::text
  AND "sourceOrderId" = $4::text
  AND "revokedAt" IS NULL"#;

pub const INSERT_COMMERCE_PAYMENT_EVENT_SQL: &str = r#"INSERT INTO public.commerce_payment_event
  (id, "orderId", provider, "eventKey", "eventType", verified, "payloadHash", "createdAt")
VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::boolean, $7::text, now())
ON CONFLICT (provider, "eventKey") DO NOTHING
RETURNING id::text"#;

pub const UPSERT_COMMERCE_PRODUCT_PRICE_SQL: &str = r#"INSERT INTO public.commerce_product_price
  (id, "productType", "productId", amount, currency, active, "updatedBy", "createdAt", "updatedAt")
VALUES ($1::text, $2::text, $3::text, $4::int4, 'KRW', $5::boolean, $6::text, now(), now())
ON CONFLICT ("productType", "productId") DO UPDATE SET
  amount = EXCLUDED.amount,
  active = EXCLUDED.active,
  "updatedBy" = EXCLUDED."updatedBy",
  "updatedAt" = now()"#;
