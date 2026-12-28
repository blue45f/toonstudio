#![forbid(unsafe_code)]
//! 관리자 콘솔(`0043` + 기본 테이블 + `0097` + `0125` + `0126`) PostgreSQL 17 SQL 정본.
//!
//! - `0043` 및 기본 테이블 시각 컬럼: naive UTC `timestamp without time zone`
//!   (`timezone('UTC', now())` / `(NULLIF($n::text, '')::timestamptz AT TIME ZONE 'UTC')`,
//!   읽기는 `to_char(col, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`).
//! - `0097`, `0125`, `0126` 시각 컬럼: `timestamptz` (`now()` / `AT TIME ZONE 'UTC'`).
//! - 모든 조회 상수는 비잠금(`FOR SHARE`/`FOR UPDATE` 0건). 자동 DDL·비밀 투영 금지.

macro_rules! ts_naive_utc {
    ($col:expr) => { concat!("to_char(", $col, r#", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#) };
}
macro_rules! ts_tz_utc {
    ($col:expr) => { concat!("to_char((", $col, r#" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#) };
}

// ── 1. 인증·권한 검증 (`"user"`) ────────────────────────────────────────────
pub const SELECT_ACTIVE_USER_AUTH_CLIENT_SQL: &str = r#"SELECT "id"::text, "name"::text, "email"::text, "role"::text, "status"::text, "mergedIntoUserId"::text, COALESCE("sessionVersion", 1)::int4 FROM public."user" WHERE "id" = $1::text AND "mergedIntoUserId" IS NULL AND "deletedAt" IS NULL LIMIT 1"#;
pub const SELECT_ACTIVE_USER_AUTH_FOR_SHARE_SQL: &str = r#"SELECT "id"::text, "name"::text, "email"::text, "role"::text, "status"::text, "mergedIntoUserId"::text, COALESCE("sessionVersion", 1)::int4 FROM public."user" WHERE "id" = $1::text AND "mergedIntoUserId" IS NULL AND "deletedAt" IS NULL LIMIT 1 FOR SHARE"#;

// ── 2. 전역 설정 (`app_setting`) & 감사 로그 (`0043`, naive UTC) ─────────────
pub const SELECT_APP_SETTING_SQL: &str = r#"SELECT "value" FROM public."app_setting" WHERE "key" = $1::text LIMIT 1"#;
pub const ADVISORY_LOCK_APP_SETTING_SQL: &str = r#"SELECT pg_advisory_xact_lock(hashtextextended('app-setting:' || $1::text, 0))"#;
pub const UPSERT_APP_SETTING_UTC_SQL: &str = r#"INSERT INTO public."app_setting" ("key", "value", "updatedAt") VALUES ($1::text, $2::jsonb, timezone('UTC', now())) ON CONFLICT ("key") DO UPDATE SET "value" = EXCLUDED."value", "updatedAt" = timezone('UTC', now())"#;
pub const INSERT_ADMIN_AUDIT_LOG_UTC_SQL: &str = r#"INSERT INTO public."admin_audit_logs" ("id", "adminId", "adminEmail", "action", "targetType", "targetId", "details", "createdAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::jsonb, timezone('UTC', now()))"#;
pub const LIST_ADMIN_AUDIT_LOGS_SQL: &str = concat!(
    r#"SELECT "id"::text, "adminId"::text, "adminEmail"::text, "action"::text, "targetType"::text, "targetId"::text, "details", "#,
    ts_naive_utc!(r#""createdAt""#),
    r#" FROM public."admin_audit_logs" WHERE ($1::text IS NULL OR "action" = $1::text) AND ($2::text IS NULL OR "adminId" = $2::text) AND ($3::text IS NULL OR lower("action") LIKE $3::text ESCAPE '\' OR lower(COALESCE("adminEmail", '')) LIKE $3::text ESCAPE '\' OR lower("targetType") LIKE $3::text ESCAPE '\') ORDER BY "createdAt" DESC, "id" DESC LIMIT $4::int8"#,
);

// ── 3. 대시보드·시스템 헬스·세션 전체 무효화 (base tables, naive UTC) ───────
pub const HEALTH_PING_SQL: &str = "SELECT 1::int4";
pub const DASHBOARD_COUNTS_SQL: &str = concat!(
    r#"SELECT (SELECT count(*)::int8 FROM public."user")::int8, (SELECT count(*)::int8 FROM public."user" WHERE "role" = 'admin')::int8, (SELECT count(*)::int8 FROM public."user" WHERE "role" = 'creator')::int8, (SELECT count(*)::int8 FROM public."fan_post")::int8, (SELECT count(*)::int8 FROM public."fan_post_reply")::int8, (SELECT count(*)::int8 FROM public."review_reply")::int8, (SELECT count(*)::int8 FROM public."review")::int8, (SELECT count(*)::int8 FROM public."monetization_plan")::int8, (SELECT count(*)::int8 FROM public."monetization_plan" WHERE "isActive" = true)::int8, (SELECT count(*)::int8 FROM public."creator_campaign")::int8, "#,
    ts_naive_utc!(r#"timezone('UTC', now())"#),
);
pub const DASHBOARD_ACTIVE_USERS_SQL: &str = r#"SELECT count(DISTINCT "userId")::int8 FROM (
  SELECT "userId" FROM public."review" WHERE "createdAt" >= (timezone('UTC', now()) - make_interval(days => $1::int4))
  UNION ALL SELECT "userId" FROM public."fan_post" WHERE "createdAt" >= (timezone('UTC', now()) - make_interval(days => $1::int4))
  UNION ALL SELECT "userId" FROM public."fan_post_reply" WHERE "createdAt" >= (timezone('UTC', now()) - make_interval(days => $1::int4))
  UNION ALL SELECT "userId" FROM public."rating" WHERE "updatedAt" >= (timezone('UTC', now()) - make_interval(days => $1::int4))
  UNION ALL SELECT "userId" FROM public."collection" WHERE "createdAt" >= (timezone('UTC', now()) - make_interval(days => $1::int4))
) AS active_users"#;
pub const DASHBOARD_ACTIVITY_COUNTS_SQL: &str = r#"SELECT (
  (SELECT count(*)::int8 FROM public."review" WHERE "createdAt" >= (timezone('UTC', now()) - make_interval(days => $1::int4))) +
  (SELECT count(*)::int8 FROM public."fan_post" WHERE "createdAt" >= (timezone('UTC', now()) - make_interval(days => $1::int4))) +
  (SELECT count(*)::int8 FROM public."fan_post_reply" WHERE "createdAt" >= (timezone('UTC', now()) - make_interval(days => $1::int4))) +
  (SELECT count(*)::int8 FROM public."review_reply" WHERE "createdAt" >= (timezone('UTC', now()) - make_interval(days => $1::int4))) +
  (SELECT count(*)::int8 FROM public."rating" WHERE "updatedAt" >= (timezone('UTC', now()) - make_interval(days => $1::int4)))
)::int8"#;
pub const DASHBOARD_REVENUE_SUMMARY_SQL: &str = r#"SELECT
  COALESCE(sum(CASE WHEN "status" = 'pending' THEN "amountCents" ELSE 0 END), 0)::int8,
  COALESCE(sum(CASE WHEN "status" = 'approved' THEN "amountCents" ELSE 0 END), 0)::int8,
  COALESCE(sum(CASE WHEN "status" = 'paid' THEN "amountCents" ELSE 0 END), 0)::int8,
  COALESCE(sum(CASE WHEN "status" = 'rejected' THEN "amountCents" ELSE 0 END), 0)::int8,
  COALESCE(sum(CASE WHEN "status" = 'revoked' THEN "amountCents" ELSE 0 END), 0)::int8,
  COALESCE(sum(CASE WHEN "status" = 'pending' THEN 1 ELSE 0 END), 0)::int8,
  COALESCE(sum(CASE WHEN "status" = 'approved' THEN 1 ELSE 0 END), 0)::int8,
  COALESCE(sum(CASE WHEN "status" = 'paid' THEN 1 ELSE 0 END), 0)::int8,
  COALESCE(sum(CASE WHEN "status" = 'rejected' THEN 1 ELSE 0 END), 0)::int8,
  COALESCE(sum(CASE WHEN "status" = 'revoked' THEN 1 ELSE 0 END), 0)::int8
FROM public."revenue_ledger" WHERE "createdAt" >= (timezone('UTC', now()) - make_interval(days => $1::int4))"#;
pub const HEALTH_COUNTS_SQL: &str = concat!(
    r#"SELECT (SELECT count(*)::int8 FROM public."user")::int8, (SELECT count(*)::int8 FROM public."review")::int8, (SELECT count(*)::int8 FROM public."fan_post")::int8, (SELECT count(*)::int8 FROM public."revenue_ledger")::int8, "#,
    ts_naive_utc!(r#"timezone('UTC', now())"#),
);
pub const BUMP_ALL_USERS_SESSION_VERSION_SQL: &str = r#"UPDATE public."user" SET "sessionVersion" = GREATEST(COALESCE("sessionVersion", 1), 1) + 1"#;
pub const DELETE_ALL_SESSIONS_SQL: &str = r#"DELETE FROM public."session""#;

// ── 4. 회원 관리 (`"user"`, `account`, `account_merge`, `0097`) ─────────────
macro_rules! list_users_select {
    ($order:expr) => {
        concat!(
            r#"SELECT u."id"::text, u."name"::text, COALESCE(u."email", '')::text, u."role"::text, u."status"::text, "#,
            ts_naive_utc!(r#"u."suspendedAt""#), r#", u."suspensionReason"::text, "#,
            ts_naive_utc!(r#"u."deletedAt""#), r#", "#, ts_naive_utc!(r#"u."createdAt""#),
            r#", (SELECT count(*)::int8 FROM public."fan_post" p WHERE p."userId" = u."id")::int8, (SELECT count(*)::int8 FROM public."review" r WHERE r."userId" = u."id")::int8 FROM public."user" AS u WHERE ($1::text IS NULL OR lower(COALESCE(u."name", '')) LIKE $1::text ESCAPE '\' OR lower(COALESCE(u."email", '')) LIKE $1::text ESCAPE '\' OR lower(u."id") LIKE $1::text ESCAPE '\') AND ($2::text IS NULL OR u."role" = $2::text) AND ($3::text IS NULL OR u."status" = $3::text) ORDER BY "#,
            $order, r#", u."id" DESC LIMIT $4::int8 OFFSET $5::int8"#,
        )
    };
}
pub const LIST_USERS_CREATED_DESC_SQL: &str = list_users_select!(r#"u."createdAt" DESC NULLS LAST"#);
pub const LIST_USERS_CREATED_ASC_SQL: &str = list_users_select!(r#"u."createdAt" ASC NULLS LAST"#);
pub const LIST_USERS_NAME_DESC_SQL: &str = list_users_select!(r#"lower(COALESCE(u."name", u."email", u."id")) DESC"#);
pub const LIST_USERS_NAME_ASC_SQL: &str = list_users_select!(r#"lower(COALESCE(u."name", u."email", u."id")) ASC"#);
pub const COUNT_USERS_SQL: &str = r#"SELECT count(*)::int8 FROM public."user" AS u WHERE ($1::text IS NULL OR lower(COALESCE(u."name", '')) LIKE $1::text ESCAPE '\' OR lower(COALESCE(u."email", '')) LIKE $1::text ESCAPE '\' OR lower(u."id") LIKE $1::text ESCAPE '\') AND ($2::text IS NULL OR u."role" = $2::text) AND ($3::text IS NULL OR u."status" = $3::text)"#;
pub const SELECT_USER_DETAILS_SQL: &str = concat!(
    r#"SELECT "id"::text, "name"::text, COALESCE("email", '')::text, "role"::text, "status"::text, "mergedIntoUserId"::text, "#,
    ts_naive_utc!(r#""suspendedAt""#), r#", "suspensionReason"::text, "#,
    ts_naive_utc!(r#""deletedAt""#), r#", "#, ts_naive_utc!(r#""createdAt""#),
    r#", "bio"::text FROM public."user" WHERE "id" = $1::text LIMIT 1"#,
);
pub const SELECT_USER_ACTIVITY_COUNTS_SQL: &str = r#"SELECT (SELECT count(*)::int8 FROM public."review" WHERE "userId" = $1::text)::int8, (SELECT count(*)::int8 FROM public."fan_post" WHERE "userId" = $1::text)::int8, (SELECT count(*)::int8 FROM public."rating" WHERE "userId" = $1::text)::int8, (SELECT COALESCE(sum("amountCents"), 0)::int8 FROM public."revenue_ledger" WHERE "payerId" = $1::text AND "status" = 'paid')::int8"#;
pub const SELECT_USER_LINKED_PROVIDERS_SQL: &str = r#"SELECT DISTINCT "provider"::text FROM public."account" WHERE "userId" = $1::text ORDER BY "provider"::text ASC"#;
pub const SELECT_USER_MERGE_HISTORY_SQL: &str = concat!(
    r#"SELECT "id"::text, "sourceUserId"::text, "targetUserId"::text, "status"::text, "summary", "#,
    ts_naive_utc!(r#""createdAt""#), r#", "#, ts_naive_utc!(r#""completedAt""#),
    r#" FROM public."account_merge" WHERE "sourceUserId" = $1::text OR "targetUserId" = $1::text ORDER BY "createdAt" DESC, "id" DESC LIMIT 20"#,
);
pub const LOCK_USER_FOR_UPDATE_SQL: &str = r#"SELECT "id"::text, "role"::text, "status"::text FROM public."user" WHERE "id" = $1::text FOR UPDATE"#;
pub const UPDATE_USER_ROLE_SQL: &str = r#"UPDATE public."user" SET "role" = $1::text WHERE "id" = $2::text AND "status" <> 'merged' AND "status" <> 'deleted' AND "mergedIntoUserId" IS NULL AND "deletedAt" IS NULL RETURNING "id"::text"#;
pub const UPDATE_USER_STATUS_ACTIVE_SQL: &str = concat!(
    r#"UPDATE public."user" SET "status" = 'active', "suspendedAt" = NULL, "suspensionReason" = NULL, "sessionVersion" = GREATEST(COALESCE("sessionVersion", 1), 1) + 1 WHERE "id" = $1::text AND "status" <> 'merged' AND "status" <> 'deleted' AND "mergedIntoUserId" IS NULL AND "deletedAt" IS NULL RETURNING "id"::text, "status"::text, "#,
    ts_naive_utc!(r#""suspendedAt""#), r#", "suspensionReason"::text, "#, ts_naive_utc!(r#""deletedAt""#),
);
pub const UPDATE_USER_STATUS_SUSPENDED_SQL: &str = concat!(
    r#"UPDATE public."user" SET "status" = 'suspended', "suspendedAt" = timezone('UTC', now()), "suspensionReason" = $1::text, "sessionVersion" = GREATEST(COALESCE("sessionVersion", 1), 1) + 1 WHERE "id" = $2::text AND "status" <> 'merged' AND "status" <> 'deleted' AND "mergedIntoUserId" IS NULL AND "deletedAt" IS NULL RETURNING "id"::text, "status"::text, "#,
    ts_naive_utc!(r#""suspendedAt""#), r#", "suspensionReason"::text, "#, ts_naive_utc!(r#""deletedAt""#),
);
pub const EXPORT_USERS_CSV_SQL: &str = concat!(
    r#"SELECT "id"::text, "name"::text, COALESCE("email", '')::text, "role"::text, "status"::text, "#,
    ts_naive_utc!(r#""createdAt""#), r#" FROM public."user" ORDER BY "createdAt" DESC NULLS LAST, "id" DESC LIMIT 5000"#,
);

// `0097_admin_member_test_accounts.sql` (`timestamptz`)
pub const SELECT_USER_TEST_ACCOUNT_FLAGS_SQL: &str = r#"SELECT "userId"::text, "isTestAccount"::bool FROM public."admin_member_test_accounts" WHERE "userId" = ANY($1::text[])"#;
pub const SELECT_USER_TEST_ACCOUNT_BY_ID_SQL: &str = concat!(
    r#"SELECT "isTestAccount"::bool, "#, ts_tz_utc!(r#""updatedAt""#),
    r#" FROM public."admin_member_test_accounts" WHERE "userId" = $1::text LIMIT 1"#,
);
pub const UPSERT_USER_TEST_ACCOUNT_SQL: &str = r#"INSERT INTO public."admin_member_test_accounts" ("userId", "isTestAccount", "reason", "updatedBy", "updatedAt") VALUES ($1::text, $2::bool, $3::text, $4::text, now()) ON CONFLICT ("userId") DO UPDATE SET "isTestAccount" = EXCLUDED."isTestAccount", "reason" = EXCLUDED."reason", "updatedBy" = EXCLUDED."updatedBy", "updatedAt" = now() WHERE public."admin_member_test_accounts"."userId" = $1::text AND public."admin_member_test_accounts"."isTestAccount" = $5::bool RETURNING "userId"::text, "isTestAccount"::bool"#;

// ── 5. 요금 플랜·수익 원장·캠페인 (base + `0043`, naive UTC) ────────────────
macro_rules! plan_cols {
    () => {
        concat!(
            r#""id"::text, "code"::text, "name"::text, "description"::text, "intervalDays"::int4, "currency"::text, "priceCents"::int8, "perks", "isActive"::bool, "#,
            ts_naive_utc!(r#""createdAt""#), r#", "#, ts_naive_utc!(r#""updatedAt""#),
        )
    };
}
pub const LIST_PLANS_SQL: &str = concat!("SELECT ", plan_cols!(), r#" FROM public."monetization_plan" ORDER BY "updatedAt" DESC NULLS LAST, "id" DESC"#);
pub const SELECT_PLAN_BY_ID_SQL: &str = r#"SELECT "id"::text FROM public."monetization_plan" WHERE "id" = $1::text LIMIT 1"#;
pub const SELECT_PLAN_BY_CODE_SQL: &str = r#"SELECT "id"::text FROM public."monetization_plan" WHERE "code" = $1::text LIMIT 1"#;
pub const SELECT_PLAN_BY_CODE_EXCLUDING_ID_SQL: &str = r#"SELECT "id"::text FROM public."monetization_plan" WHERE "code" = $1::text AND "id" <> $2::text LIMIT 1"#;
pub const INSERT_PLAN_SQL: &str = concat!(
    r#"INSERT INTO public."monetization_plan" ("id", "code", "name", "description", "intervalDays", "currency", "priceCents", "perks", "isActive", "createdAt", "updatedAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::int4, $6::text, $7::int8, $8::jsonb, $9::bool, timezone('UTC', now()), timezone('UTC', now())) RETURNING "#,
    plan_cols!(),
);
pub const UPDATE_PLAN_SQL: &str = concat!(
    r#"UPDATE public."monetization_plan" SET "code" = $2::text, "name" = $3::text, "description" = $4::text, "intervalDays" = $5::int4, "currency" = $6::text, "priceCents" = $7::int8, "perks" = $8::jsonb, "isActive" = $9::bool, "updatedAt" = timezone('UTC', now()) WHERE "id" = $1::text RETURNING "#,
    plan_cols!(),
);
pub const REVENUE_PERIOD_SUMMARY_SQL: &str = concat!(
    r#"SELECT COALESCE(sum(CASE WHEN "status" = 'pending' THEN "amountCents" ELSE 0 END), 0)::int8, COALESCE(sum(CASE WHEN "status" = 'approved' THEN "amountCents" ELSE 0 END), 0)::int8, COALESCE(sum(CASE WHEN "status" = 'paid' THEN "amountCents" ELSE 0 END), 0)::int8, COALESCE(sum(CASE WHEN "status" = 'rejected' THEN "amountCents" ELSE 0 END), 0)::int8, COALESCE(sum(CASE WHEN "status" = 'revoked' THEN "amountCents" ELSE 0 END), 0)::int8, COALESCE(sum(CASE WHEN "status" = 'pending' THEN 1 ELSE 0 END), 0)::int8, COALESCE(sum(CASE WHEN "status" = 'approved' THEN 1 ELSE 0 END), 0)::int8, COALESCE(sum(CASE WHEN "status" = 'paid' THEN 1 ELSE 0 END), 0)::int8, COALESCE(sum(CASE WHEN "status" = 'rejected' THEN 1 ELSE 0 END), 0)::int8, COALESCE(sum(CASE WHEN "status" = 'revoked' THEN 1 ELSE 0 END), 0)::int8, "#,
    ts_naive_utc!(r#"timezone('UTC', now()) - make_interval(days => $1::int4)"#), r#", "#,
    ts_naive_utc!(r#"timezone('UTC', now())"#),
    r#" FROM public."revenue_ledger" WHERE "createdAt" >= (timezone('UTC', now()) - make_interval(days => $1::int4))"#,
);
pub const REVENUE_BY_PLAN_SQL: &str = r#"SELECT r."planId"::text, max(p."name")::text, count(*)::int8, COALESCE(sum(r."amountCents"), 0)::int8 FROM public."revenue_ledger" AS r LEFT JOIN public."monetization_plan" AS p ON p."id" = r."planId" WHERE r."createdAt" >= (timezone('UTC', now()) - make_interval(days => $1::int4)) GROUP BY r."planId" ORDER BY COALESCE(sum(r."amountCents"), 0)::int8 DESC, r."planId" ASC NULLS LAST LIMIT 10"#;

macro_rules! revenue_cols {
    () => {
        concat!(
            r#""id"::text, "status"::text, "kind"::text, "amountCents"::int8, "currency"::text, "planId"::text, "campaignId"::text, "payerId"::text, "recipientId"::text, "reviewedBy"::text, "#,
            ts_naive_utc!(r#""reviewedAt""#), r#", "reviewNote"::text, "#, ts_naive_utc!(r#""settledAt""#), r#", "#, ts_naive_utc!(r#""createdAt""#), r#", "metadata""#,
        )
    };
}
pub const LIST_REVENUE_EVENTS_SQL: &str = concat!("SELECT ", revenue_cols!(), r#" FROM public."revenue_ledger" WHERE "createdAt" >= (timezone('UTC', now()) - make_interval(days => $1::int4)) AND ($2::text IS NULL OR "status" = $2::text) ORDER BY "createdAt" DESC, "id" DESC LIMIT 24"#);
pub const LOCK_REVENUE_EVENT_FOR_UPDATE_SQL: &str = r#"SELECT "id"::text, "status"::text FROM public."revenue_ledger" WHERE "id" = $1::text FOR UPDATE"#;
pub const UPDATE_REVENUE_STATUS_SQL: &str = concat!(
    r#"UPDATE public."revenue_ledger" SET "status" = $2::text, "reviewedBy" = $3::text, "reviewedAt" = timezone('UTC', now()), "reviewNote" = CASE WHEN $4::bool THEN $5::text ELSE "reviewNote" END, "settledAt" = CASE WHEN $2::text = 'paid' THEN "settledAt" ELSE NULL END WHERE "id" = $1::text RETURNING "#,
    revenue_cols!(),
);
pub const UPDATE_REVENUE_SETTLE_SQL: &str = concat!(
    r#"UPDATE public."revenue_ledger" SET "settledAt" = COALESCE((NULLIF($2::text, '')::timestamptz AT TIME ZONE 'UTC'), timezone('UTC', now())), "reviewedBy" = $3::text, "reviewedAt" = timezone('UTC', now()), "reviewNote" = CASE WHEN $4::bool THEN $5::text ELSE "reviewNote" END WHERE "id" = $1::text RETURNING "#,
    revenue_cols!(),
);
pub const EXPORT_REVENUE_CSV_SQL: &str = concat!(
    r#"SELECT "id"::text, "payerId"::text, "recipientId"::text, "kind"::text, "status"::text, "amountCents"::int8, "currency"::text, "#,
    ts_naive_utc!(r#""settledAt""#), r#", "#, ts_naive_utc!(r#""createdAt""#),
    r#" FROM public."revenue_ledger" ORDER BY "createdAt" DESC NULLS LAST, "id" DESC LIMIT 5000"#,
);

macro_rules! campaign_raised_subquery {
    () => { r#"(SELECT COALESCE(sum(rl."amountCents"), 0)::int8 FROM public."revenue_ledger" AS rl WHERE rl."campaignId" = public."creator_campaign"."id" AND rl."status" = 'paid' AND rl."currency" = 'KRW')::int8"# };
}
pub const LIST_CAMPAIGNS_SQL: &str = concat!(
    r#"SELECT c."id"::text, c."creatorId"::text, c."titleId"::text, c."planId"::text, c."title"::text, c."description"::text, c."targetAmountCents"::int8, (SELECT COALESCE(sum(rl."amountCents"), 0)::int8 FROM public."revenue_ledger" AS rl WHERE rl."campaignId" = c."id" AND rl."status" = 'paid' AND rl."currency" = 'KRW')::int8, c."isActive"::bool, "#,
    ts_naive_utc!(r#"c."startsAt""#), r#", "#, ts_naive_utc!(r#"c."endsAt""#), r#", "#, ts_naive_utc!(r#"c."createdAt""#), r#", "#, ts_naive_utc!(r#"c."updatedAt""#),
    r#", u."name"::text, u."email"::text, p."name"::text, p."code"::text FROM public."creator_campaign" AS c LEFT JOIN public."user" AS u ON u."id" = c."creatorId" LEFT JOIN public."monetization_plan" AS p ON p."id" = c."planId" WHERE ($1::text IS NULL OR c."creatorId" = $1::text) AND ($2::bool IS NULL OR c."isActive" = $2::bool) AND ($3::text IS NULL OR lower(c."title") LIKE $3::text ESCAPE '\') ORDER BY c."updatedAt" DESC NULLS LAST, c."id" DESC"#,
);
pub const SELECT_CREATOR_EXISTS_SQL: &str = r#"SELECT 1::int4 WHERE EXISTS (SELECT 1 FROM public."creator_profile" WHERE "userId" = $1::text) OR EXISTS (SELECT 1 FROM public."user" WHERE "id" = $1::text AND "role" = 'creator' AND "status" <> 'merged' AND "mergedIntoUserId" IS NULL AND "deletedAt" IS NULL)"#;
pub const SELECT_CAMPAIGN_BY_ID_SQL: &str = r#"SELECT "id"::text FROM public."creator_campaign" WHERE "id" = $1::text LIMIT 1"#;
pub const LOCK_CAMPAIGN_FOR_UPDATE_SQL: &str = r#"SELECT "id"::text FROM public."creator_campaign" WHERE "id" = $1::text FOR UPDATE"#;
pub const CHECK_CAMPAIGN_HAS_REVENUE_SQL: &str = r#"SELECT 1::int4 FROM public."revenue_ledger" WHERE "campaignId" = $1::text LIMIT 1"#;
pub const INSERT_CAMPAIGN_SQL: &str = concat!(
    r#"INSERT INTO public."creator_campaign" ("id", "creatorId", "titleId", "planId", "title", "description", "targetAmountCents", "raisedAmountCents", "isActive", "startsAt", "endsAt", "createdAt", "updatedAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::int8, 0, $8::bool, (NULLIF($9::text, '')::timestamptz AT TIME ZONE 'UTC'), (NULLIF($10::text, '')::timestamptz AT TIME ZONE 'UTC'), timezone('UTC', now()), timezone('UTC', now())) RETURNING "id"::text, "creatorId"::text, "titleId"::text, "planId"::text, "title"::text, "description"::text, "targetAmountCents"::int8, "#,
    campaign_raised_subquery!(), r#", "isActive"::bool, "#,
    ts_naive_utc!(r#""startsAt""#), r#", "#, ts_naive_utc!(r#""endsAt""#), r#", "#, ts_naive_utc!(r#""createdAt""#), r#", "#, ts_naive_utc!(r#""updatedAt""#),
);
pub const UPDATE_CAMPAIGN_SQL: &str = concat!(
    r#"UPDATE public."creator_campaign" SET "creatorId" = $2::text, "titleId" = $3::text, "planId" = $4::text, "title" = $5::text, "description" = $6::text, "targetAmountCents" = $7::int8, "isActive" = $8::bool, "startsAt" = (NULLIF($9::text, '')::timestamptz AT TIME ZONE 'UTC'), "endsAt" = (NULLIF($10::text, '')::timestamptz AT TIME ZONE 'UTC'), "updatedAt" = timezone('UTC', now()) WHERE "id" = $1::text RETURNING "id"::text, "creatorId"::text, "titleId"::text, "planId"::text, "title"::text, "description"::text, "targetAmountCents"::int8, "#,
    campaign_raised_subquery!(), r#", "isActive"::bool, "#,
    ts_naive_utc!(r#""startsAt""#), r#", "#, ts_naive_utc!(r#""endsAt""#), r#", "#, ts_naive_utc!(r#""createdAt""#), r#", "#, ts_naive_utc!(r#""updatedAt""#),
);
pub const DELETE_CAMPAIGN_SQL: &str = r#"DELETE FROM public."creator_campaign" WHERE "id" = $1::text RETURNING "id"::text"#;

// ── 6. `0043` 모더레이션·프로모션·공지·보안·신고 (naive UTC) ────────────────
pub const LIST_BANNED_WORDS_SQL: &str = concat!(r#"SELECT "id"::text, "word"::text, "category"::text, "createdBy"::text, "#, ts_naive_utc!(r#""createdAt""#), r#" FROM public."admin_banned_words" ORDER BY "createdAt" DESC, "id" DESC"#);
pub const INSERT_BANNED_WORD_SQL: &str = r#"INSERT INTO public."admin_banned_words" ("id", "word", "category", "createdBy", "createdAt") VALUES ($1::text, $2::text, $3::text, $4::text, timezone('UTC', now())) ON CONFLICT ("word") DO NOTHING RETURNING "id"::text, "word"::text, "category"::text"#;
pub const DELETE_BANNED_WORD_SQL: &str = r#"DELETE FROM public."admin_banned_words" WHERE "id" = $1::text RETURNING "id"::text"#;
pub const LIST_PROMOS_SQL: &str = concat!(r#"SELECT "id"::text, "code"::text, "discountType"::text, "discountValue"::int4, "maxUses"::int4, "usedCount"::int4, "isActive"::bool, "#, ts_naive_utc!(r#""expiresAt""#), r#", "#, ts_naive_utc!(r#""createdAt""#), r#" FROM public."admin_promos" ORDER BY "createdAt" DESC, "id" DESC"#);
pub const UPSERT_PROMO_SQL: &str = r#"INSERT INTO public."admin_promos" ("id", "code", "discountType", "discountValue", "maxUses", "usedCount", "isActive", "expiresAt", "createdAt") VALUES ($1::text, $2::text, $3::text, $4::int4, $5::int4, 0, $6::bool, (NULLIF($7::text, '')::timestamptz AT TIME ZONE 'UTC'), timezone('UTC', now())) ON CONFLICT ("code") DO UPDATE SET "discountType" = EXCLUDED."discountType", "discountValue" = EXCLUDED."discountValue", "maxUses" = EXCLUDED."maxUses", "isActive" = EXCLUDED."isActive", "expiresAt" = EXCLUDED."expiresAt" RETURNING "id"::text"#;
pub const TOGGLE_PROMO_SQL: &str = r#"UPDATE public."admin_promos" SET "isActive" = NOT "isActive" WHERE "id" = $1::text RETURNING "id"::text, "isActive"::bool"#;
pub const DELETE_PROMO_SQL: &str = r#"DELETE FROM public."admin_promos" WHERE "id" = $1::text RETURNING "id"::text"#;
pub const LIST_ANNOUNCEMENTS_SQL: &str = concat!(r#"SELECT "id"::text, "title"::text, "content"::text, "level"::text, "placement"::text, "targetRole"::text, "isActive"::bool, "#, ts_naive_utc!(r#""startsAt""#), r#", "#, ts_naive_utc!(r#""endsAt""#), r#", "#, ts_naive_utc!(r#""createdAt""#), r#" FROM public."admin_announcements" ORDER BY "createdAt" DESC, "id" DESC"#);
pub const UPSERT_ANNOUNCEMENT_SQL: &str = r#"INSERT INTO public."admin_announcements" ("id", "title", "content", "level", "placement", "targetRole", "isActive", "startsAt", "endsAt", "createdBy", "createdAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::bool, (NULLIF($8::text, '')::timestamptz AT TIME ZONE 'UTC'), (NULLIF($9::text, '')::timestamptz AT TIME ZONE 'UTC'), $10::text, timezone('UTC', now())) ON CONFLICT ("id") DO UPDATE SET "title" = EXCLUDED."title", "content" = EXCLUDED."content", "level" = EXCLUDED."level", "placement" = EXCLUDED."placement", "targetRole" = EXCLUDED."targetRole", "isActive" = EXCLUDED."isActive", "startsAt" = EXCLUDED."startsAt", "endsAt" = EXCLUDED."endsAt" RETURNING "id"::text"#;
pub const TOGGLE_ANNOUNCEMENT_SQL: &str = r#"UPDATE public."admin_announcements" SET "isActive" = NOT "isActive" WHERE "id" = $1::text RETURNING "id"::text, "isActive"::bool"#;
pub const DELETE_ANNOUNCEMENT_SQL: &str = r#"DELETE FROM public."admin_announcements" WHERE "id" = $1::text RETURNING "id"::text"#;
pub const LIST_SECURITY_IP_RULES_SQL: &str = concat!(r#"SELECT "id"::text, "ipAddress"::text, "reason"::text, "action"::text, "#, ts_naive_utc!(r#""createdAt""#), r#" FROM public."admin_security_policies" ORDER BY "createdAt" DESC, "id" DESC"#);
pub const INSERT_SECURITY_IP_RULE_SQL: &str = r#"INSERT INTO public."admin_security_policies" ("id", "ipAddress", "reason", "action", "createdBy", "createdAt") VALUES ($1::text, $2::text, $3::text, 'block', $4::text, timezone('UTC', now())) ON CONFLICT ("ipAddress") DO NOTHING RETURNING "id"::text, "reason"::text"#;
pub const SELECT_SECURITY_IP_RULE_BY_IP_SQL: &str = r#"SELECT "id"::text, "reason"::text FROM public."admin_security_policies" WHERE "ipAddress" = $1::text LIMIT 1"#;
pub const DELETE_SECURITY_IP_RULE_SQL: &str = r#"DELETE FROM public."admin_security_policies" WHERE "id" = $1::text RETURNING "id"::text"#;
pub const LIST_CONTENT_REPORTS_SQL: &str = concat!(
    r#"SELECT r."id"::text, r."reporterId"::text, u."name"::text, u."email"::text, r."targetType"::text, r."targetId"::text, r."reason"::text, r."status"::text, r."resolutionNote"::text, r."resolvedBy"::text, "#,
    ts_naive_utc!(r#"r."resolvedAt""#), r#", "#, ts_naive_utc!(r#"r."createdAt""#),
    r#" FROM public."admin_content_reports" AS r LEFT JOIN public."user" AS u ON u."id" = r."reporterId" WHERE ($1::text IS NULL OR r."status" = $1::text) ORDER BY r."createdAt" DESC, r."id" DESC LIMIT $2::int8"#,
);
pub const RESOLVE_CONTENT_REPORT_SQL: &str = r#"UPDATE public."admin_content_reports" SET "status" = $1::text, "resolvedBy" = $2::text, "resolvedAt" = timezone('UTC', now()), "resolutionNote" = $3::text WHERE "id" = $4::text AND "status" = 'pending' RETURNING "id"::text, "status"::text"#;
pub const BENCH_COUNT_COMMUNITY_POSTS_SQL: &str = r#"SELECT "id"::text FROM public."fan_post" ORDER BY "createdAt" DESC NULLS LAST, "id" DESC LIMIT 100"#;

// ── 7. `0125_admin_cloud_workboard.sql` (`timestamptz`) ─────────────────────
pub const SELECT_CLOUD_WORKBOARD_SQL: &str = concat!(r#"SELECT "revision"::int8, "payload", "#, ts_tz_utc!(r#""stored_at""#), r#" FROM public."admin_cloud_workboard" WHERE "owner_user_id" = $1::text AND "board_id" = $2::text LIMIT 1"#);
pub const UPSERT_CLOUD_WORKBOARD_SQL: &str = concat!(r#"INSERT INTO public."admin_cloud_workboard" ("owner_user_id", "board_id", "revision", "payload", "stored_at") VALUES ($1::text, $2::text, $3::int8, $4::jsonb, now()) ON CONFLICT ("owner_user_id", "board_id") DO UPDATE SET "revision" = EXCLUDED."revision", "payload" = EXCLUDED."payload", "stored_at" = now() RETURNING "revision"::int8, "#, ts_tz_utc!(r#""stored_at""#));
pub const SELECT_CLOUD_WORKBOARD_RECEIPT_SQL: &str = r#"SELECT "request_digest"::text, "accepted_revision"::int8 FROM public."admin_cloud_workboard_receipt" WHERE "owner_user_id" = $1::text AND "mutation_id" = $2::text::uuid LIMIT 1"#;
pub const INSERT_CLOUD_WORKBOARD_AUDIT_SQL: &str = r#"INSERT INTO public."admin_cloud_workboard_audit" ("owner_user_id", "board_id", "revision", "actor_user_id", "mutation_id", "before_digest", "after_digest", "task_count", "occurred_at") VALUES ($1::text, $2::text, $3::int8, $4::text, $5::text::uuid, $6::text, $7::text, $8::int4, now())"#;
pub const INSERT_CLOUD_WORKBOARD_RECEIPT_SQL: &str = r#"INSERT INTO public."admin_cloud_workboard_receipt" ("owner_user_id", "board_id", "mutation_id", "request_digest", "accepted_revision") VALUES ($1::text, $2::text, $3::text::uuid, $4::text, $5::int8)"#;

// ── 8. `0126_admin_ai_operations.sql` (`timestamptz`) ───────────────────────
pub const SELECT_AI_OPERATIONS_BOARD_SQL: &str = concat!(r#"SELECT "revision"::int4, "payload", "#, ts_tz_utc!(r#""updated_at""#), r#" FROM public."admin_ai_operations_board" WHERE "id" = 1 LIMIT 1"#);
pub const SELECT_AI_OPERATIONS_BOARD_FOR_UPDATE_SQL: &str = concat!(r#"SELECT "revision"::int4, "payload", "#, ts_tz_utc!(r#""updated_at""#), r#" FROM public."admin_ai_operations_board" WHERE "id" = 1 FOR UPDATE"#);
pub const UPDATE_AI_OPERATIONS_BOARD_SQL: &str = concat!(r#"UPDATE public."admin_ai_operations_board" SET "revision" = $1::int4, "payload" = $2::jsonb, "updated_at" = now() WHERE "id" = 1 RETURNING "revision"::int4, "#, ts_tz_utc!(r#""updated_at""#));
pub const SELECT_AI_OPERATIONS_RECEIPT_SQL: &str = r#"SELECT "request_digest"::text, "accepted_revision"::int4 FROM public."admin_ai_operations_receipt" WHERE "actor_user_id" = $1::text AND "mutation_id" = $2::text::uuid LIMIT 1"#;
pub const INSERT_AI_OPERATIONS_AUDIT_SQL: &str = r#"INSERT INTO public."admin_ai_operations_audit" ("revision", "actor_user_id", "before_digest", "after_digest", "occurred_at") VALUES ($1::int4, $2::text, $3::text, $4::text, now())"#;
pub const INSERT_AI_OPERATIONS_RECEIPT_SQL: &str = r#"INSERT INTO public."admin_ai_operations_receipt" ("actor_user_id", "mutation_id", "request_digest", "accepted_revision") VALUES ($1::text, $2::text::uuid, $3::text, $4::int4)"#;

// ── 9. 비잠금 스키마 준비 상태 프로브 (`WHERE FALSE`, 자동 DDL 없음) ────────
pub const ADMIN_0043_READINESS_SQL: &str = r#"SELECT a."id", a."adminId", a."adminEmail", a."action", a."targetType", a."targetId", a."details", a."createdAt", bw."id", bw."word", bw."category", bw."createdBy", bw."createdAt", pr."id", pr."code", pr."discountType", pr."discountValue", pr."maxUses", pr."usedCount", pr."isActive", pr."expiresAt", pr."createdAt", an."id", an."title", an."content", an."level", an."placement", an."targetRole", an."isActive", an."startsAt", an."endsAt", an."createdBy", an."createdAt", sp."id", sp."ipAddress", sp."reason", sp."action", sp."createdBy", sp."createdAt", cr."id", cr."reporterId", cr."targetType", cr."targetId", cr."reason", cr."status", cr."resolvedBy", cr."resolvedAt", cr."resolutionNote", cr."createdAt", rl."reviewedBy", rl."reviewedAt", rl."reviewNote", rl."settledAt" FROM public."admin_audit_logs" AS a CROSS JOIN public."admin_banned_words" AS bw CROSS JOIN public."admin_promos" AS pr CROSS JOIN public."admin_announcements" AS an CROSS JOIN public."admin_security_policies" AS sp CROSS JOIN public."admin_content_reports" AS cr CROSS JOIN public."revenue_ledger" AS rl WHERE FALSE"#;

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::admin_console::{
        assert_lock_free_read_sql, assert_naive_utc_sql, assert_no_runtime_ddl,
        assert_no_secret_projection, assert_sequential_placeholders, assert_timestamptz_sql,
    };

    #[test]
    fn naive_utc_and_timestamptz_sql_contracts_hold() {
        let naive_reads: &[(&str, usize)] = &[
            (SELECT_ACTIVE_USER_AUTH_CLIENT_SQL, 1), (SELECT_APP_SETTING_SQL, 1),
            (LIST_ADMIN_AUDIT_LOGS_SQL, 4), (HEALTH_PING_SQL, 0),
            (DASHBOARD_COUNTS_SQL, 0), (DASHBOARD_ACTIVE_USERS_SQL, 1),
            (DASHBOARD_ACTIVITY_COUNTS_SQL, 1), (DASHBOARD_REVENUE_SUMMARY_SQL, 1),
            (HEALTH_COUNTS_SQL, 0), (LIST_USERS_CREATED_DESC_SQL, 5),
            (LIST_USERS_CREATED_ASC_SQL, 5), (LIST_USERS_NAME_DESC_SQL, 5),
            (LIST_USERS_NAME_ASC_SQL, 5), (COUNT_USERS_SQL, 3),
            (SELECT_USER_DETAILS_SQL, 1), (SELECT_USER_ACTIVITY_COUNTS_SQL, 1),
            (SELECT_USER_LINKED_PROVIDERS_SQL, 1), (SELECT_USER_MERGE_HISTORY_SQL, 1),
            (EXPORT_USERS_CSV_SQL, 0), (LIST_PLANS_SQL, 0),
            (SELECT_PLAN_BY_ID_SQL, 1), (SELECT_PLAN_BY_CODE_SQL, 1),
            (SELECT_PLAN_BY_CODE_EXCLUDING_ID_SQL, 2), (REVENUE_PERIOD_SUMMARY_SQL, 1),
            (REVENUE_BY_PLAN_SQL, 1), (LIST_REVENUE_EVENTS_SQL, 2),
            (EXPORT_REVENUE_CSV_SQL, 0), (LIST_CAMPAIGNS_SQL, 3),
            (SELECT_CREATOR_EXISTS_SQL, 1), (SELECT_CAMPAIGN_BY_ID_SQL, 1),
            (CHECK_CAMPAIGN_HAS_REVENUE_SQL, 1), (LIST_BANNED_WORDS_SQL, 0),
            (LIST_PROMOS_SQL, 0), (LIST_ANNOUNCEMENTS_SQL, 0),
            (LIST_SECURITY_IP_RULES_SQL, 0), (SELECT_SECURITY_IP_RULE_BY_IP_SQL, 1),
            (LIST_CONTENT_REPORTS_SQL, 2), (BENCH_COUNT_COMMUNITY_POSTS_SQL, 0),
            (ADMIN_0043_READINESS_SQL, 0),
        ];
        for &(sql, count) in naive_reads {
            assert_no_runtime_ddl(sql);
            assert_lock_free_read_sql(sql);
            assert_naive_utc_sql(sql);
            assert_no_secret_projection(sql);
            assert_sequential_placeholders(sql, count);
        }
        let naive_writes: &[(&str, usize)] = &[
            (SELECT_ACTIVE_USER_AUTH_FOR_SHARE_SQL, 1), (ADVISORY_LOCK_APP_SETTING_SQL, 1),
            (UPSERT_APP_SETTING_UTC_SQL, 2), (INSERT_ADMIN_AUDIT_LOG_UTC_SQL, 7),
            (BUMP_ALL_USERS_SESSION_VERSION_SQL, 0), (DELETE_ALL_SESSIONS_SQL, 0),
            (LOCK_USER_FOR_UPDATE_SQL, 1), (UPDATE_USER_ROLE_SQL, 2),
            (UPDATE_USER_STATUS_ACTIVE_SQL, 1), (UPDATE_USER_STATUS_SUSPENDED_SQL, 2),
            (INSERT_PLAN_SQL, 9), (UPDATE_PLAN_SQL, 9),
            (LOCK_REVENUE_EVENT_FOR_UPDATE_SQL, 1), (UPDATE_REVENUE_STATUS_SQL, 5),
            (UPDATE_REVENUE_SETTLE_SQL, 5), (LOCK_CAMPAIGN_FOR_UPDATE_SQL, 1),
            (INSERT_CAMPAIGN_SQL, 10), (UPDATE_CAMPAIGN_SQL, 10),
            (DELETE_CAMPAIGN_SQL, 1), (INSERT_BANNED_WORD_SQL, 4),
            (DELETE_BANNED_WORD_SQL, 1), (UPSERT_PROMO_SQL, 7),
            (TOGGLE_PROMO_SQL, 1), (DELETE_PROMO_SQL, 1),
            (UPSERT_ANNOUNCEMENT_SQL, 10), (TOGGLE_ANNOUNCEMENT_SQL, 1),
            (DELETE_ANNOUNCEMENT_SQL, 1), (INSERT_SECURITY_IP_RULE_SQL, 4),
            (DELETE_SECURITY_IP_RULE_SQL, 1), (RESOLVE_CONTENT_REPORT_SQL, 4),
        ];
        for &(sql, count) in naive_writes {
            assert_no_runtime_ddl(sql);
            assert_naive_utc_sql(sql);
            assert_no_secret_projection(sql);
            assert_sequential_placeholders(sql, count);
        }
        let tz_reads: &[(&str, usize)] = &[
            (SELECT_USER_TEST_ACCOUNT_FLAGS_SQL, 1), (SELECT_USER_TEST_ACCOUNT_BY_ID_SQL, 1),
            (SELECT_CLOUD_WORKBOARD_SQL, 2), (SELECT_CLOUD_WORKBOARD_RECEIPT_SQL, 2),
            (SELECT_AI_OPERATIONS_BOARD_SQL, 0), (SELECT_AI_OPERATIONS_RECEIPT_SQL, 2),
        ];
        for &(sql, count) in tz_reads {
            assert_no_runtime_ddl(sql);
            assert_lock_free_read_sql(sql);
            assert_timestamptz_sql(sql);
            assert_no_secret_projection(sql);
            assert_sequential_placeholders(sql, count);
        }
        let tz_writes: &[(&str, usize)] = &[
            (UPSERT_USER_TEST_ACCOUNT_SQL, 5), (UPSERT_CLOUD_WORKBOARD_SQL, 4),
            (INSERT_CLOUD_WORKBOARD_AUDIT_SQL, 8), (INSERT_CLOUD_WORKBOARD_RECEIPT_SQL, 5),
            (SELECT_AI_OPERATIONS_BOARD_FOR_UPDATE_SQL, 0), (UPDATE_AI_OPERATIONS_BOARD_SQL, 2),
            (INSERT_AI_OPERATIONS_AUDIT_SQL, 4), (INSERT_AI_OPERATIONS_RECEIPT_SQL, 4),
        ];
        for &(sql, count) in tz_writes {
            assert_no_runtime_ddl(sql);
            assert_timestamptz_sql(sql);
            assert_no_secret_projection(sql);
            assert_sequential_placeholders(sql, count);
        }
    }
}
