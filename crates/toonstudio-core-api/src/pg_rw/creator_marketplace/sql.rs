#![forbid(unsafe_code)]
//! 창작자 마켓플레이스(`0013`/`0021`/`0022`/`0030`–`0035`/`0037`/`0170`) PostgreSQL 17 SQL 정본 상수.
//!
//! - `creator_marketplace_*` 시각 컬럼은 `timestamptz(3)`/`timestamptz` 정본이다.
//!   읽기는 `to_char((col AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`를 사용한다.
//! - 상태 전이 UPDATE는 트리거(`0032`/`0033`/`0034`)가 요구하는 엄격 증가 시각
//!   `greatest(clock_timestamp()::timestamptz(3), "updatedAt" + interval '1 millisecond')`를 사용한다.
//! - `'toonspectrum:'` 접두사 advisory lock 키는 PG 트리거와 바이트 단위로 동일하게 유지한다.

use crate::crypto::sha256;

/// `0030`/`0032`/`0033`/`0034` 트리거 정본 패키지 릴리스 advisory lock 접두사.
pub const RELEASE_LOCK_PREFIX: &str = "toonspectrum:creator-marketplace-release:v1:";
/// `0033`/`0034` 트리거 정본 사용자별 라이브러리 advisory lock 접두사.
pub const LIBRARY_LOCK_PREFIX: &str = "toonspectrum:creator-marketplace-library:v1:";
/// 고아 신고 종결 직렬화 advisory lock 접두사.
pub const ORPHAN_DISMISS_LOCK_PREFIX: &str = "toonspectrum:creator-marketplace:orphan-dismiss:v1:";
/// 게시 게이트 해시 도메인 접두사.
pub const PUBLISH_GATE_KEY_PREFIX: &str = "toonspectrum:creator-marketplace:publish:v1\0";
/// 신고 게이트 해시 도메인 접두사.
pub const REPORT_GATE_KEY_PREFIX: &str = "toonspectrum:creator-marketplace:report:v1\0";
/// 마켓 소셜 스레드 접두사.
pub const SOCIAL_THREAD_PREFIX: &str = "toonspectrum:market-package:";
/// JS `String.trim()` 호환 PostgreSQL `btrim()` 문자 집합.
pub const IDENTITY_TRIM_CHARS: &str =
    "\u{0009}\u{000a}\u{000b}\u{000c}\u{000d}\u{0020}\u{00a0}\u{1680}\
     \u{2000}\u{2001}\u{2002}\u{2003}\u{2004}\u{2005}\u{2006}\u{2007}\u{2008}\u{2009}\u{200a}\
     \u{2028}\u{2029}\u{202f}\u{205f}\u{3000}\u{feff}";

pub fn release_lock_key(publisher_id: &str, package_id: &str) -> String {
    format!("{RELEASE_LOCK_PREFIX}{}:{}{}:{}", publisher_id.chars().count(), publisher_id, package_id.chars().count(), package_id)
}

pub fn library_lock_key(user_id: &str, package_key_hash_hex: &str) -> String {
    format!("{LIBRARY_LOCK_PREFIX}{}:{}:{}", user_id.chars().count(), user_id, package_key_hash_hex)
}

pub fn orphan_dismiss_lock_key(snapshot_id: &str) -> String {
    format!("{ORPHAN_DISMISS_LOCK_PREFIX}{snapshot_id}")
}

pub fn publish_gate_key_hash(publisher_id: &str) -> [u8; 32] {
    sha256(format!("{PUBLISH_GATE_KEY_PREFIX}{publisher_id}").as_bytes())
}

pub fn report_gate_key_hash(reporter_id: &str) -> [u8; 32] {
    sha256(format!("{REPORT_GATE_KEY_PREFIX}{reporter_id}").as_bytes())
}

macro_rules! ts_utc {
    ($col:expr) => {
        concat!("to_char((", $col, r#" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#)
    };
}

macro_rules! library_cols {
    () => {
        concat!(
            r#""id"::text, "userId"::text, "packageKeyHash", "publisherId"::text, "packageId"::text, "#,
            r#""kind"::text, "nameSnapshot"::text, "addedFromReleaseId"::text, "addedFromResourceVersion"::text, "#,
            r#""addedFromReleaseOrdinal", "addedFromManifestHash"::text, "#,
            ts_utc!(r#""addedAt""#), ", ", ts_utc!(r#""archivedAt""#), ", ",
            r#""lastConfirmedReleaseId"::text, "lastConfirmedResourceVersion"::text, "#,
            r#""lastConfirmedReleaseOrdinal", "lastConfirmedManifestHash"::text, "#,
            ts_utc!(r#""firstConfirmedAt""#), ", ", ts_utc!(r#""lastConfirmedAt""#), ", ", ts_utc!(r#""updatedAt""#)
        )
    };
}

// ── 0. 계정·권한 조회 (읽기 비잠금 / 쓰기 FOR SHARE·FOR UPDATE) ──────────────
pub const SELECT_ACTIVE_USER_CLIENT_SQL: &str =
    r#"SELECT "id"::text FROM public."user" WHERE "id" = $1::text AND "status" = 'active' AND "deletedAt" IS NULL AND "mergedIntoUserId" IS NULL LIMIT 1"#;
pub const SELECT_ACTIVE_USER_FOR_SHARE_SQL: &str =
    r#"SELECT "id"::text FROM public."user" WHERE "id" = $1::text AND "status" = 'active' AND "deletedAt" IS NULL AND "mergedIntoUserId" IS NULL LIMIT 1 FOR SHARE"#;
pub const SELECT_ACTIVE_STAFF_CLIENT_SQL: &str =
    r#"SELECT LOWER("role")::text FROM public."user" WHERE "id" = $1::text AND "status" = 'active' AND "deletedAt" IS NULL AND "mergedIntoUserId" IS NULL LIMIT 1"#;
pub const SELECT_ACTIVE_STAFF_FOR_SHARE_SQL: &str =
    r#"SELECT LOWER("role")::text FROM public."user" WHERE "id" = $1::text AND "status" = 'active' AND "deletedAt" IS NULL AND "mergedIntoUserId" IS NULL LIMIT 1 FOR SHARE"#;
pub const SELECT_USER_PROFILE_CLIENT_SQL: &str =
    r#"SELECT "id"::text, "name"::text, "avatar"::text FROM public."user" WHERE "id" = $1::text LIMIT 1"#;
pub const LOCK_ACTIVE_USER_FOR_UPDATE_SQL: &str =
    r#"SELECT "id"::text, "status"::text FROM public."user" WHERE "id" = $1::text AND "deletedAt" IS NULL AND "mergedIntoUserId" IS NULL LIMIT 1 FOR UPDATE"#;
pub const LOCK_ACCOUNTS_ORDERED_FOR_UPDATE_SQL: &str =
    r#"SELECT "id"::text, "status"::text FROM public."user" WHERE ("id" = $1::text OR "id" = $2::text) AND "deletedAt" IS NULL AND "mergedIntoUserId" IS NULL ORDER BY "id" ASC FOR UPDATE"#;

// ── 1. PG 트리거 동치 advisory lock (`toonspectrum:` 접두사 정본) ─────────────
pub const ADVISORY_LOCK_RELEASE_SQL: &str = r#"SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('toonspectrum:creator-marketplace-release:v1:' || char_length($1::text)::text || ':' || $1::text || char_length($2::text)::text || ':' || $2::text, 0))"#;
pub const ADVISORY_LOCK_LIBRARY_SQL: &str = r#"SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('toonspectrum:creator-marketplace-library:v1:' || char_length($1::text)::text || ':' || $1::text || ':' || encode($2::bytea, 'hex'), 0))"#;
pub const ADVISORY_LOCK_ORPHAN_DISMISS_SQL: &str = r#"SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('toonspectrum:creator-marketplace:orphan-dismiss:v1:' || $1::text, 0))"#;

// ── 2. 카탈로그·상세·이력 읽기 전용 SQL (`with_query_client` 전용 — 잠금 0건) ──
pub const SELECT_APP_SETTING_SQL: &str =
    r#"SELECT "value" FROM public."app_setting" WHERE "key" = $1::text LIMIT 1"#;

pub const FIND_LISTED_RESOURCE_IDS_SQL: &str = r#"SELECT r."id"::text
FROM public."creator_marketplace_resource" AS r
WHERE r."id" = ANY($1::text[])"#;

pub const FIND_RESOURCE_BY_ID_SQL: &str = concat!(
    r#"SELECT r."id"::text, r."publisherId"::text, u."name"::text, u."avatar"::text, r."manifest", r."manifestHash"::text, r."manifestByteSize", "#,
    ts_utc!(r#"r."createdAt""#), ", ", ts_utc!(r#"r."updatedAt""#),
    r#" FROM public."creator_marketplace_resource" AS r INNER JOIN public."creator_marketplace_package_moderation" AS m ON m."publisherId" = r."publisherId" AND m."packageId" = r."packageId" LEFT JOIN public."user" AS u ON u."id" = r."publisherId""#,
    r#" WHERE r."id" = $1::text AND m."state" = 'active' AND u."status" = 'active' AND u."deletedAt" IS NULL AND u."mergedIntoUserId" IS NULL AND r."delistedAt" IS NULL"#,
    r#" AND COALESCE((SELECT h."delistedAt" IS NULL FROM public."creator_marketplace_resource" AS h WHERE h."publisherId" = r."publisherId" AND h."packageId" = r."packageId" ORDER BY h."releaseOrdinal" DESC LIMIT 1), false) LIMIT 1"#
);

pub const FIND_RESOURCE_IDENTITY_BY_ID_SQL: &str = r#"SELECT r."id"::text, r."publisherId"::text, r."packageId"::text, r."kind"::text, (r."delistedAt" IS NOT NULL),
  (SELECT (h."delistedAt" IS NOT NULL) FROM public."creator_marketplace_resource" AS h WHERE h."publisherId" = r."publisherId" AND h."packageId" = r."packageId" ORDER BY h."releaseOrdinal" DESC LIMIT 1),
  m."state"::text, CASE WHEN u."status" = 'active' AND u."deletedAt" IS NULL AND u."mergedIntoUserId" IS NULL THEN 'active' ELSE NULL END::text
FROM public."creator_marketplace_resource" AS r
INNER JOIN public."creator_marketplace_package_moderation" AS m ON m."publisherId" = r."publisherId" AND m."packageId" = r."packageId"
LEFT JOIN public."user" AS u ON u."id" = r."publisherId"
WHERE r."id" = $1::text LIMIT 1"#;

pub const FIND_HISTORY_ANCHOR_SQL: &str = r#"SELECT r."id"::text, r."publisherId"::text, r."packageId"::text, r."resourceVersion"::text, r."releaseOrdinal", (r."delistedAt" IS NULL)
FROM public."creator_marketplace_resource" AS r
INNER JOIN public."creator_marketplace_package_moderation" AS m ON m."publisherId" = r."publisherId" AND m."packageId" = r."packageId"
LEFT JOIN public."user" AS u ON u."id" = r."publisherId"
WHERE r."id" = $1::text AND m."state" = 'active' AND u."status" = 'active' AND u."deletedAt" IS NULL AND u."mergedIntoUserId" IS NULL
  AND COALESCE((SELECT h."delistedAt" IS NULL FROM public."creator_marketplace_resource" AS h WHERE h."publisherId" = r."publisherId" AND h."packageId" = r."packageId" ORDER BY h."releaseOrdinal" DESC LIMIT 1), false) LIMIT 1"#;

pub const LIST_PUBLIC_HISTORY_SQL: &str = concat!(
    r#"SELECT r."id"::text, r."releaseOrdinal", r."name"::text, r."resourceVersion"::text, r."minimumStudioVersion"::text, r."manifest"->>'releaseNotes', r."manifestHash"::text, "#,
    ts_utc!(r#"r."createdAt""#),
    r#" FROM public."creator_marketplace_resource" AS r INNER JOIN public."creator_marketplace_package_moderation" AS m ON m."publisherId" = r."publisherId" AND m."packageId" = r."packageId" LEFT JOIN public."user" AS u ON u."id" = r."publisherId""#,
    r#" WHERE r."publisherId" = $1::text AND r."packageId" = $2::text AND m."state" = 'active' AND u."status" = 'active' AND u."deletedAt" IS NULL AND u."mergedIntoUserId" IS NULL AND r."delistedAt" IS NULL"#,
    r#" AND COALESCE((SELECT h."delistedAt" IS NULL FROM public."creator_marketplace_resource" AS h WHERE h."publisherId" = r."publisherId" AND h."packageId" = r."packageId" ORDER BY h."releaseOrdinal" DESC LIMIT 1), false)"#,
    r#" AND ($3::int4 IS NULL OR r."releaseOrdinal" < $3::int4) ORDER BY r."releaseOrdinal" DESC LIMIT $4::int4"#
);

pub const FIND_OWNED_PACKAGE_HEAD_SQL: &str = r#"SELECT r."id"::text FROM public."creator_marketplace_resource" AS r
INNER JOIN public."creator_marketplace_package_moderation" AS m ON m."publisherId" = r."publisherId" AND m."packageId" = r."packageId"
WHERE r."publisherId" = $1::text AND r."packageId" = $2::text ORDER BY r."releaseOrdinal" DESC LIMIT 1"#;

// 열 순서: 0..6 기본, 7 createdAt, 8 updatedAt, 9 releaseOrdinal, 10 delistedAt, 11 state, 12 revision, 13 hiddenAt.
pub const LIST_OWNED_PACKAGE_HISTORY_SQL: &str = concat!(
    r#"SELECT r."id"::text, r."publisherId"::text, u."name"::text, u."avatar"::text, r."manifest", r."manifestHash"::text, r."manifestByteSize", "#,
    ts_utc!(r#"r."createdAt""#), ", ", ts_utc!(r#"r."updatedAt""#),
    r#", r."releaseOrdinal", "#, ts_utc!(r#"r."delistedAt""#), r#", m."state"::text, m."revision", "#, ts_utc!(r#"m."hiddenAt""#),
    r#" FROM public."creator_marketplace_resource" AS r INNER JOIN public."creator_marketplace_package_moderation" AS m ON m."publisherId" = r."publisherId" AND m."packageId" = r."packageId" LEFT JOIN public."user" AS u ON u."id" = r."publisherId""#,
    r#" WHERE r."publisherId" = $1::text AND r."packageId" = $2::text AND ($3::int4 IS NULL OR r."releaseOrdinal" < $3::int4) ORDER BY r."releaseOrdinal" DESC LIMIT $4::int4"#
);

pub const SELECT_CATALOG_PRICE_METRICS_BATCH_SQL: &str = r#"SELECT cid."id"::text,
  CASE WHEN $4::boolean THEN COALESCE((SELECT p."amount"::int8 FROM public."commerce_product_price" AS p WHERE p."productType" = 'market-resource' AND p."productId" = (cid."publisherId" || '/' || cid."packageId") AND p."active" = true LIMIT 1), $5::int8) ELSE 0::int8 END
FROM unnest($1::text[], $2::text[], $3::text[]) AS cid("id", "publisherId", "packageId")"#;

pub const SELECT_CATALOG_SOCIAL_METRICS_BATCH_SQL: &str = r#"SELECT cid."id"::text,
  CASE WHEN $4::text = 'reviewCount' THEN (
    SELECT count(*)::int8 FROM public."review" AS rev WHERE rev."titleId" = ('toonspectrum:market-package:' || pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.btrim(cid."publisherId", $5::text), 'UTF8') || pg_catalog.decode('00', 'hex') || pg_catalog.convert_to(pg_catalog.btrim(cid."packageId", $5::text), 'UTF8')), 'hex')) AND rev."hidden" = false
  ) ELSE (
    SELECT count(*)::int8 FROM public."review_like" AS rl INNER JOIN public."review" AS rev ON rev."id" = rl."reviewId" WHERE rev."titleId" = ('toonspectrum:market-package:' || pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.btrim(cid."publisherId", $5::text), 'UTF8') || pg_catalog.decode('00', 'hex') || pg_catalog.convert_to(pg_catalog.btrim(cid."packageId", $5::text), 'UTF8')), 'hex')) AND rev."hidden" = false
  ) END
FROM unnest($1::text[], $2::text[], $3::text[]) AS cid("id", "publisherId", "packageId")"#;

// ── 3. 게시·수명주기·신고·모더레이션 SQL (`0022`/`0030`–`0034`/`0037`/`0170`) ───
pub const ACQUIRE_PUBLISH_LEASE_SQL: &str = r#"WITH "expiredGateKeys" AS MATERIALIZED (
  SELECT "keyHash" FROM public."creator_marketplace_publish_gate"
  WHERE "expiresAt" <= clock_timestamp() AND "keyHash" <> $1::bytea
  ORDER BY "expiresAt" LIMIT $6::int4 FOR UPDATE SKIP LOCKED
), "deletedExpiredGates" AS (
  DELETE FROM public."creator_marketplace_publish_gate" AS "expiredGate"
  USING "expiredGateKeys" WHERE "expiredGate"."keyHash" = "expiredGateKeys"."keyHash" RETURNING 1
), "gateClock" AS MATERIALIZED (
  SELECT "c"."now", date_bin(interval '1 hour', "c"."now", timestamptz '1970-01-01 00:00:00+00') AS "windowStartedAt"
  FROM (SELECT clock_timestamp() AS "now") AS "c"
), "acquired" AS (
  INSERT INTO public."creator_marketplace_publish_gate" ("keyHash", "windowStartedAt", "requestCount", "leaseTokenHash", "leaseFence", "leaseExpiresAt", "expiresAt", "createdAt", "updatedAt")
  SELECT $1::bytea, "g"."windowStartedAt", 1, $2::bytea, 1, "g"."now" + ($4::int4 * interval '1 millisecond'), "g"."windowStartedAt" + ($5::int4 * interval '1 millisecond'), "g"."now", "g"."now" FROM "gateClock" AS "g"
  ON CONFLICT ("keyHash") DO UPDATE SET
    "windowStartedAt" = CASE WHEN public."creator_marketplace_publish_gate"."windowStartedAt" < EXCLUDED."windowStartedAt" THEN EXCLUDED."windowStartedAt" ELSE public."creator_marketplace_publish_gate"."windowStartedAt" END,
    "requestCount" = CASE WHEN public."creator_marketplace_publish_gate"."windowStartedAt" < EXCLUDED."windowStartedAt" THEN 1 ELSE public."creator_marketplace_publish_gate"."requestCount" + 1 END,
    "leaseTokenHash" = EXCLUDED."leaseTokenHash", "leaseFence" = public."creator_marketplace_publish_gate"."leaseFence" + 1,
    "leaseExpiresAt" = EXCLUDED."leaseExpiresAt", "expiresAt" = EXCLUDED."expiresAt", "updatedAt" = EXCLUDED."updatedAt"
  WHERE (public."creator_marketplace_publish_gate"."leaseTokenHash" IS NULL OR public."creator_marketplace_publish_gate"."leaseExpiresAt" <= EXCLUDED."updatedAt")
    AND (public."creator_marketplace_publish_gate"."windowStartedAt" < EXCLUDED."windowStartedAt" OR public."creator_marketplace_publish_gate"."requestCount" < $3::int4)
  RETURNING "leaseFence"::text, to_char(("leaseExpiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "leaseExpiresAt"
)
SELECT "acquired"."leaseFence", "acquired"."leaseExpiresAt", (SELECT count(*)::int8 FROM "deletedExpiredGates") FROM "acquired""#;

pub const RELEASE_PUBLISH_LEASE_SQL: &str = r#"UPDATE public."creator_marketplace_publish_gate"
SET "leaseTokenHash" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = clock_timestamp()
WHERE "keyHash" = $1::bytea AND "leaseTokenHash" = $2::bytea AND "leaseFence" = $3::int8 RETURNING "keyHash""#;

pub const UPSERT_PACKAGE_MODERATION_ACTIVE_SQL: &str = r#"INSERT INTO public."creator_marketplace_package_moderation" ("publisherId", "packageId", "state", "revision", "updatedAt")
VALUES ($1::text, $2::text, 'active', 0, clock_timestamp()::timestamptz(3)) ON CONFLICT ("publisherId", "packageId") DO NOTHING"#;

pub const LOCK_PACKAGE_MODERATION_FOR_UPDATE_SQL: &str = concat!(
    r#"SELECT "state"::text, "revision", "#, ts_utc!(r#""hiddenAt""#),
    r#" FROM public."creator_marketplace_package_moderation" WHERE "publisherId" = $1::text AND "packageId" = $2::text LIMIT 1 FOR UPDATE"#
);

pub const SELECT_LATEST_RELEASE_HEAD_SQL: &str = r#"SELECT "id"::text, "kind"::text, "resourceVersion"::text, "releaseOrdinal"
FROM public."creator_marketplace_resource" WHERE "publisherId" = $1::text AND "packageId" = $2::text ORDER BY "releaseOrdinal" DESC LIMIT 1"#;

pub const LOCK_LATEST_RELEASE_HEAD_FOR_UPDATE_SQL: &str = concat!(
    r#"SELECT "id"::text, "publisherId"::text, "packageId"::text, "name"::text, "kind"::text, "resourceVersion"::text, "minimumStudioVersion"::text, "releaseOrdinal", "manifestHash"::text, "#,
    ts_utc!(r#""delistedAt""#),
    r#" FROM public."creator_marketplace_resource" WHERE "publisherId" = $1::text AND "packageId" = $2::text ORDER BY "releaseOrdinal" DESC LIMIT 1 FOR UPDATE"#
);

pub const OBSERVE_RELEASE_ANCHOR_SQL: &str = r#"SELECT "publisherId"::text, "packageId"::text FROM public."creator_marketplace_resource" WHERE "id" = $1::text LIMIT 1"#;
pub const OBSERVE_OWNED_RELEASE_ANCHOR_SQL: &str = r#"SELECT "packageId"::text FROM public."creator_marketplace_resource" WHERE "id" = $1::text AND "publisherId" = $2::text LIMIT 1"#;

pub const LOCK_RELEASE_BY_ID_FOR_UPDATE_SQL: &str = concat!(
    r#"SELECT "id"::text, "publisherId"::text, "packageId"::text, "name"::text, "kind"::text, "resourceVersion"::text, "minimumStudioVersion"::text, "releaseOrdinal", "license"::text, "manifestHash"::text, "manifestByteSize", "#,
    ts_utc!(r#""delistedAt""#), ", ", ts_utc!(r#""createdAt""#),
    r#" FROM public."creator_marketplace_resource" WHERE "id" = $1::text LIMIT 1 FOR UPDATE"#
);

pub const INSERT_RESOURCE_RELEASE_SQL: &str = concat!(
    r#"INSERT INTO public."creator_marketplace_resource" ("id", "publisherId", "packageId", "name", "description", "tags", "kind", "resourceVersion", "releaseOrdinal", "semverContractVersion", "minimumStudioVersion", "license", "provenanceOrigin", "manifest", "manifestHash", "manifestByteSize", "hidden") "#,
    r#"VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::jsonb, $7::text, $8::text, $9::int4, 2, $10::text, $11::text, $12::text, $13::jsonb, $14::text, $15::int4, false) "#,
    r#"ON CONFLICT DO NOTHING RETURNING "id"::text, "publisherId"::text, "manifest", "manifestHash"::text, "manifestByteSize", "#,
    ts_utc!(r#""createdAt""#), ", ", ts_utc!(r#""updatedAt""#)
);

pub const DELIST_OWNED_HEAD_SQL: &str = r#"UPDATE public."creator_marketplace_resource"
SET "delistedAt" = clock_timestamp()::timestamptz(3), "updatedAt" = greatest(clock_timestamp()::timestamptz(3), "updatedAt" + interval '1 millisecond')
WHERE "id" = $1::text AND "publisherId" = $2::text AND "packageId" = $3::text AND "delistedAt" IS NULL RETURNING "id"::text"#;

pub const RELIST_OWNED_HEAD_SQL: &str = r#"UPDATE public."creator_marketplace_resource"
SET "delistedAt" = NULL, "updatedAt" = greatest(clock_timestamp()::timestamptz(3), "updatedAt" + interval '1 millisecond')
WHERE "id" = $1::text AND "publisherId" = $2::text AND "packageId" = $3::text AND "delistedAt" IS NOT NULL RETURNING "id"::text"#;

pub const ACQUIRE_REPORT_GATE_SQL: &str = r#"WITH "expiredGateKeys" AS MATERIALIZED (
  SELECT "keyHash" FROM public."creator_marketplace_resource_report_gate"
  WHERE "expiresAt" <= clock_timestamp() AND "keyHash" <> $1::bytea
  ORDER BY "expiresAt" LIMIT $4::int4 FOR UPDATE SKIP LOCKED
), "deletedExpiredGates" AS (
  DELETE FROM public."creator_marketplace_resource_report_gate" AS "expiredGate"
  USING "expiredGateKeys" WHERE "expiredGate"."keyHash" = "expiredGateKeys"."keyHash" RETURNING 1
), "gateClock" AS MATERIALIZED (
  SELECT "c"."now", date_bin(interval '1 day', "c"."now", timestamptz '1970-01-01 00:00:00+00') AS "windowStartedAt"
  FROM (SELECT clock_timestamp() AS "now") AS "c"
), "admitted" AS (
  INSERT INTO public."creator_marketplace_resource_report_gate" ("keyHash", "windowStartedAt", "requestCount", "expiresAt", "createdAt", "updatedAt")
  SELECT $1::bytea, "g"."windowStartedAt", 1, "g"."windowStartedAt" + ($3::int4 * interval '1 millisecond'), "g"."now", "g"."now" FROM "gateClock" AS "g"
  ON CONFLICT ("keyHash") DO UPDATE SET
    "windowStartedAt" = CASE WHEN public."creator_marketplace_resource_report_gate"."windowStartedAt" < EXCLUDED."windowStartedAt" THEN EXCLUDED."windowStartedAt" ELSE public."creator_marketplace_resource_report_gate"."windowStartedAt" END,
    "requestCount" = CASE WHEN public."creator_marketplace_resource_report_gate"."windowStartedAt" < EXCLUDED."windowStartedAt" THEN 1 ELSE public."creator_marketplace_resource_report_gate"."requestCount" + 1 END,
    "expiresAt" = EXCLUDED."expiresAt", "updatedAt" = EXCLUDED."updatedAt"
  WHERE public."creator_marketplace_resource_report_gate"."windowStartedAt" < EXCLUDED."windowStartedAt" OR public."creator_marketplace_resource_report_gate"."requestCount" < $2::int4
  RETURNING "requestCount"
)
SELECT "admitted"."requestCount", (SELECT count(*)::int8 FROM "deletedExpiredGates") FROM "admitted""#;

pub const INSERT_RESOURCE_REPORT_V3_SQL: &str = concat!(
    r#"INSERT INTO public."creator_marketplace_resource_report" ("id", "resourceId", "resourceSnapshotId", "packagePublisherIdSnapshot", "packageIdSnapshot", "packageModerationRevision", "packageReportEpoch", "reporterId", "reporterKeyHash", "reason", "details", "evidence") "#,
    r#"VALUES ($1::text, $2::text, $2::text, $3::text, $4::text, $5::int4, $6::int4, $7::text, $8::bytea, $9::text, $10::text, $11::jsonb) "#,
    r#"ON CONFLICT DO NOTHING RETURNING "id"::text, "#, ts_utc!(r#""createdAt""#)
);

pub const LIST_MODERATION_QUEUE_SQL: &str = concat!(
    r#"SELECT rep."id"::text, rep."reason"::text, rep."details"::text, rep."status"::text, rep."resolutionNote"::text, rep."reporterId"::text, urep."name"::text, rep."reviewedBy"::text, "#,
    ts_utc!(r#"rep."reviewedAt""#), ", ", ts_utc!(r#"rep."createdAt""#), r#", rep."evidence", r."id"::text, "#, ts_utc!(r#"r."delistedAt""#),
    r#", m."publisherId"::text, m."packageId"::text, m."state"::text, m."revision", "#, ts_utc!(r#"m."hiddenAt""#),
    r#", (SELECT h."id"::text FROM public."creator_marketplace_resource" AS h WHERE h."publisherId" = rep."packagePublisherIdSnapshot" AND h."packageId" = rep."packageIdSnapshot" ORDER BY h."releaseOrdinal" DESC LIMIT 1)"#,
    r#", (SELECT (h."delistedAt" IS NOT NULL) FROM public."creator_marketplace_resource" AS h WHERE h."publisherId" = rep."packagePublisherIdSnapshot" AND h."packageId" = rep."packageIdSnapshot" ORDER BY h."releaseOrdinal" DESC LIMIT 1), CASE WHEN upub."status" = 'active' AND upub."deletedAt" IS NULL AND upub."mergedIntoUserId" IS NULL THEN 'active' ELSE NULL END::text"#,
    r#" FROM public."creator_marketplace_resource_report" AS rep LEFT JOIN public."creator_marketplace_resource" AS r ON rep."resourceId" = r."id" LEFT JOIN public."creator_marketplace_package_moderation" AS m ON rep."packagePublisherIdSnapshot" = m."publisherId" AND rep."packageIdSnapshot" = m."packageId" LEFT JOIN public."user" AS urep ON rep."reporterId" = urep."id" LEFT JOIN public."user" AS upub ON rep."packagePublisherIdSnapshot" = upub."id""#,
    r#" WHERE rep."status" = $1::text ORDER BY rep."createdAt" DESC, rep."id" DESC LIMIT $2::int4 OFFSET $3::int4"#
);

pub const LOCK_OPEN_SOURCE_REPORT_FOR_UPDATE_SQL: &str = r#"SELECT "id"::text FROM public."creator_marketplace_resource_report"
WHERE "id" = $1::text AND "status" = 'open' AND "packagePublisherIdSnapshot" = $2::text AND "packageIdSnapshot" = $3::text LIMIT 1 FOR UPDATE"#;

pub const INSERT_PACKAGE_MODERATION_DECISION_SQL: &str = r#"INSERT INTO public."creator_marketplace_package_moderation_decision" ("id", "publisherIdSnapshot", "packageIdSnapshot", "revision", "action", "actorKind", "reviewerId", "note", "sourceResourceSnapshotId", "sourceReportId", "createdAt")
VALUES ($1::text, $2::text, $3::text, $4::int4, $5::text, 'admin', $6::text, $7::text, $8::text, $9::text, clock_timestamp()::timestamptz(3))"#;

pub const UPDATE_PACKAGE_MODERATION_STATE_SQL: &str = concat!(
    r#"UPDATE public."creator_marketplace_package_moderation" SET "state" = $3::text, "revision" = $4::int4, "currentDecisionId" = $5::text, "#,
    r#""hiddenAt" = CASE WHEN $3::text = 'hidden' THEN clock_timestamp()::timestamptz(3) ELSE NULL END, "#,
    r#""updatedAt" = greatest(clock_timestamp()::timestamptz(3), "updatedAt" + interval '1 millisecond') "#,
    r#"WHERE "publisherId" = $1::text AND "packageId" = $2::text AND "revision" = $6::int4 AND "state" = $7::text RETURNING "state"::text, "revision", "#,
    ts_utc!(r#""hiddenAt""#)
);

pub const CLOSE_OPEN_PACKAGE_REPORTS_SQL: &str = r#"UPDATE public."creator_marketplace_resource_report"
SET "status" = $3::text, "resolutionNote" = $4::text, "reviewedBy" = $5::text, "reviewedAt" = clock_timestamp()::timestamptz(3)
WHERE "packagePublisherIdSnapshot" = $1::text AND "packageIdSnapshot" = $2::text AND "status" = 'open' RETURNING "id"::text"#;

pub const OBSERVE_REPORT_SNAPSHOT_SQL: &str = r#"SELECT "resourceSnapshotId"::text FROM public."creator_marketplace_resource_report" WHERE "id" = $1::text LIMIT 1"#;
pub const LOCK_REPORT_FOR_DISMISS_FOR_UPDATE_SQL: &str = r#"SELECT "resourceSnapshotId"::text, "resourceId"::text, "status"::text FROM public."creator_marketplace_resource_report" WHERE "id" = $1::text LIMIT 1 FOR UPDATE"#;

pub const DISMISS_ORPHAN_REPORTS_SQL: &str = r#"UPDATE public."creator_marketplace_resource_report"
SET "status" = 'dismissed', "resolutionNote" = $2::text, "reviewedBy" = $3::text, "reviewedAt" = clock_timestamp()::timestamptz(3)
WHERE "resourceSnapshotId" = $1::text AND "resourceId" IS NULL AND "status" = 'open' RETURNING "id"::text"#;

// ── 4. 클라우드 라이브러리(`0033`/`0034`/`0037`) 및 결제 권한(`0073`) SQL ─────
pub const SELECT_LIBRARY_LIST_SQL: &str = concat!(
    "SELECT ", library_cols!(), r#" FROM public."creator_marketplace_library_item" AS l WHERE l."userId" = $1::text"#,
    r#" AND ($2::text = 'all' OR ($2::text = 'active' AND l."archivedAt" IS NULL) OR ($2::text = 'archived' AND l."archivedAt" IS NOT NULL))"#,
    r#" AND ($3::bytea IS NULL OR l."packageKeyHash" = $3::bytea)"#,
    r#" AND ($4::text = '' OR l."addedAt" < $4::text::timestamptz OR (l."addedAt" = $4::text::timestamptz AND l."id" < $5::text))"#,
    r#" ORDER BY l."addedAt" DESC, l."id" DESC LIMIT $6::int4"#
);

pub const SELECT_LIBRARY_CATALOG_HEADS_SQL: &str = r#"SELECT DISTINCT ON (r."publisherId", r."packageId")
  r."id"::text, r."publisherId"::text, r."packageId"::text, r."name"::text, r."kind"::text, r."resourceVersion"::text, r."minimumStudioVersion"::text, r."releaseOrdinal", r."manifestHash"::text, (m."state" = 'hidden'), (r."delistedAt" IS NOT NULL), CASE WHEN u."status" = 'active' AND u."deletedAt" IS NULL AND u."mergedIntoUserId" IS NULL THEN 'active' ELSE NULL END::text
FROM public."creator_marketplace_resource" AS r
INNER JOIN public."creator_marketplace_package_moderation" AS m ON m."publisherId" = r."publisherId" AND m."packageId" = r."packageId"
LEFT JOIN public."user" AS u ON u."id" = r."publisherId"
INNER JOIN unnest($1::text[], $2::text[]) AS pair("publisherId", "packageId") ON pair."publisherId" = r."publisherId" AND pair."packageId" = r."packageId"
ORDER BY r."publisherId", r."packageId", r."releaseOrdinal" DESC"#;

pub const SELECT_ACQUISITION_TARGET_ANCHOR_SQL: &str = r#"SELECT r."publisherId"::text, r."packageId"::text, r."kind"::text, (r."delistedAt" IS NOT NULL), m."state"::text, CASE WHEN u."status" = 'active' AND u."deletedAt" IS NULL AND u."mergedIntoUserId" IS NULL THEN 'active' ELSE NULL END::text
FROM public."creator_marketplace_resource" AS r
INNER JOIN public."creator_marketplace_package_moderation" AS m ON m."publisherId" = r."publisherId" AND m."packageId" = r."packageId"
LEFT JOIN public."user" AS u ON u."id" = r."publisherId"
WHERE r."id" = $1::text LIMIT 1"#;

pub const SELECT_ACQUISITION_TARGET_HEAD_SQL: &str = r#"SELECT "id"::text, "kind"::text, "resourceVersion"::text, ("delistedAt" IS NOT NULL)
FROM public."creator_marketplace_resource" WHERE "publisherId" = $1::text AND "packageId" = $2::text ORDER BY "releaseOrdinal" DESC LIMIT 1"#;

pub const SELECT_COMMERCE_PRICE_OVERRIDE_SQL: &str = r#"SELECT "amount"::int8 FROM public."commerce_product_price" WHERE "productType" = 'market-resource' AND "productId" = $1::text AND "active" = true LIMIT 1"#;
pub const SELECT_LEGACY_LIBRARY_MEMBERSHIP_SQL: &str = r#"SELECT "id"::text FROM public."creator_marketplace_library_item" WHERE "userId" = $1::text AND "publisherId" = $2::text AND "packageId" = $3::text LIMIT 1"#;

pub const SELECT_ACTIVE_COMMERCE_ENTITLEMENT_SQL: &str = r#"SELECT e."id"::text FROM public."commerce_entitlement" AS e
LEFT JOIN public."commerce_order" AS o ON o."id" = e."sourceOrderId"
WHERE e."userId" = $1::text AND e."productType" = 'market-resource' AND e."productId" = $2::text AND e."revokedAt" IS NULL AND (o."id" IS NULL OR o."providerStatus" IS DISTINCT FROM 'CANCELED') LIMIT 1"#;

pub const SELECT_CANCELED_COMMERCE_ORDER_SQL: &str = r#"SELECT o."id"::text FROM public."commerce_order" AS o
WHERE o."userId" = $1::text AND o."productType" = 'market-resource' AND (o."productId" = $2::text OR o."resourceId" = $3::text) AND o."providerStatus" = 'CANCELED' LIMIT 1"#;

pub const MATERIALIZE_STARTER_USER_SQL: &str = r#"INSERT INTO public."user" ("id", "name", "email", "avatar", "role", "status") VALUES ($1::text, $2::text, $3::text, $4::text, 'user', 'active') ON CONFLICT ("id") DO NOTHING"#;

pub const MATERIALIZE_STARTER_RESOURCE_SQL: &str = r#"INSERT INTO public."creator_marketplace_resource" ("id", "publisherId", "packageId", "name", "description", "tags", "kind", "resourceVersion", "releaseOrdinal", "semverContractVersion", "minimumStudioVersion", "license", "provenanceOrigin", "manifest", "manifestHash", "manifestByteSize", "hidden", "delistedAt", "createdAt", "updatedAt")
VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::jsonb, $7::text, $8::text, 1, 2, $9::text, $10::text, $11::text, $12::jsonb, $13::text, $14::int4, false, NULL, $15::text::timestamptz, $16::text::timestamptz) ON CONFLICT ("id") DO NOTHING"#;

pub const INSERT_LIBRARY_ITEM_ACQUIRE_SQL: &str = concat!(
    r#"INSERT INTO public."creator_marketplace_library_item" ("id", "userId", "packageKeyHash", "publisherId", "packageId", "kind", "nameSnapshot", "addedFromReleaseId", "addedFromResourceVersion", "addedFromReleaseOrdinal", "addedFromManifestHash") "#,
    r#"VALUES ($1::text, $2::text, $3::bytea, $4::text, $5::text, $6::text, $7::text, $8::text, $9::text, $10::int4, $11::text) ON CONFLICT ("userId", "packageKeyHash") DO NOTHING RETURNING "#,
    library_cols!()
);

pub const INSERT_LIBRARY_ITEM_CONFIRM_SQL: &str = concat!(
    r#"INSERT INTO public."creator_marketplace_library_item" ("id", "userId", "packageKeyHash", "publisherId", "packageId", "kind", "nameSnapshot", "addedFromReleaseId", "addedFromResourceVersion", "addedFromReleaseOrdinal", "addedFromManifestHash", "lastConfirmedReleaseId", "lastConfirmedResourceVersion", "lastConfirmedReleaseOrdinal", "lastConfirmedManifestHash", "firstConfirmedAt", "lastConfirmedAt") "#,
    r#"VALUES ($1::text, $2::text, $3::bytea, $4::text, $5::text, $6::text, $7::text, $8::text, $9::text, $10::int4, $11::text, $8::text, $9::text, $10::int4, $11::text, statement_timestamp(), statement_timestamp()) ON CONFLICT ("userId", "packageKeyHash") DO NOTHING RETURNING "#,
    library_cols!()
);

pub const LOCK_LIBRARY_ITEM_BY_KEY_FOR_UPDATE_SQL: &str = concat!(
    "SELECT ", library_cols!(), r#" FROM public."creator_marketplace_library_item" WHERE "userId" = $1::text AND "packageKeyHash" = $2::bytea LIMIT 1 FOR UPDATE"#
);
pub const LOCK_LIBRARY_ITEM_BY_ID_FOR_UPDATE_SQL: &str = concat!(
    "SELECT ", library_cols!(), r#" FROM public."creator_marketplace_library_item" WHERE "id" = $1::text AND "userId" = $2::text LIMIT 1 FOR UPDATE"#
);
pub const UNARCHIVE_LIBRARY_ITEM_SQL: &str = concat!(
    r#"UPDATE public."creator_marketplace_library_item" SET "archivedAt" = NULL, "updatedAt" = greatest(statement_timestamp()::timestamptz(3), "updatedAt" + interval '1 millisecond') WHERE "id" = $1::text RETURNING "#,
    library_cols!()
);
pub const ADVANCE_LIBRARY_CONFIRMATION_SQL: &str = concat!(
    r#"UPDATE public."creator_marketplace_library_item" SET "lastConfirmedReleaseId" = $2::text, "lastConfirmedResourceVersion" = $3::text, "lastConfirmedReleaseOrdinal" = $4::int4, "lastConfirmedManifestHash" = $5::text, "#,
    r#""firstConfirmedAt" = COALESCE("firstConfirmedAt", greatest(statement_timestamp()::timestamptz(3), "updatedAt" + interval '1 millisecond', COALESCE("lastConfirmedAt", "addedAt") + interval '1 millisecond')), "#,
    r#""lastConfirmedAt" = greatest(statement_timestamp()::timestamptz(3), "updatedAt" + interval '1 millisecond', COALESCE("lastConfirmedAt", "addedAt") + interval '1 millisecond'), "#,
    r#""updatedAt" = greatest(statement_timestamp()::timestamptz(3), "updatedAt" + interval '1 millisecond', COALESCE("lastConfirmedAt", "addedAt") + interval '1 millisecond') WHERE "id" = $1::text RETURNING "#,
    library_cols!()
);
pub const SET_LIBRARY_ARCHIVED_SQL: &str = concat!(
    r#"UPDATE public."creator_marketplace_library_item" SET "archivedAt" = CASE WHEN $2::boolean THEN greatest(statement_timestamp()::timestamptz(3), "updatedAt" + interval '1 millisecond') ELSE NULL END, "#,
    r#""updatedAt" = greatest(statement_timestamp()::timestamptz(3), "updatedAt" + interval '1 millisecond') WHERE "id" = $1::text RETURNING "#,
    library_cols!()
);

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::creator_marketplace::{assert_lock_free_read_sql, assert_no_runtime_ddl, assert_sequential_placeholders, assert_timestamptz_utc_sql};

    #[test]
    fn advisory_lock_prefixes_match_pg_triggers_verbatim() {
        assert_eq!(RELEASE_LOCK_PREFIX, "toonspectrum:creator-marketplace-release:v1:");
        assert_eq!(LIBRARY_LOCK_PREFIX, "toonspectrum:creator-marketplace-library:v1:");
        assert_eq!(ORPHAN_DISMISS_LOCK_PREFIX, "toonspectrum:creator-marketplace:orphan-dismiss:v1:");
        assert!(ADVISORY_LOCK_RELEASE_SQL.contains(RELEASE_LOCK_PREFIX));
        assert!(ADVISORY_LOCK_LIBRARY_SQL.contains(LIBRARY_LOCK_PREFIX));
        assert!(ADVISORY_LOCK_ORPHAN_DISMISS_SQL.contains(ORPHAN_DISMISS_LOCK_PREFIX));
        assert!(SELECT_CATALOG_SOCIAL_METRICS_BATCH_SQL.contains(SOCIAL_THREAD_PREFIX));
        assert_eq!(release_lock_key("pub1", "pkg-a"), "toonspectrum:creator-marketplace-release:v1:4:pub15:pkg-a");
        assert_eq!(library_lock_key("u1", "abcd"), "toonspectrum:creator-marketplace-library:v1:2:u1:abcd");
        assert_ne!(publish_gate_key_hash("u1"), report_gate_key_hash("u1"));
    }

    #[test]
    fn all_sql_zero_ddl_sequential_placeholders_and_fresh_timestamps() {
        let cases: &[(&str, usize)] = &[
            (SELECT_ACTIVE_USER_CLIENT_SQL, 1), (SELECT_ACTIVE_USER_FOR_SHARE_SQL, 1),
            (SELECT_ACTIVE_STAFF_CLIENT_SQL, 1), (SELECT_ACTIVE_STAFF_FOR_SHARE_SQL, 1),
            (SELECT_USER_PROFILE_CLIENT_SQL, 1), (LOCK_ACTIVE_USER_FOR_UPDATE_SQL, 1),
            (LOCK_ACCOUNTS_ORDERED_FOR_UPDATE_SQL, 2), (ADVISORY_LOCK_RELEASE_SQL, 2),
            (ADVISORY_LOCK_LIBRARY_SQL, 2), (ADVISORY_LOCK_ORPHAN_DISMISS_SQL, 1),
            (SELECT_APP_SETTING_SQL, 1), (FIND_LISTED_RESOURCE_IDS_SQL, 1),
            (FIND_RESOURCE_BY_ID_SQL, 1), (FIND_RESOURCE_IDENTITY_BY_ID_SQL, 1),
            (FIND_HISTORY_ANCHOR_SQL, 1), (LIST_PUBLIC_HISTORY_SQL, 4),
            (FIND_OWNED_PACKAGE_HEAD_SQL, 2), (LIST_OWNED_PACKAGE_HISTORY_SQL, 4),
            (SELECT_CATALOG_PRICE_METRICS_BATCH_SQL, 5), (SELECT_CATALOG_SOCIAL_METRICS_BATCH_SQL, 5),
            (ACQUIRE_PUBLISH_LEASE_SQL, 6), (RELEASE_PUBLISH_LEASE_SQL, 3),
            (UPSERT_PACKAGE_MODERATION_ACTIVE_SQL, 2), (LOCK_PACKAGE_MODERATION_FOR_UPDATE_SQL, 2),
            (SELECT_LATEST_RELEASE_HEAD_SQL, 2), (LOCK_LATEST_RELEASE_HEAD_FOR_UPDATE_SQL, 2),
            (OBSERVE_RELEASE_ANCHOR_SQL, 1), (OBSERVE_OWNED_RELEASE_ANCHOR_SQL, 2),
            (LOCK_RELEASE_BY_ID_FOR_UPDATE_SQL, 1), (INSERT_RESOURCE_RELEASE_SQL, 15),
            (DELIST_OWNED_HEAD_SQL, 3), (RELIST_OWNED_HEAD_SQL, 3),
            (ACQUIRE_REPORT_GATE_SQL, 4), (INSERT_RESOURCE_REPORT_V3_SQL, 11),
            (LIST_MODERATION_QUEUE_SQL, 3), (LOCK_OPEN_SOURCE_REPORT_FOR_UPDATE_SQL, 3),
            (INSERT_PACKAGE_MODERATION_DECISION_SQL, 9), (UPDATE_PACKAGE_MODERATION_STATE_SQL, 7),
            (CLOSE_OPEN_PACKAGE_REPORTS_SQL, 5), (OBSERVE_REPORT_SNAPSHOT_SQL, 1),
            (LOCK_REPORT_FOR_DISMISS_FOR_UPDATE_SQL, 1), (DISMISS_ORPHAN_REPORTS_SQL, 3),
            (SELECT_LIBRARY_LIST_SQL, 6), (SELECT_LIBRARY_CATALOG_HEADS_SQL, 2),
            (SELECT_ACQUISITION_TARGET_ANCHOR_SQL, 1), (SELECT_ACQUISITION_TARGET_HEAD_SQL, 2),
            (SELECT_COMMERCE_PRICE_OVERRIDE_SQL, 1), (SELECT_LEGACY_LIBRARY_MEMBERSHIP_SQL, 3),
            (SELECT_ACTIVE_COMMERCE_ENTITLEMENT_SQL, 2), (SELECT_CANCELED_COMMERCE_ORDER_SQL, 3),
            (MATERIALIZE_STARTER_USER_SQL, 4), (MATERIALIZE_STARTER_RESOURCE_SQL, 16),
            (INSERT_LIBRARY_ITEM_ACQUIRE_SQL, 11), (INSERT_LIBRARY_ITEM_CONFIRM_SQL, 11),
            (LOCK_LIBRARY_ITEM_BY_KEY_FOR_UPDATE_SQL, 2), (LOCK_LIBRARY_ITEM_BY_ID_FOR_UPDATE_SQL, 2),
            (UNARCHIVE_LIBRARY_ITEM_SQL, 1), (ADVANCE_LIBRARY_CONFIRMATION_SQL, 5),
            (SET_LIBRARY_ARCHIVED_SQL, 2),
        ];
        for &(sql_text, count) in cases {
            assert_no_runtime_ddl(sql_text);
            assert_timestamptz_utc_sql(sql_text);
            assert_sequential_placeholders(sql_text, count);
        }
        assert!(DELIST_OWNED_HEAD_SQL.contains("interval '1 millisecond'"));
        assert!(RELIST_OWNED_HEAD_SQL.contains("interval '1 millisecond'"));
        assert!(UPDATE_PACKAGE_MODERATION_STATE_SQL.contains("interval '1 millisecond'"));
        assert!(ADVANCE_LIBRARY_CONFIRMATION_SQL.contains("interval '1 millisecond'"));
        assert!(ACQUIRE_PUBLISH_LEASE_SQL.contains("FOR UPDATE SKIP LOCKED"));
        assert!(ACQUIRE_REPORT_GATE_SQL.contains("FOR UPDATE SKIP LOCKED"));
        for active_sql in [
            SELECT_ACTIVE_USER_CLIENT_SQL, SELECT_ACTIVE_USER_FOR_SHARE_SQL,
            SELECT_ACTIVE_STAFF_CLIENT_SQL, SELECT_ACTIVE_STAFF_FOR_SHARE_SQL,
            LOCK_ACTIVE_USER_FOR_UPDATE_SQL, LOCK_ACCOUNTS_ORDERED_FOR_UPDATE_SQL,
        ] {
            assert!(active_sql.contains(r#""deletedAt" IS NULL"#) && active_sql.contains(r#""mergedIntoUserId" IS NULL"#), "active user guard missing: {active_sql}");
        }
        assert!(LOCK_ACCOUNTS_ORDERED_FOR_UPDATE_SQL.contains(r#"("id" = $1::text OR "id" = $2::text)"#));
        assert!(LIST_OWNED_PACKAGE_HISTORY_SQL.find(r#"r."createdAt""#).unwrap() < LIST_OWNED_PACKAGE_HISTORY_SQL.find(r#"r."releaseOrdinal""#).unwrap());
    }

    #[test]
    fn read_only_sql_is_strictly_lock_free() {
        for s in [
            SELECT_ACTIVE_USER_CLIENT_SQL, SELECT_ACTIVE_STAFF_CLIENT_SQL,
            SELECT_USER_PROFILE_CLIENT_SQL, SELECT_APP_SETTING_SQL,
            FIND_LISTED_RESOURCE_IDS_SQL, FIND_RESOURCE_BY_ID_SQL,
            FIND_RESOURCE_IDENTITY_BY_ID_SQL, FIND_HISTORY_ANCHOR_SQL,
            LIST_PUBLIC_HISTORY_SQL, FIND_OWNED_PACKAGE_HEAD_SQL,
            LIST_OWNED_PACKAGE_HISTORY_SQL, SELECT_CATALOG_PRICE_METRICS_BATCH_SQL,
            SELECT_CATALOG_SOCIAL_METRICS_BATCH_SQL, LIST_MODERATION_QUEUE_SQL,
            SELECT_LIBRARY_LIST_SQL, SELECT_LIBRARY_CATALOG_HEADS_SQL,
            SELECT_ACQUISITION_TARGET_ANCHOR_SQL, SELECT_ACQUISITION_TARGET_HEAD_SQL,
            SELECT_COMMERCE_PRICE_OVERRIDE_SQL, SELECT_LEGACY_LIBRARY_MEMBERSHIP_SQL,
            SELECT_ACTIVE_COMMERCE_ENTITLEMENT_SQL, SELECT_CANCELED_COMMERCE_ORDER_SQL,
        ] {
            assert_lock_free_read_sql(s);
        }
    }
}
