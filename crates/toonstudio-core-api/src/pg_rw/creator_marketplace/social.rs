#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 소셜(7개 라우트) 및 작품 댓글(0057) PG17 직접 읽기/쓰기 저장소.
//!
//! - `review_reply`·`review`·`creator_work_comment` 시각 컬럼은 **naive UTC `timestamp`**:
//!   쓰기 `(now() AT TIME ZONE 'UTC')`, 읽기 `AT TIME ZONE` 없는 `to_char(col, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`.
//! - `creator_work_comment_like`(0057)·`creator_marketplace_*`·`commerce_*`는 **`timestamptz`**:
//!   쓰기 `now()`, 읽기 `to_char((col AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`.
//! - `review_like`는 타임스탬프 컬럼이 없다. 조회 경로(`with_query_client`)는 무잠금·무-DDL.
//! - 구매 인증 조회는 `paymentKey`·금액·주문 식별자 등 비밀/내부 컬럼을 SELECT·반환하지 않는다.

use std::collections::{HashMap, HashSet};

use serde_json::{json, Value};
use tokio_postgres::types::FromSql;
use tokio_postgres::{Error as PgError, Row};

use crate::crypto::{format_iso8601_utc, random_uuid_v4, sha256_hex, unix_timestamp_ms};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;

pub const SOCIAL_THREAD_PREFIX: &str = "toonspectrum:market-package:";
pub const SOCIAL_COMMENT_ID_PREFIX: &str = "market-comment:";
pub const SOCIAL_REVIEW_ID_PREFIX: &str = "market-review:";
pub const MARKET_SOCIAL_BOUNDARY_MESSAGE: &str = "마켓 댓글과 평가는 마켓 전용 API에서만 변경할 수 있어요.";

pub const COMMENT_MAX_CHARS: usize = 700;
pub const COMMENT_PAGE_SIZE: i64 = 200;
pub const REPLY_PAGE_SIZE: i64 = COMMENT_PAGE_SIZE * 5;
pub const REVIEW_PAGE_SIZE: i64 = 100;
pub const REVIEW_TITLE_MAX_CHARS: usize = 80;
pub const REVIEW_CONTENT_MAX_CHARS: usize = 1_000;
pub const REVIEW_ROLE_MAX_CHARS: usize = 40;
pub const REVIEW_TAG_MAX_CHARS: usize = 24;
pub const REVIEW_MAX_TAGS: usize = 5;
const REVIEW_STORAGE_SCHEMA: &str = "toonstudio.market-review.v2";
const LEGACY_REVIEW_STORAGE_SCHEMA: &str = "toonstudio.market-review.v1";
const STUDIO_CONFIRMABLE_KINDS: [&str; 3] = ["brush", "filter", "palette"];
const RESOURCE_NOT_FOUND_MSG: &str = "공유 리소스를 찾을 수 없어요.";
const LOGIN_REQUIRED_MSG: &str = "로그인이 필요해요.";

pub const PROBE_PHOTO_ATTACHMENT_TABLE_SQL: &str = r#"SELECT CASE WHEN to_regclass('public.creator_marketplace_review_attachment') IS NULL THEN false ELSE COALESCE(has_table_privilege(to_regclass('public.creator_marketplace_review_attachment'), 'SELECT'), false) END"#;
pub const PROBE_CURATION_TABLE_SQL: &str = r#"SELECT CASE WHEN to_regclass('public.creator_marketplace_review_curation') IS NULL THEN false ELSE COALESCE(has_table_privilege(to_regclass('public.creator_marketplace_review_curation'), 'SELECT'), false) END"#;
pub const SELECT_PUBLIC_VISIBLE_RESOURCE_SQL: &str = r#"SELECT r."id"::text, r."publisherId"::text, r."packageId"::text, r."kind"::text, r."resourceVersion"::text
FROM public.creator_marketplace_resource AS r
INNER JOIN public.creator_marketplace_package_moderation AS m ON m."publisherId" = r."publisherId" AND m."packageId" = r."packageId"
INNER JOIN public."user" AS u ON u."id" = r."publisherId"
WHERE r."id" = $1::text AND m."state" = 'active' AND u."status" = 'active' AND u."deletedAt" IS NULL AND u."mergedIntoUserId" IS NULL AND r."delistedAt" IS NULL
  AND COALESCE((SELECT head."delistedAt" IS NULL FROM public.creator_marketplace_resource AS head WHERE head."publisherId" = r."publisherId" AND head."packageId" = r."packageId" ORDER BY head."releaseOrdinal" DESC LIMIT 1), false)
LIMIT 1"#;
pub const SELECT_ACTOR_IS_ADMIN_SQL: &str = r#"SELECT COALESCE(LOWER("role") IN ('admin', 'operator'), false)::bool FROM public."user" WHERE "id" = $1::text AND "status" = 'active' AND "deletedAt" IS NULL AND "mergedIntoUserId" IS NULL LIMIT 1"#;
pub const SELECT_ROOT_COMMENTS_SQL: &str = r#"SELECT rr."id"::text, rr."parentId"::text, rr."text"::text, (rr."deletedAt" IS NOT NULL)::bool,
  CASE WHEN rr."createdAt" IS NULL THEN NULL ELSE to_char(rr."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  u."id"::text, u."name"::text, u."image"::text, u."avatar"::text
FROM public."review_reply" AS rr INNER JOIN public."user" AS u ON u."id" = rr."userId"
WHERE rr."reviewId" = $1::text AND rr."parentId" IS NULL ORDER BY rr."createdAt" DESC NULLS LAST, rr."id" DESC LIMIT $2::int8"#;
pub const SELECT_CHILD_COMMENTS_SQL: &str = r#"SELECT rr."id"::text, rr."parentId"::text, rr."text"::text, (rr."deletedAt" IS NOT NULL)::bool,
  CASE WHEN rr."createdAt" IS NULL THEN NULL ELSE to_char(rr."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  u."id"::text, u."name"::text, u."image"::text, u."avatar"::text
FROM public."review_reply" AS rr INNER JOIN public."user" AS u ON u."id" = rr."userId"
WHERE rr."reviewId" = $1::text AND rr."parentId" = ANY($2::text[]) ORDER BY rr."createdAt" ASC NULLS LAST, rr."id" ASC LIMIT $3::int8"#;
pub const COUNT_COMMENTS_SQL: &str = r#"SELECT count(*)::int8 FROM public."review_reply" WHERE "reviewId" = $1::text"#;
pub const SELECT_MARKET_REVIEWS_SQL: &str = r#"SELECT r."id"::text, r."rating"::int4, r."text"::text, COALESCE(r."tags", '[]'::jsonb),
  CASE WHEN r."createdAt" IS NULL THEN NULL ELSE to_char(r."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  u."id"::text, u."name"::text, u."image"::text, u."avatar"::text
FROM public."review" AS r INNER JOIN public."user" AS u ON u."id" = r."userId"
WHERE r."titleId" = $1::text AND r."hidden" = false ORDER BY r."createdAt" DESC NULLS LAST, r."id" DESC LIMIT $2::int8"#;
pub const SELECT_MARKET_REVIEWS_CURATED_SQL: &str = r#"SELECT r."id"::text, r."rating"::int4, r."text"::text, COALESCE(r."tags", '[]'::jsonb),
  CASE WHEN r."createdAt" IS NULL THEN NULL ELSE to_char(r."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  u."id"::text, u."name"::text, u."image"::text, u."avatar"::text, COALESCE(c."placement", 'normal')::text, COALESCE(c."revision", 0)::int4
FROM public."review" AS r INNER JOIN public."user" AS u ON u."id" = r."userId"
LEFT JOIN public.creator_marketplace_review_curation AS c ON c."reviewId" = r."id"
WHERE r."titleId" = $1::text AND r."hidden" = false
ORDER BY CASE c."placement" WHEN 'featured' THEN 0 WHEN 'deprioritized' THEN 2 ELSE 1 END ASC, r."createdAt" DESC NULLS LAST, r."id" DESC LIMIT $2::int8"#;
pub const SELECT_MY_MARKET_REVIEW_SQL: &str = r#"SELECT r."id"::text, r."rating"::int4, r."text"::text, COALESCE(r."tags", '[]'::jsonb),
  CASE WHEN r."createdAt" IS NULL THEN NULL ELSE to_char(r."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  u."id"::text, u."name"::text, u."image"::text, u."avatar"::text
FROM public."review" AS r INNER JOIN public."user" AS u ON u."id" = r."userId"
WHERE r."titleId" = $1::text AND r."userId" = $2::text AND r."hidden" = false LIMIT 1"#;
pub const SELECT_REVIEW_STATS_SQL: &str = r#"SELECT count(*)::int8, COALESCE((avg(r."rating") / 10.0)::float8, 0.0::float8)::float8,
  count(*) FILTER (WHERE r."rating" >= 40)::int8, count(*) FILTER (WHERE r."rating" = 10)::int8,
  count(*) FILTER (WHERE r."rating" = 20)::int8, count(*) FILTER (WHERE r."rating" = 30)::int8,
  count(*) FILTER (WHERE r."rating" = 40)::int8, count(*) FILTER (WHERE r."rating" = 50)::int8
FROM public."review" AS r WHERE r."titleId" = $1::text AND r."hidden" = false"#;
pub const SELECT_LIBRARY_MEMBERSHIP_SQL: &str = r#"SELECT "userId"::text, ("archivedAt" IS NOT NULL)::bool,
  ("lastConfirmedAt" IS NOT NULL AND "lastConfirmedResourceVersion" IS NOT NULL)::bool, "lastConfirmedResourceVersion"::text
FROM public.creator_marketplace_library_item WHERE "userId" = ANY($1::text[]) AND "publisherId" = $2::text AND "packageId" = $3::text"#;
pub const SELECT_VERIFIED_PURCHASERS_SQL: &str = r#"SELECT DISTINCT e."userId"::text
FROM public.commerce_entitlement AS e INNER JOIN public.commerce_order AS o ON e."sourceOrderId" = o."id"
WHERE e."userId" = ANY($1::text[]) AND e."userId" <> $2::text AND e."productType" = 'market-resource' AND e."productId" = $3::text
  AND e."revokedAt" IS NULL AND o."userId" = e."userId" AND o."productType" = e."productType" AND o."productId" = e."productId"
  AND o."provider" = 'toss' AND o."providerMode" = 'live' AND o."providerStatus" = 'DONE' AND COALESCE(length(btrim(o."paymentKey")), 0) > 0
  AND o."amount" > 0 AND o."balanceAmount" = o."amount" AND o."currency" = 'KRW' AND o."approvedAt" IS NOT NULL AND o."canceledAt" IS NULL"#;
pub const SELECT_PUBLIC_REVIEW_PHOTOS_SQL: &str = r#"SELECT a."reviewId"::text, a."id"::text, a."contentType"::text, a."width"::int4, a."height"::int4, a."byteLength"::int4
FROM public.creator_marketplace_review_attachment AS a INNER JOIN public."review" AS r ON a."reviewId" = r."id"
WHERE r."id" = ANY($1::text[]) AND r."titleId" = $2::text AND r."hidden" = false AND a."titleId" = $2::text AND a."ownerId" = r."userId" AND a."state" = 'ready'
ORDER BY a."position" ASC, a."id" ASC LIMIT 505"#;
pub const SELECT_LIKE_COUNTS_SQL: &str = r#"SELECT "reviewId"::text, count(*)::int8 FROM public."review_like" WHERE "reviewId" = ANY($1::text[]) GROUP BY "reviewId""#;
pub const SELECT_VIEWER_LIKES_SQL: &str = r#"SELECT "reviewId"::text FROM public."review_like" WHERE "userId" = $1::text AND "reviewId" = ANY($2::text[])"#;
pub const LOCK_MARKET_COMMENT_PARENT_SQL: &str = r#"SELECT "parentId"::text, ("deletedAt" IS NOT NULL)::bool FROM public."review_reply" WHERE "id" = $1::text AND "reviewId" = $2::text FOR SHARE"#;
pub const INSERT_MARKET_COMMENT_SQL: &str = r#"INSERT INTO public."review_reply" ("id", "reviewId", "parentId", "userId", "text", "spoiler", "deletedAt", "createdAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, false, NULL, (now() AT TIME ZONE 'UTC'))"#;
pub const LOCK_MARKET_COMMENT_FOR_DELETE_SQL: &str = r#"SELECT "userId"::text, ("deletedAt" IS NOT NULL)::bool FROM public."review_reply" WHERE "id" = $1::text AND "reviewId" = $2::text FOR UPDATE"#;
pub const SELECT_MARKET_COMMENT_HAS_CHILD_SQL: &str = r#"SELECT 1 FROM public."review_reply" WHERE "reviewId" = $1::text AND "parentId" = $2::text LIMIT 1"#;
pub const DELETE_INTERACTION_LIKES_SQL: &str = r#"DELETE FROM public."review_like" WHERE "reviewId" = $1::text"#;
pub const SOFT_DELETE_MARKET_COMMENT_SQL: &str = r#"UPDATE public."review_reply" SET "text" = '', "deletedAt" = (now() AT TIME ZONE 'UTC') WHERE "id" = $1::text AND "reviewId" = $2::text"#;
pub const HARD_DELETE_MARKET_COMMENT_SQL: &str = r#"DELETE FROM public."review_reply" WHERE "id" = $1::text AND "reviewId" = $2::text"#;
pub const DELETE_USER_INTERACTION_LIKE_SQL: &str = r#"DELETE FROM public."review_like" WHERE "userId" = $1::text AND "reviewId" = $2::text"#;
pub const INSERT_USER_INTERACTION_LIKE_SQL: &str = r#"INSERT INTO public."review_like" ("userId", "reviewId") VALUES ($1::text, $2::text) ON CONFLICT ("userId", "reviewId") DO NOTHING"#;
pub const UPSERT_MARKET_REVIEW_SQL: &str = r#"INSERT INTO public."review" ("id", "userId", "titleId", "rating", "text", "tags", "spoiler", "hidden", "createdAt")
VALUES ($1::text, $2::text, $3::text, $4::int4, $5::text, $6::jsonb, false, false, (now() AT TIME ZONE 'UTC'))
ON CONFLICT ("userId", "titleId") DO UPDATE SET "rating" = EXCLUDED."rating", "text" = EXCLUDED."text", "tags" = EXCLUDED."tags", "spoiler" = false
RETURNING "id"::text"#;
pub const LOCK_MY_MARKET_REVIEW_SQL: &str = r#"SELECT "id"::text FROM public."review" WHERE "titleId" = $1::text AND "userId" = $2::text FOR UPDATE"#;
pub const RETIRE_REVIEW_ATTACHMENTS_SQL: &str = r#"UPDATE public.creator_marketplace_review_attachment
SET "reviewId" = NULL, "state" = 'deleting', "leaseToken" = NULL, "cleanupAt" = greatest(now(), COALESCE("leaseExpiresAt", now())) + interval '60 seconds', "updatedAt" = now()
WHERE "reviewId" = $1::text"#;
pub const DELETE_MARKET_REVIEW_SQL: &str = r#"DELETE FROM public."review" WHERE "id" = $1::text AND "userId" = $2::text AND "titleId" = $3::text"#;
pub const LOCK_MARKET_REVIEW_FOR_HELPFUL_SQL: &str = r#"SELECT "userId"::text FROM public."review" WHERE "id" = $1::text AND "titleId" = $2::text AND "hidden" = false FOR SHARE"#;
// Migration 0057: creator_work_comment (naive UTC timestamp) + creator_work_comment_like (timestamptz).
pub const SELECT_WORK_COMMENTS_SQL: &str = r#"SELECT c."id"::text, c."workId"::text, c."parentId"::text, c."userId"::text, c."text"::text, (c."deletedAt" IS NOT NULL)::bool,
  to_char(c."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(c."updatedAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public."creator_work_comment" AS c WHERE c."workId" = $1::text AND c."hidden" = false ORDER BY c."createdAt" ASC, c."id" ASC LIMIT $2::int8"#;
pub const INSERT_WORK_COMMENT_SQL: &str = r#"INSERT INTO public."creator_work_comment" ("id", "workId", "userId", "parentId", "text", "hidden", "deletedAt", "createdAt", "updatedAt")
VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, false, NULL, (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC'))
RETURNING "id"::text, to_char("createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
pub const INSERT_WORK_COMMENT_LIKE_SQL: &str = r#"INSERT INTO public."creator_work_comment_like" ("commentId", "userId", "createdAt")
VALUES ($1::text, $2::text, now()) ON CONFLICT ("commentId", "userId") DO NOTHING
RETURNING to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
pub const DELETE_WORK_COMMENT_LIKE_SQL: &str = r#"DELETE FROM public."creator_work_comment_like" WHERE "commentId" = $1::text AND "userId" = $2::text"#;

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub struct SocialRepresentation {
    pub include_purchase_verification: bool,
    pub include_review_photos: bool,
    pub include_review_curation: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UpsertMarketReviewInput {
    pub rating: i32,
    pub title: String,
    pub content: String,
    pub role_tag: Option<String>,
    pub tags: Vec<String>,
}

struct VisibleResource { id: String, publisher_id: String, package_id: String, kind: String, resource_version: String }
struct MembershipEvidence { membership: &'static str, studio_install_verified: bool, last_confirmed_version: Option<String> }
struct CommentRow { id: String, parent_id: Option<String>, text: String, deleted: bool, created_at: String, user_id: String, author_name: Option<String>, avatar_image: Option<String>, avatar_color: Option<String> }
struct ReviewRow { id: String, rating_x10: i32, text: String, tags: Value, created_at: String, user_id: String, author_name: Option<String>, avatar_image: Option<String>, avatar_color: Option<String>, curation: Option<(String, i32)> }
struct ParsedReviewPayload { title: String, content: String, role_tag: Option<String>, qualification: &'static str, source_version: String, installed_version: Option<String> }

fn map_pg_unavailable(context: &str, err: PgError) -> PgRwError {
    let reason = err.as_db_error().map_or_else(|| "database unavailable".to_string(), |db| format!("database error {}", db.code().code()));
    PgRwError::Unavailable(redact_pg_error_text(&format!("{context}: {reason}"), ""))
}

fn col<T: for<'a> FromSql<'a>>(row: &Row, idx: usize, ctx: &str) -> Result<T, PgRwError> {
    row.try_get(idx).map_err(|e| map_pg_unavailable(ctx, e))
}

fn require_user(raw: &str) -> Result<String, PgRwError> {
    let t = raw.trim();
    if t.is_empty() { Err(PgRwError::Unauthorized(LOGIN_REQUIRED_MSG.into())) } else { Ok(t.to_string()) }
}

fn bounded_text(raw: Option<&str>, fallback: &str, max_chars: usize) -> String {
    let t = raw.unwrap_or("").trim();
    if t.is_empty() { fallback.to_string() } else { t.chars().take(max_chars).collect() }
}

fn nullable_bounded_text(raw: Option<&str>, max_chars: usize) -> Option<String> {
    let t = raw.unwrap_or("").trim();
    (!t.is_empty()).then(|| t.chars().take(max_chars).collect())
}

pub fn social_thread_id(publisher_id: &str, package_id: &str) -> String {
    format!("{SOCIAL_THREAD_PREFIX}{}", sha256_hex(format!("{}\0{}", publisher_id.trim(), package_id.trim()).as_bytes()))
}

pub fn is_market_social_thread_id(raw: &str) -> bool { raw.starts_with(SOCIAL_THREAD_PREFIX) }
pub fn is_market_social_interaction_id(raw: &str) -> bool { raw.starts_with(SOCIAL_COMMENT_ID_PREFIX) || raw.starts_with(SOCIAL_REVIEW_ID_PREFIX) }
pub fn is_market_social_reserved_id(raw: &str) -> bool {
    let l = raw.trim().to_ascii_lowercase();
    l.starts_with(SOCIAL_THREAD_PREFIX) || l.starts_with(SOCIAL_COMMENT_ID_PREFIX) || l.starts_with("market-review")
}
pub fn reject_reserved_market_id(raw: &str) -> Result<(), PgRwError> {
    if is_market_social_reserved_id(raw) { Err(PgRwError::BadRequest(MARKET_SOCIAL_BOUNDARY_MESSAGE.into())) } else { Ok(()) }
}

fn normalize_tags(raw: &Value) -> Vec<String> {
    let Some(items) = raw.as_array() else { return Vec::new(); };
    let (mut seen, mut out) = (HashSet::new(), Vec::new());
    for s in items.iter().filter_map(Value::as_str) {
        let tag: String = s.trim().chars().take(REVIEW_TAG_MAX_CHARS).collect();
        if !tag.is_empty() && seen.insert(tag.clone()) {
            out.push(tag);
            if out.len() >= REVIEW_MAX_TAGS { break; }
        }
    }
    out
}

fn parse_stored_review(raw: &str, source_version: &str, evidence: Option<&MembershipEvidence>) -> ParsedReviewPayload {
    let fallback_qual = match evidence {
        Some(ev) if ev.studio_install_verified => ("studio", ev.last_confirmed_version.clone()),
        _ => ("library", None),
    };
    if let Ok(Value::Object(map)) = serde_json::from_str::<Value>(raw) {
        let title = bounded_text(map.get("title").and_then(Value::as_str), "Studio 활용 리뷰", REVIEW_TITLE_MAX_CHARS);
        let content = bounded_text(map.get("content").and_then(Value::as_str), "작성된 리뷰 내용이 없어요.", REVIEW_CONTENT_MAX_CHARS);
        let role_tag = nullable_bounded_text(map.get("roleTag").and_then(Value::as_str), REVIEW_ROLE_MAX_CHARS);
        let schema = map.get("schema").and_then(Value::as_str).unwrap_or("");
        if schema == REVIEW_STORAGE_SCHEMA {
            let inst = map.get("installedResourceVersion").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty());
            let qual = if map.get("qualification").and_then(Value::as_str) == Some("studio") && inst.is_some() { "studio" } else { "library" };
            return ParsedReviewPayload {
                title, content, role_tag, qualification: qual,
                source_version: bounded_text(map.get("sourceResourceVersion").and_then(Value::as_str), source_version, 40),
                installed_version: (qual == "studio").then(|| bounded_text(inst, source_version, 40)),
            };
        }
        if schema == LEGACY_REVIEW_STORAGE_SCHEMA {
            return ParsedReviewPayload { title, content, role_tag, qualification: fallback_qual.0, source_version: source_version.to_string(), installed_version: fallback_qual.1 };
        }
    }
    ParsedReviewPayload {
        title: "Studio 활용 리뷰".into(),
        content: bounded_text(Some(raw), "작성된 리뷰 내용이 없어요.", REVIEW_CONTENT_MAX_CHARS),
        role_tag: None, qualification: fallback_qual.0, source_version: source_version.to_string(), installed_version: fallback_qual.1,
    }
}

pub fn serialize_market_review_payload(input: &UpsertMarketReviewInput, source_version: &str, qualification: &str, installed_version: Option<&str>) -> String {
    json!({
        "schema": REVIEW_STORAGE_SCHEMA, "title": input.title, "content": input.content,
        "roleTag": input.role_tag.as_deref().filter(|s| !s.is_empty()), "qualification": qualification,
        "sourceResourceVersion": source_version, "installedResourceVersion": installed_version,
    }).to_string()
}

pub fn validate_comment_input(parent_id: Option<&str>, content: &str) -> Result<(Option<String>, String), PgRwError> {
    let parent = match parent_id {
        None => None,
        Some(raw) => {
            let t = raw.trim();
            if t.is_empty() || t.chars().count() > 180 { return Err(PgRwError::BadRequest("parentId 형식이 올바르지 않아요.".into())); }
            Some(t.to_string())
        }
    };
    let text = content.trim();
    if text.is_empty() || text.chars().count() > COMMENT_MAX_CHARS { return Err(PgRwError::BadRequest("댓글 내용은 1~700자여야 해요.".into())); }
    Ok((parent, text.to_string()))
}

pub fn validate_review_input(input: &UpsertMarketReviewInput) -> Result<UpsertMarketReviewInput, PgRwError> {
    if !(1..=5).contains(&input.rating) { return Err(PgRwError::BadRequest("평점은 1~5 정수여야 해요.".into())); }
    let title = input.title.trim();
    if title.is_empty() || title.chars().count() > REVIEW_TITLE_MAX_CHARS { return Err(PgRwError::BadRequest("리뷰 제목은 1~80자여야 해요.".into())); }
    let content = input.content.trim();
    if content.is_empty() || content.chars().count() > REVIEW_CONTENT_MAX_CHARS { return Err(PgRwError::BadRequest("리뷰 본문은 1~1000자여야 해요.".into())); }
    let role_tag = match input.role_tag.as_deref() {
        None => None,
        Some(raw) => {
            let t = raw.trim();
            if t.chars().count() > REVIEW_ROLE_MAX_CHARS { return Err(PgRwError::BadRequest("역할 태그는 40자 이하여야 해요.".into())); }
            (!t.is_empty()).then(|| t.to_string())
        }
    };
    if input.tags.len() > REVIEW_MAX_TAGS { return Err(PgRwError::BadRequest("태그는 최대 5개까지 지정할 수 있어요.".into())); }
    let (mut seen, mut tags) = (HashSet::new(), Vec::with_capacity(input.tags.len()));
    for raw in &input.tags {
        let t = raw.trim();
        if t.is_empty() || t.chars().count() > REVIEW_TAG_MAX_CHARS { return Err(PgRwError::BadRequest("태그 형식이 올바르지 않아요.".into())); }
        if seen.insert(t.to_string()) { tags.push(t.to_string()); }
    }
    Ok(UpsertMarketReviewInput { rating: input.rating, title: title.to_string(), content: content.to_string(), role_tag, tags })
}

fn author_json(user_id: &str, name: Option<&str>, img: Option<&str>, color: Option<&str>, pub_id: &str, ev: &HashMap<String, MembershipEvidence>, deleted: bool) -> Value {
    if deleted { return json!({ "id": "deleted", "name": "삭제됨", "avatar": null, "badge": "member" }); }
    let badge = if user_id == pub_id { "publisher" }
        else if ev.get(user_id).is_some_and(|e| e.studio_install_verified) { "studio-verified" }
        else if ev.contains_key(user_id) { "library-member" } else { "member" };
    json!({ "id": user_id, "name": bounded_text(name, "창작자", 80), "avatar": nullable_bounded_text(img.filter(|s| !s.trim().is_empty()).or(color), 2_048), "badge": badge })
}

async fn load_visible_resource(client: &PgRwClient<'_>, resource_id: &str) -> Result<VisibleResource, PgRwError> {
    let row = client.query_opt(SELECT_PUBLIC_VISIBLE_RESOURCE_SQL, &[&resource_id]).await
        .map_err(|e| map_pg_unavailable("creator_marketplace.social.resource", e))?
        .ok_or_else(|| PgRwError::NotFound(RESOURCE_NOT_FOUND_MSG.into()))?;
    Ok(VisibleResource {
        id: col(&row, 0, "social.res.id")?, publisher_id: col(&row, 1, "social.res.pub")?,
        package_id: col(&row, 2, "social.res.pkg")?, kind: col(&row, 3, "social.res.kind")?, resource_version: col(&row, 4, "social.res.ver")?,
    })
}

async fn load_is_admin(client: &PgRwClient<'_>, viewer_id: Option<&str>) -> Result<bool, PgRwError> {
    let Some(uid) = viewer_id else { return Ok(false); };
    let Some(row) = client.query_opt(SELECT_ACTOR_IS_ADMIN_SQL, &[&uid]).await.map_err(|e| map_pg_unavailable("creator_marketplace.social.admin", e))? else {
        return Ok(false);
    };
    col(&row, 0, "creator_marketplace.social.admin.decode")
}

async fn probe_table(client: &PgRwClient<'_>, sql: &str) -> Result<bool, PgRwError> {
    let Some(row) = client.query_opt(sql, &[]).await.map_err(|e| map_pg_unavailable("creator_marketplace.social.probe", e))? else {
        return Ok(false);
    };
    col(&row, 0, "creator_marketplace.social.probe.decode")
}

async fn load_membership(client: &PgRwClient<'_>, pub_id: &str, pkg_id: &str, user_ids: &[String]) -> Result<HashMap<String, MembershipEvidence>, PgRwError> {
    if user_ids.is_empty() { return Ok(HashMap::new()); }
    let rows = client.query(SELECT_LIBRARY_MEMBERSHIP_SQL, &[&user_ids, &pub_id, &pkg_id]).await
        .map_err(|e| map_pg_unavailable("creator_marketplace.social.membership", e))?;
    let mut out = HashMap::with_capacity(rows.len());
    for row in rows {
        out.insert(col(&row, 0, "social.mem.u")?, MembershipEvidence {
            membership: if col::<bool>(&row, 1, "social.mem.arch")? { "archived" } else { "active" },
            studio_install_verified: col(&row, 2, "social.mem.verif")?, last_confirmed_version: col(&row, 3, "social.mem.ver")?,
        });
    }
    Ok(out)
}

fn decode_comment_row(row: &Row, fallback: &str) -> Result<CommentRow, PgRwError> {
    let created: Option<String> = col(row, 4, "social.c.ts")?;
    Ok(CommentRow {
        id: col(row, 0, "social.c.id")?, parent_id: col(row, 1, "social.c.pid")?, text: col(row, 2, "social.c.txt")?,
        deleted: col(row, 3, "social.c.del")?, created_at: created.unwrap_or_else(|| fallback.to_string()),
        user_id: col(row, 5, "social.c.uid")?, author_name: col(row, 6, "social.c.name")?, avatar_image: col(row, 7, "social.c.img")?, avatar_color: col(row, 8, "social.c.av")?,
    })
}

fn decode_review_row(row: &Row, fallback: &str, with_cur: bool) -> Result<ReviewRow, PgRwError> {
    let created: Option<String> = col(row, 4, "social.r.ts")?;
    let curation = if with_cur { Some((col(row, 9, "social.r.pl")?, col(row, 10, "social.r.rev")?)) } else { None };
    Ok(ReviewRow {
        id: col(row, 0, "social.r.id")?, rating_x10: col(row, 1, "social.r.rate")?, text: col(row, 2, "social.r.txt")?,
        tags: col(row, 3, "social.r.tags")?, created_at: created.unwrap_or_else(|| fallback.to_string()),
        user_id: col(row, 5, "social.r.uid")?, author_name: col(row, 6, "social.r.name")?, avatar_image: col(row, 7, "social.r.img")?, avatar_color: col(row, 8, "social.r.av")?, curation,
    })
}

pub async fn build_social_page_in_client(client: &PgRwClient<'_>, resource_id: &str, viewer_id: Option<&str>, rep: SocialRepresentation) -> Result<Value, PgRwError> {
    let resource = load_visible_resource(client, resource_id).await?;
    let key = social_thread_id(&resource.publisher_id, &resource.package_id);
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let curation_ready = rep.include_review_curation && probe_table(client, PROBE_CURATION_TABLE_SQL).await?;
    let (root_cap, reply_cap, rev_cap) = (COMMENT_PAGE_SIZE + 1, REPLY_PAGE_SIZE + 1, REVIEW_PAGE_SIZE + 1);

    let root_raw = client.query(SELECT_ROOT_COMMENTS_SQL, &[&key, &root_cap]).await.map_err(|e| map_pg_unavailable("social.roots", e))?;
    let roots_truncated = root_raw.len() as i64 > COMMENT_PAGE_SIZE;
    let (mut comments, mut root_ids) = (Vec::with_capacity(root_raw.len()), Vec::new());
    for row in root_raw.iter().take(COMMENT_PAGE_SIZE as usize) {
        let parsed = decode_comment_row(row, &now_iso)?;
        root_ids.push(parsed.id.clone());
        comments.push(parsed);
    }
    let replies_truncated = if root_ids.is_empty() {
        false
    } else {
        let reply_raw = client.query(SELECT_CHILD_COMMENTS_SQL, &[&key, &root_ids, &reply_cap]).await.map_err(|e| map_pg_unavailable("social.replies", e))?;
        for row in reply_raw.iter().take(REPLY_PAGE_SIZE as usize) { comments.push(decode_comment_row(row, &now_iso)?); }
        reply_raw.len() as i64 > REPLY_PAGE_SIZE
    };
    let total_comment_count = client.query_opt(COUNT_COMMENTS_SQL, &[&key]).await.map_err(|e| map_pg_unavailable("social.c_cnt", e))?
        .map(|r| col::<i64>(&r, 0, "social.c_cnt")).transpose()?.unwrap_or(0);

    let rev_sql = if curation_ready { SELECT_MARKET_REVIEWS_CURATED_SQL } else { SELECT_MARKET_REVIEWS_SQL };
    let rev_raw = client.query(rev_sql, &[&key, &rev_cap]).await.map_err(|e| map_pg_unavailable("social.reviews", e))?;
    let reviews_truncated = rev_raw.len() as i64 > REVIEW_PAGE_SIZE;
    let mut reviews = Vec::with_capacity(rev_raw.len());
    for row in rev_raw.iter().take(REVIEW_PAGE_SIZE as usize) { reviews.push(decode_review_row(row, &now_iso, curation_ready)?); }
    let my_review_id = match viewer_id {
        Some(vid) => match client.query_opt(SELECT_MY_MARKET_REVIEW_SQL, &[&key, &vid]).await.map_err(|e| map_pg_unavailable("social.my_rev", e))? {
            Some(r) => {
                let mine = decode_review_row(&r, &now_iso, false)?;
                let id = mine.id.clone();
                if !reviews.iter().any(|x| x.id == id) { reviews.push(mine); }
                Some(id)
            }
            None => None,
        },
        None => None,
    };
    let (total_reviews, average, recommended, d1, d2, d3, d4, d5) = match client.query_opt(SELECT_REVIEW_STATS_SQL, &[&key]).await.map_err(|e| map_pg_unavailable("social.stats", e))? {
        Some(r) => (col::<i64>(&r, 0, "s.t")?, col::<f64>(&r, 1, "s.a")?, col::<i64>(&r, 2, "s.rec")?, col::<i64>(&r, 3, "s.1")?, col::<i64>(&r, 4, "s.2")?, col::<i64>(&r, 5, "s.3")?, col::<i64>(&r, 6, "s.4")?, col::<i64>(&r, 7, "s.5")?),
        None => (0, 0.0, 0, 0, 0, 0, 0, 0),
    };

    let mut author_set = HashSet::new();
    for c in &comments { author_set.insert(c.user_id.clone()); }
    for r in &reviews { author_set.insert(r.user_id.clone()); }
    if let Some(vid) = viewer_id { author_set.insert(vid.to_string()); }
    let author_ids: Vec<String> = author_set.into_iter().collect();
    let evidence = load_membership(client, &resource.publisher_id, &resource.package_id, &author_ids).await?;
    let reviewer_ids: Vec<String> = reviews.iter().map(|r| r.user_id.clone()).collect();
    let review_ids: Vec<String> = reviews.iter().map(|r| r.id.clone()).collect();
    let verified_purchasers = if rep.include_purchase_verification && !reviewer_ids.is_empty() {
        let product_id = format!("{}/{}", resource.publisher_id, resource.package_id);
        client.query(SELECT_VERIFIED_PURCHASERS_SQL, &[&reviewer_ids, &resource.publisher_id, &product_id]).await
            .map_err(|e| map_pg_unavailable("social.purchasers", e))?.into_iter().filter_map(|r| r.try_get::<_, String>(0).ok()).collect()
    } else { HashSet::new() };

    let photos_enabled = rep.include_review_photos && probe_table(client, PROBE_PHOTO_ATTACHMENT_TABLE_SQL).await?;
    let mut photo_map: HashMap<String, Vec<Value>> = HashMap::new();
    if photos_enabled && !review_ids.is_empty() {
        for row in client.query(SELECT_PUBLIC_REVIEW_PHOTOS_SQL, &[&review_ids, &key]).await.map_err(|e| map_pg_unavailable("social.photos", e))? {
            let (rid, att_id) = (col::<String>(&row, 0, "p.rid")?, col::<String>(&row, 1, "p.id")?);
            photo_map.entry(rid).or_default().push(json!({
                "id": att_id, "contentUrl": format!("/api/creator/marketplace/resources/{}/review-attachments/{att_id}/content", resource.id),
                "contentType": col::<String>(&row, 2, "p.ct")?, "width": col::<i32>(&row, 3, "p.w")?, "height": col::<i32>(&row, 4, "p.h")?, "byteLength": col::<i32>(&row, 5, "p.len")?,
            }));
        }
    }

    let mut interaction_ids: Vec<String> = comments.iter().map(|c| c.id.clone()).chain(reviews.iter().map(|r| r.id.clone())).collect();
    interaction_ids.sort();
    interaction_ids.dedup();
    let (mut like_counts, mut viewer_likes) = (HashMap::new(), HashSet::new());
    if !interaction_ids.is_empty() {
        for r in client.query(SELECT_LIKE_COUNTS_SQL, &[&interaction_ids]).await.map_err(|e| map_pg_unavailable("social.lc", e))? {
            like_counts.insert(col::<String>(&r, 0, "lc.id")?, col::<i64>(&r, 1, "lc.n")?);
        }
        if let Some(vid) = viewer_id {
            for r in client.query(SELECT_VIEWER_LIKES_SQL, &[&vid, &interaction_ids]).await.map_err(|e| map_pg_unavailable("social.vl", e))? {
                viewer_likes.insert(col::<String>(&r, 0, "vl.id")?);
            }
        }
    }
    let viewer_is_admin = load_is_admin(client, viewer_id).await?;
    let comments_json: Vec<Value> = comments.iter().map(|c| json!({
        "id": c.id, "resourceId": resource.id, "parentId": c.parent_id, "depth": usize::from(c.parent_id.is_some()),
        "author": author_json(&c.user_id, c.author_name.as_deref(), c.avatar_image.as_deref(), c.avatar_color.as_deref(), &resource.publisher_id, &evidence, c.deleted),
        "content": if c.deleted { String::new() } else { bounded_text(Some(&c.text), "", COMMENT_MAX_CHARS) },
        "deleted": c.deleted, "likeCount": if c.deleted { 0 } else { *like_counts.get(&c.id).unwrap_or(&0) },
        "likedByViewer": !c.deleted && viewer_likes.contains(&c.id),
        "canDelete": !c.deleted && viewer_id.is_some_and(|vid| vid == c.user_id || viewer_is_admin), "createdAt": c.created_at,
    })).collect();
    let reviews_json: Vec<Value> = reviews.iter().map(|r| {
        let p = parse_stored_review(&r.text, &resource.resource_version, evidence.get(&r.user_id));
        let mut obj = json!({
            "id": r.id, "resourceId": resource.id,
            "author": author_json(&r.user_id, r.author_name.as_deref(), r.avatar_image.as_deref(), r.avatar_color.as_deref(), &resource.publisher_id, &evidence, false),
            "rating": ((r.rating_x10 + 5) / 10).clamp(1, 5), "title": p.title, "content": p.content, "roleTag": p.role_tag,
            "tags": normalize_tags(&r.tags), "qualification": p.qualification, "sourceResourceVersion": p.source_version,
            "installedResourceVersion": p.installed_version, "helpfulCount": *like_counts.get(&r.id).unwrap_or(&0),
            "helpfulByViewer": viewer_likes.contains(&r.id), "isMine": viewer_id.is_some_and(|vid| vid == r.user_id),
            "canDelete": viewer_id.is_some_and(|vid| vid == r.user_id), "createdAt": r.created_at,
        });
        if let Some(m) = obj.as_object_mut() {
            if rep.include_purchase_verification { m.insert("verifiedPurchase".into(), json!(verified_purchasers.contains(&r.user_id))); }
            if photos_enabled { m.insert("attachments".into(), json!(photo_map.get(&r.id).cloned().unwrap_or_default())); }
            if curation_ready {
                let (pl, rev) = r.curation.clone().unwrap_or_else(|| ("normal".into(), 0));
                m.insert("curation".into(), json!({ "placement": pl, "revision": rev }));
            }
        }
        obj
    }).collect();

    let viewer_ev = viewer_id.and_then(|vid| evidence.get(vid));
    let verif_supported = STUDIO_CONFIRMABLE_KINDS.contains(&resource.kind.as_str());
    let requirement = if viewer_id.is_none() { "login" }
        else if viewer_id == Some(resource.publisher_id.as_str()) { "publisher-cannot-review" }
        else if viewer_ev.is_none() { "add-to-library" }
        else if verif_supported && !viewer_ev.is_some_and(|e| e.studio_install_verified) { "open-in-studio" } else { "none" };
    let qualification = if requirement != "none" { "none" } else if viewer_ev.is_some_and(|e| e.studio_install_verified) { "studio" } else { "library" };
    let recommend_pct = if total_reviews > 0 { ((recommended as f64 / total_reviews as f64) * 100.0).round() as i64 } else { 0 };
    let mut viewer_obj = json!({
        "authenticated": viewer_id.is_some(), "libraryMembership": viewer_ev.map_or("none", |e| e.membership),
        "studioVerificationSupported": verif_supported, "studioInstallVerified": viewer_ev.is_some_and(|e| e.studio_install_verified),
        "canComment": viewer_id.is_some(), "canReview": requirement == "none", "reviewQualification": qualification,
        "reviewRequirement": requirement, "myReviewId": my_review_id,
    });
    if curation_ready { if let Some(m) = viewer_obj.as_object_mut() { m.insert("canCurateReviews".into(), json!(viewer_is_admin)); } }
    let mut page = json!({
        "resourceId": resource.id, "publisherId": resource.publisher_id, "packageId": resource.package_id, "resourceVersion": resource.resource_version,
        "comments": comments_json, "reviews": reviews_json,
        "stats": { "average": average, "totalCount": total_reviews, "recommendPercentage": recommend_pct, "distribution": { "1": d1, "2": d2, "3": d3, "4": d4, "5": d5 } },
        "viewer": viewer_obj, "totalCommentCount": total_comment_count, "generatedAt": now_iso,
        "truncated": { "comments": roots_truncated || replies_truncated || total_comment_count > comments.len() as i64, "reviews": reviews_truncated },
    });
    if rep.include_review_photos { if let Some(m) = page.as_object_mut() { m.insert("reviewPhotos".into(), json!({ "enabled": photos_enabled })); } }
    Ok(page)
}

pub fn get_social_page(pool: &PgRwPool, resource_id: &str, viewer_id: Option<&str>, rep: SocialRepresentation) -> Result<Value, PgRwError> {
    let (rid, vid) = (resource_id.trim().to_string(), viewer_id.map(str::trim).filter(|s| !s.is_empty()).map(str::to_string));
    pool.with_query_client(move |client| Box::pin(async move { build_social_page_in_client(&client, &rid, vid.as_deref(), rep).await }))
}

pub fn create_comment(pool: &PgRwPool, resource_id: &str, user_id: &str, parent_id: Option<&str>, content: &str, rep: SocialRepresentation) -> Result<Value, PgRwError> {
    let (uid, rid, cid) = (require_user(user_id)?, resource_id.trim().to_string(), random_uuid_v4());
    let (pid, text) = validate_comment_input(parent_id, content)?;
    pool.with_rw_tx(move |tx| Box::pin(async move {
        super::require_active_actor_tx(tx, &uid).await?;
        let client = PgRwClient::Tx(tx);
        let resource = load_visible_resource(&client, &rid).await?;
        let key = social_thread_id(&resource.publisher_id, &resource.package_id);
        if let Some(ref parent) = pid {
            let prow = client.query_opt(LOCK_MARKET_COMMENT_PARENT_SQL, &[parent, &key]).await.map_err(|e| map_pg_unavailable("comment.parent", e))?
                .ok_or_else(|| PgRwError::NotFound("답글 대상 댓글을 찾을 수 없어요.".into()))?;
            if col::<Option<String>>(&prow, 0, "comment.parent_id")?.is_some() { return Err(PgRwError::BadRequest("답글은 한 단계까지만 작성할 수 있어요.".into())); }
            if col::<bool>(&prow, 1, "comment.deleted")? { return Err(PgRwError::BadRequest("삭제된 댓글에는 답글을 작성할 수 없어요.".into())); }
        }
        client.execute(INSERT_MARKET_COMMENT_SQL, &[&cid, &key, &pid, &uid, &text]).await.map_err(|e| map_pg_unavailable("comment.insert", e))?;
        build_social_page_in_client(&client, &rid, Some(&uid), rep).await
    }))
}

pub fn delete_comment(pool: &PgRwPool, resource_id: &str, comment_id: &str, user_id: &str, rep: SocialRepresentation) -> Result<Value, PgRwError> {
    let (uid, rid, cid) = (require_user(user_id)?, resource_id.trim().to_string(), comment_id.trim().to_string());
    pool.with_rw_tx(move |tx| Box::pin(async move {
        super::require_active_actor_tx(tx, &uid).await?;
        let client = PgRwClient::Tx(tx);
        let resource = load_visible_resource(&client, &rid).await?;
        let key = social_thread_id(&resource.publisher_id, &resource.package_id);
        let row = client.query_opt(LOCK_MARKET_COMMENT_FOR_DELETE_SQL, &[&cid, &key]).await.map_err(|e| map_pg_unavailable("comment.lock", e))?
            .ok_or_else(|| PgRwError::NotFound("댓글을 찾을 수 없어요.".into()))?;
        if col::<bool>(&row, 1, "comment.del")? { return build_social_page_in_client(&client, &rid, Some(&uid), rep).await; }
        if col::<String>(&row, 0, "comment.owner")? != uid {
            super::require_staff_actor_tx(tx, &uid).await.map_err(|err| match err {
                PgRwError::Forbidden(_) => PgRwError::Forbidden("작성자만 댓글을 삭제할 수 있어요.".into()),
                other => other,
            })?;
        }
        let has_child = client.query_opt(SELECT_MARKET_COMMENT_HAS_CHILD_SQL, &[&key, &cid]).await.map_err(|e| map_pg_unavailable("comment.child", e))?.is_some();
        client.execute(DELETE_INTERACTION_LIKES_SQL, &[&cid]).await.map_err(|e| map_pg_unavailable("comment.likes", e))?;
        let del_sql = if has_child { SOFT_DELETE_MARKET_COMMENT_SQL } else { HARD_DELETE_MARKET_COMMENT_SQL };
        client.execute(del_sql, &[&cid, &key]).await.map_err(|e| map_pg_unavailable("comment.delete", e))?;
        build_social_page_in_client(&client, &rid, Some(&uid), rep).await
    }))
}

pub fn toggle_comment_like(pool: &PgRwPool, resource_id: &str, comment_id: &str, user_id: &str, rep: SocialRepresentation) -> Result<Value, PgRwError> {
    let (uid, rid, cid) = (require_user(user_id)?, resource_id.trim().to_string(), comment_id.trim().to_string());
    pool.with_rw_tx(move |tx| Box::pin(async move {
        super::require_active_actor_tx(tx, &uid).await?;
        let client = PgRwClient::Tx(tx);
        let resource = load_visible_resource(&client, &rid).await?;
        let key = social_thread_id(&resource.publisher_id, &resource.package_id);
        let Some(row) = client.query_opt(LOCK_MARKET_COMMENT_PARENT_SQL, &[&cid, &key]).await.map_err(|e| map_pg_unavailable("comment_like.check", e))? else {
            return Err(PgRwError::NotFound("댓글을 찾을 수 없어요.".into()));
        };
        if col::<bool>(&row, 1, "comment_like.del")? { return Err(PgRwError::NotFound("댓글을 찾을 수 없어요.".into())); }
        if client.execute(DELETE_USER_INTERACTION_LIKE_SQL, &[&uid, &cid]).await.map_err(|e| map_pg_unavailable("comment_like.del", e))? == 0 {
            client.execute(INSERT_USER_INTERACTION_LIKE_SQL, &[&uid, &cid]).await.map_err(|e| map_pg_unavailable("comment_like.ins", e))?;
        }
        build_social_page_in_client(&client, &rid, Some(&uid), rep).await
    }))
}

pub async fn upsert_review_in_client(client: &PgRwClient<'_>, resource_id: &str, user_id: &str, input: &UpsertMarketReviewInput) -> Result<String, PgRwError> {
    let clean = validate_review_input(input)?;
    let resource = load_visible_resource(client, resource_id).await?;
    if resource.publisher_id == user_id { return Err(PgRwError::Forbidden("배급자는 자신의 리소스를 평가할 수 없어요.".into())); }
    let evidence = load_membership(client, &resource.publisher_id, &resource.package_id, &[user_id.to_string()]).await?;
    let Some(mem) = evidence.get(user_id) else { return Err(PgRwError::Forbidden("계정 라이브러리에 리소스를 추가한 뒤 평가할 수 있어요.".into())); };
    let (qualification, installed_ver) = if mem.studio_install_verified {
        ("studio", mem.last_confirmed_version.clone())
    } else if STUDIO_CONFIRMABLE_KINDS.contains(&resource.kind.as_str()) {
        return Err(PgRwError::Forbidden("Studio에서 설치를 완료한 뒤 평가할 수 있어요.".into()));
    } else { ("library", None) };
    let key = social_thread_id(&resource.publisher_id, &resource.package_id);
    let payload = serialize_market_review_payload(&clean, &resource.resource_version, qualification, installed_ver.as_deref());
    let tags_json = Value::Array(clean.tags.into_iter().map(Value::String).collect());
    let (rating_x10, new_id) = (clean.rating * 10, random_uuid_v4());
    let row = client.query_opt(UPSERT_MARKET_REVIEW_SQL, &[&new_id, &user_id, &key, &rating_x10, &payload, &tags_json]).await
        .map_err(|e| map_pg_unavailable("review.upsert", e))?.ok_or_else(|| PgRwError::NotFound("리뷰를 저장할 수 없어요.".into()))?;
    col(&row, 0, "review.upsert.id")
}

pub fn upsert_review(pool: &PgRwPool, resource_id: &str, user_id: &str, input: &UpsertMarketReviewInput, rep: SocialRepresentation) -> Result<(String, Value), PgRwError> {
    let (uid, rid, owned) = (require_user(user_id)?, resource_id.trim().to_string(), input.clone());
    pool.with_rw_tx(move |tx| Box::pin(async move {
        super::require_active_actor_tx(tx, &uid).await?;
        let client = PgRwClient::Tx(tx);
        let review_id = upsert_review_in_client(&client, &rid, &uid, &owned).await?;
        let page = build_social_page_in_client(&client, &rid, Some(&uid), rep).await?;
        Ok((review_id, page))
    }))
}

pub fn delete_review(pool: &PgRwPool, resource_id: &str, user_id: &str, rep: SocialRepresentation) -> Result<Value, PgRwError> {
    let (uid, rid) = (require_user(user_id)?, resource_id.trim().to_string());
    pool.with_rw_tx(move |tx| Box::pin(async move {
        super::require_active_actor_tx(tx, &uid).await?;
        let client = PgRwClient::Tx(tx);
        let resource = load_visible_resource(&client, &rid).await?;
        let key = social_thread_id(&resource.publisher_id, &resource.package_id);
        let row = client.query_opt(LOCK_MY_MARKET_REVIEW_SQL, &[&key, &uid]).await.map_err(|e| map_pg_unavailable("review.lock", e))?
            .ok_or_else(|| PgRwError::NotFound("내 리뷰를 찾을 수 없어요.".into()))?;
        let review_id: String = col(&row, 0, "review.delete.id")?;
        if probe_table(&client, PROBE_PHOTO_ATTACHMENT_TABLE_SQL).await? {
            client.execute(RETIRE_REVIEW_ATTACHMENTS_SQL, &[&review_id]).await.map_err(|e| map_pg_unavailable("review.attachments", e))?;
        }
        client.execute(DELETE_INTERACTION_LIKES_SQL, &[&review_id]).await.map_err(|e| map_pg_unavailable("review.likes", e))?;
        client.execute(DELETE_MARKET_REVIEW_SQL, &[&review_id, &uid, &key]).await.map_err(|e| map_pg_unavailable("review.delete", e))?;
        build_social_page_in_client(&client, &rid, Some(&uid), rep).await
    }))
}

pub fn toggle_review_helpful(pool: &PgRwPool, resource_id: &str, review_id: &str, user_id: &str, rep: SocialRepresentation) -> Result<Value, PgRwError> {
    let (uid, rid, target_id) = (require_user(user_id)?, resource_id.trim().to_string(), review_id.trim().to_string());
    pool.with_rw_tx(move |tx| Box::pin(async move {
        super::require_active_actor_tx(tx, &uid).await?;
        let client = PgRwClient::Tx(tx);
        let resource = load_visible_resource(&client, &rid).await?;
        let key = social_thread_id(&resource.publisher_id, &resource.package_id);
        let row = client.query_opt(LOCK_MARKET_REVIEW_FOR_HELPFUL_SQL, &[&target_id, &key]).await.map_err(|e| map_pg_unavailable("helpful.check", e))?
            .ok_or_else(|| PgRwError::NotFound("리뷰를 찾을 수 없어요.".into()))?;
        if col::<String>(&row, 0, "helpful.owner")? == uid { return Err(PgRwError::Forbidden("자신의 리뷰에는 도움 반응을 남길 수 없어요.".into())); }
        if client.execute(DELETE_USER_INTERACTION_LIKE_SQL, &[&uid, &target_id]).await.map_err(|e| map_pg_unavailable("helpful.del", e))? == 0 {
            client.execute(INSERT_USER_INTERACTION_LIKE_SQL, &[&uid, &target_id]).await.map_err(|e| map_pg_unavailable("helpful.ins", e))?;
        }
        build_social_page_in_client(&client, &rid, Some(&uid), rep).await
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn assert_no_ddl_and_sequential_params(sql: &str, expected: usize) {
        let upper = sql.to_ascii_uppercase();
        for kw in ["CREATE ", "ALTER ", "DROP ", "TRUNCATE ", "GRANT ", "REVOKE "] { assert!(!upper.contains(kw), "DDL forbidden ({kw}): {sql}"); }
        let (mut seen, bytes, mut i) = (HashSet::new(), sql.as_bytes(), 0_usize);
        while i < bytes.len() {
            if bytes[i] == b'$' {
                let mut end = i + 1;
                while end < bytes.len() && bytes[end].is_ascii_digit() { end += 1; }
                if end > i + 1 { seen.insert(sql[i + 1..end].parse::<usize>().expect("placeholder")); i = end; continue; }
            }
            i += 1;
        }
        assert_eq!(seen.len(), expected, "placeholder mismatch: {sql}");
        for idx in 1..=expected { assert!(seen.contains(&idx), "missing ${idx}: {sql}"); }
    }

    #[test]
    fn social_sql_distinguishes_naive_utc_and_timestamptz_and_is_ro_lock_free() {
        for (sql, count) in [
            (PROBE_PHOTO_ATTACHMENT_TABLE_SQL, 0), (PROBE_CURATION_TABLE_SQL, 0), (SELECT_PUBLIC_VISIBLE_RESOURCE_SQL, 1),
            (SELECT_ACTOR_IS_ADMIN_SQL, 1), (SELECT_ROOT_COMMENTS_SQL, 2), (SELECT_CHILD_COMMENTS_SQL, 3), (COUNT_COMMENTS_SQL, 1),
            (SELECT_MARKET_REVIEWS_SQL, 2), (SELECT_MARKET_REVIEWS_CURATED_SQL, 2), (SELECT_MY_MARKET_REVIEW_SQL, 2),
            (SELECT_REVIEW_STATS_SQL, 1), (SELECT_LIBRARY_MEMBERSHIP_SQL, 3), (SELECT_VERIFIED_PURCHASERS_SQL, 3),
            (SELECT_PUBLIC_REVIEW_PHOTOS_SQL, 2), (SELECT_LIKE_COUNTS_SQL, 1), (SELECT_VIEWER_LIKES_SQL, 2),
            (LOCK_MARKET_COMMENT_PARENT_SQL, 2), (INSERT_MARKET_COMMENT_SQL, 5), (LOCK_MARKET_COMMENT_FOR_DELETE_SQL, 2),
            (SELECT_MARKET_COMMENT_HAS_CHILD_SQL, 2), (DELETE_INTERACTION_LIKES_SQL, 1), (SOFT_DELETE_MARKET_COMMENT_SQL, 2),
            (HARD_DELETE_MARKET_COMMENT_SQL, 2), (DELETE_USER_INTERACTION_LIKE_SQL, 2), (INSERT_USER_INTERACTION_LIKE_SQL, 2),
            (UPSERT_MARKET_REVIEW_SQL, 6), (LOCK_MY_MARKET_REVIEW_SQL, 2), (RETIRE_REVIEW_ATTACHMENTS_SQL, 1), (DELETE_MARKET_REVIEW_SQL, 3),
            (LOCK_MARKET_REVIEW_FOR_HELPFUL_SQL, 2), (SELECT_WORK_COMMENTS_SQL, 2), (INSERT_WORK_COMMENT_SQL, 5),
            (INSERT_WORK_COMMENT_LIKE_SQL, 2), (DELETE_WORK_COMMENT_LIKE_SQL, 2),
        ] { assert_no_ddl_and_sequential_params(sql, count); }
        for ro in [
            PROBE_PHOTO_ATTACHMENT_TABLE_SQL, PROBE_CURATION_TABLE_SQL, SELECT_PUBLIC_VISIBLE_RESOURCE_SQL, SELECT_ACTOR_IS_ADMIN_SQL,
            SELECT_ROOT_COMMENTS_SQL, SELECT_CHILD_COMMENTS_SQL, COUNT_COMMENTS_SQL, SELECT_MARKET_REVIEWS_SQL,
            SELECT_MARKET_REVIEWS_CURATED_SQL, SELECT_MY_MARKET_REVIEW_SQL, SELECT_REVIEW_STATS_SQL, SELECT_LIBRARY_MEMBERSHIP_SQL,
            SELECT_VERIFIED_PURCHASERS_SQL, SELECT_PUBLIC_REVIEW_PHOTOS_SQL, SELECT_LIKE_COUNTS_SQL, SELECT_VIEWER_LIKES_SQL, SELECT_WORK_COMMENTS_SQL,
        ] { assert!(!ro.contains("FOR UPDATE") && !ro.contains("FOR SHARE"), "lock-free RO: {ro}"); }
        for naive in [SELECT_ROOT_COMMENTS_SQL, SELECT_CHILD_COMMENTS_SQL, SELECT_MARKET_REVIEWS_SQL, SELECT_MARKET_REVIEWS_CURATED_SQL, SELECT_MY_MARKET_REVIEW_SQL, SELECT_WORK_COMMENTS_SQL] {
            assert!(!naive.contains("AT TIME ZONE"), "naive UTC read must omit AT TIME ZONE: {naive}");
        }
        for w in [INSERT_MARKET_COMMENT_SQL, SOFT_DELETE_MARKET_COMMENT_SQL, UPSERT_MARKET_REVIEW_SQL, INSERT_WORK_COMMENT_SQL] {
            assert!(w.contains("(now() AT TIME ZONE 'UTC')"), "naive UTC write required: {w}");
        }
        assert!(INSERT_WORK_COMMENT_LIKE_SQL.contains("now()") && !INSERT_WORK_COMMENT_LIKE_SQL.contains("(now() AT TIME ZONE 'UTC')"));
        assert!(INSERT_WORK_COMMENT_LIKE_SQL.contains(r#"("createdAt" AT TIME ZONE 'UTC')"#));
        for forbidden in ["paymentKey", "objectPath", "bucket", "leaseToken", "reason", "updatedBy"] {
            assert!(!SELECT_PUBLIC_REVIEW_PHOTOS_SQL.contains(forbidden) && !SELECT_MARKET_REVIEWS_CURATED_SQL.contains(forbidden));
        }
        assert!(!SELECT_VERIFIED_PURCHASERS_SQL.split("FROM").next().unwrap_or("").contains("paymentKey"));
        assert!(!UPSERT_MARKET_REVIEW_SQL.split("DO UPDATE SET").nth(1).unwrap_or("").contains("hidden"));
        assert!(RETIRE_REVIEW_ATTACHMENTS_SQL.contains(r#""reviewId" = NULL"#) && RETIRE_REVIEW_ATTACHMENTS_SQL.contains(r#""state" = 'deleting'"#));
        assert!(SELECT_PUBLIC_VISIBLE_RESOURCE_SQL.contains(r#"u."mergedIntoUserId" IS NULL"#) && SELECT_ACTOR_IS_ADMIN_SQL.contains(r#""mergedIntoUserId" IS NULL"#));
        assert!(is_market_social_thread_id("toonspectrum:market-package:abc"));
        assert!(is_market_social_interaction_id("market-comment:1") && is_market_social_interaction_id("market-review:2"));
        assert!(is_market_social_reserved_id("  Market-Comment:1 ") && is_market_social_reserved_id("MARKET-REVIEW:2"));
        assert!(reject_reserved_market_id("webtoon-1").is_ok() && social_thread_id("p", "pkg").starts_with(SOCIAL_THREAD_PREFIX));
        assert!(validate_comment_input(None, "   ").is_err());
        assert!(validate_review_input(&UpsertMarketReviewInput { rating: 6, title: "t".into(), content: "c".into(), role_tag: None, tags: vec![] }).is_err());
    }
}
