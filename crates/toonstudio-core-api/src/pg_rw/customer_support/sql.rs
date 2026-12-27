#![forbid(unsafe_code)]
//! `public.customer_support_*` PostgreSQL 17 SQL 정본 (자동 DDL·삭제·불변 컬럼 수정 금지).
//!
//! 런타임 최소 권한 ACL 계약 (`scripts/customer-support-database-contract.mjs`):
//! - `customer_support_conversation`, `customer_support_message`, `customer_support_ai_attempt`:
//!   테이블 권한은 `SELECT, INSERT`만 허용 (`DELETE`/`TRUNCATE`/전체 `UPDATE` 금지).
//! - 컬럼 단위 `UPDATE`는 `public.customer_support_conversation`의
//!   `status`, `"aiLease"`, `"aiLeaseUntil"`, `"updatedAt"` 4개 컬럼만 허용.
//! - 시퀀스 `public.customer_support_message_sequence_seq`: `USAGE, SELECT`만 허용.

pub(super) const CHECK_OPERATOR_SQL: &str = r#"
SELECT 1
FROM public."user"
WHERE "id" = $1::text
  AND "status" = 'active'
  AND LOWER("role") IN ('admin', 'operator')
LIMIT 1
"#;

pub(super) const ADVISORY_LOCK_CREATE_SQL: &str =
    r#"SELECT pg_advisory_xact_lock(hashtext('customer-support-create'), hashtext($1::text))"#;

pub(super) const ADVISORY_LOCK_SEND_SQL: &str =
    r#"SELECT pg_advisory_xact_lock(hashtext('customer-support-send'), hashtext($1::text))"#;

pub(super) const ADVISORY_LOCK_AI_BUDGET_SQL: &str =
    r#"SELECT pg_advisory_xact_lock(hashtext('customer-support-ai-budget'))"#;

pub(super) const LOCK_CONVERSATION_SQL: &str = r#"
SELECT
  id::text,
  "ownerId"::text,
  subject::text,
  status::text,
  "aiLease"::text,
  ("aiLeaseUntil" IS NOT NULL AND "aiLeaseUntil" > now()) AS "aiLeaseActive",
  to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.customer_support_conversation
WHERE id = $1::text::uuid
  AND ($2::text IS NULL OR "ownerId" = $2::text)
FOR UPDATE
"#;

pub(super) const LIST_CONVERSATIONS_SQL: &str = r#"
SELECT
  id::text,
  "ownerId"::text,
  subject::text,
  status::text,
  "aiLease"::text,
  ("aiLeaseUntil" IS NOT NULL AND "aiLeaseUntil" > now()) AS "aiLeaseActive",
  to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.customer_support_conversation
WHERE ($1::text IS NULL OR "ownerId" = $1::text)
  AND ($2::text IS NULL OR status = $2::text)
ORDER BY "updatedAt" DESC, id ASC
LIMIT $3::bigint OFFSET $4::bigint
"#;

pub(super) const COUNT_CONVERSATIONS_SQL: &str = r#"
SELECT count(*)::int4
FROM public.customer_support_conversation
WHERE ($1::text IS NULL OR "ownerId" = $1::text)
  AND ($2::text IS NULL OR status = $2::text)
"#;

pub(super) const COUNT_RECENT_CREATED_SQL: &str = r#"
SELECT count(*)::int4
FROM public.customer_support_conversation
WHERE "ownerId" = $1::text
  AND "createdAt" > now() - interval '1 hour'
"#;

pub(super) const INSERT_CONVERSATION_SQL: &str = r#"
INSERT INTO public.customer_support_conversation (id, "ownerId", subject, status)
VALUES ($1::text::uuid, $2::text, $3::text, $4::text)
RETURNING
  id::text,
  "ownerId"::text,
  subject::text,
  status::text,
  "aiLease"::text,
  ("aiLeaseUntil" IS NOT NULL AND "aiLeaseUntil" > now()) AS "aiLeaseActive",
  to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
"#;

pub(super) const UPDATE_CONVERSATION_STATUS_SQL: &str = r#"
UPDATE public.customer_support_conversation
SET status = $2::text, "updatedAt" = now(), "aiLease" = NULL, "aiLeaseUntil" = NULL
WHERE id = $1::text::uuid
"#;

pub(super) const UPDATE_CONVERSATION_SET_LEASE_SQL: &str = r#"
UPDATE public.customer_support_conversation
SET "aiLease" = $2::text::uuid, "aiLeaseUntil" = now() + interval '45 seconds'
WHERE id = $1::text::uuid
"#;

pub(super) const UPDATE_CONVERSATION_CLEAR_LEASE_SQL: &str = r#"
UPDATE public.customer_support_conversation
SET "aiLease" = NULL, "aiLeaseUntil" = NULL, "updatedAt" = now()
WHERE id = $1::text::uuid
"#;

pub(super) const LIST_MESSAGES_DETAIL_SQL: &str = r#"
SELECT
  id::text,
  "conversationId"::text,
  role::text,
  content::text,
  to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.customer_support_message
WHERE "conversationId" = $1::text::uuid
ORDER BY sequence ASC
LIMIT 200
"#;

pub(super) const LIST_MESSAGES_FOR_AI_SQL: &str = r#"
SELECT
  id::text,
  "conversationId"::text,
  role::text,
  content::text,
  to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.customer_support_message
WHERE "conversationId" = $1::text::uuid
ORDER BY sequence ASC
"#;

pub(super) const SELECT_LAST_MESSAGE_ROLE_SQL: &str = r#"
SELECT role::text
FROM public.customer_support_message
WHERE "conversationId" = $1::text::uuid
ORDER BY sequence DESC
LIMIT 1
"#;

pub(super) const FIND_DUPLICATE_MESSAGE_SQL: &str = r#"
SELECT content::text, "senderId"::text
FROM public.customer_support_message
WHERE "conversationId" = $1::text::uuid
  AND "clientMessageId" = $2::text::uuid
LIMIT 1
"#;

pub(super) const COUNT_MESSAGES_SQL: &str = r#"
SELECT count(*)::int4
FROM public.customer_support_message
WHERE "conversationId" = $1::text::uuid
"#;

pub(super) const COUNT_RECENT_SENT_SQL: &str = r#"
SELECT count(*)::int4
FROM public.customer_support_message
WHERE "senderId" = $1::text
  AND "createdAt" > now() - interval '1 hour'
"#;

pub(super) const INSERT_USER_OR_ADMIN_MESSAGE_SQL: &str = r#"
INSERT INTO public.customer_support_message
  (id, "conversationId", "clientMessageId", role, "senderId", content)
VALUES
  ($1::text::uuid, $2::text::uuid, $3::text::uuid, $4::text, $5::text, $6::text)
"#;

pub(super) const INSERT_ASSISTANT_MESSAGE_SQL: &str = r#"
INSERT INTO public.customer_support_message
  (id, "conversationId", "clientMessageId", role, content)
VALUES
  ($1::text::uuid, $2::text::uuid, $3::text::uuid, 'assistant', $4::text)
"#;

pub(super) const COUNT_AI_DAY_ATTEMPTS_SQL: &str = r#"
SELECT
  count(*)::int4 AS total,
  count(*) FILTER (WHERE "ownerId" = $1::text)::int4 AS own,
  COALESCE(sum("reservedTokens"), 0)::text AS tokens
FROM public.customer_support_ai_attempt
WHERE "createdAt" >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
"#;

pub(super) const COUNT_AI_MONTH_ATTEMPTS_SQL: &str = r#"
SELECT
  count(*)::int4 AS total,
  count(*) FILTER (WHERE "ownerId" = $1::text)::int4 AS own,
  COALESCE(sum("reservedTokens"), 0)::text AS tokens
FROM public.customer_support_ai_attempt
WHERE "createdAt" >= date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
"#;

pub(super) const AI_USAGE_SQL: &str = r#"
SELECT
  count(*) FILTER (WHERE "createdAt" >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC')::int4 AS "todayRequests",
  COALESCE(sum("reservedTokens") FILTER (WHERE "createdAt" >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'), 0)::text AS "todayTokens",
  count(*) FILTER (WHERE "createdAt" >= date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC')::int4 AS "monthRequests",
  COALESCE(sum("reservedTokens") FILTER (WHERE "createdAt" >= date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'), 0)::text AS "monthTokens"
FROM public.customer_support_ai_attempt
"#;

pub(super) const INSERT_AI_ATTEMPT_SQL: &str = r#"
INSERT INTO public.customer_support_ai_attempt
  (id, "conversationId", "ownerId", "reservedTokens")
VALUES
  ($1::text::uuid, $2::text::uuid, $3::text, $4::int4)
"#;

#[cfg(test)]
pub(super) const ALL_SQL: [&str; 24] = [
    CHECK_OPERATOR_SQL,
    ADVISORY_LOCK_CREATE_SQL,
    ADVISORY_LOCK_SEND_SQL,
    ADVISORY_LOCK_AI_BUDGET_SQL,
    LOCK_CONVERSATION_SQL,
    LIST_CONVERSATIONS_SQL,
    COUNT_CONVERSATIONS_SQL,
    COUNT_RECENT_CREATED_SQL,
    INSERT_CONVERSATION_SQL,
    UPDATE_CONVERSATION_STATUS_SQL,
    UPDATE_CONVERSATION_SET_LEASE_SQL,
    UPDATE_CONVERSATION_CLEAR_LEASE_SQL,
    LIST_MESSAGES_DETAIL_SQL,
    LIST_MESSAGES_FOR_AI_SQL,
    SELECT_LAST_MESSAGE_ROLE_SQL,
    FIND_DUPLICATE_MESSAGE_SQL,
    COUNT_MESSAGES_SQL,
    COUNT_RECENT_SENT_SQL,
    INSERT_USER_OR_ADMIN_MESSAGE_SQL,
    INSERT_ASSISTANT_MESSAGE_SQL,
    COUNT_AI_DAY_ATTEMPTS_SQL,
    COUNT_AI_MONTH_ATTEMPTS_SQL,
    AI_USAGE_SQL,
    INSERT_AI_ATTEMPT_SQL,
];
