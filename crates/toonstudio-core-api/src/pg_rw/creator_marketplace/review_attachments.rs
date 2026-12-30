#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 후기 사진 첨부(`0161`, 5개 라우트) PG17 직접 읽기/쓰기 저장소.
//!
//! - `public.creator_marketplace_review_attachment`: **RLS ON, 정책 0개, `PUBLIC`/`anon`/`authenticated` `REVOKE ALL`**.
//! - 첨부 시각 컬럼(`leaseExpiresAt`, `expiresAt`, `cleanupAt`, `createdAt`, `updatedAt`, `deletedAt`)은 **`timestamptz(3)`**
//!   (`now()` 쓰기, `AT TIME ZONE 'UTC'` 읽기). `public."review"."createdAt"`은 **naive UTC `timestamp`** (`AT TIME ZONE` 금지).
//! - 공개 DTO 및 `SELECT_PUBLIC_ATTACHMENTS_SQL`은 `objectPath`·`bucket`·`providerId`·`digest`·`leaseToken`·`reviewKey`·스토리지 자격증명을 제외한다.

use std::collections::{HashMap, HashSet};
use std::fmt;

use serde_json::{json, Value};
use tokio_postgres::types::FromSql;
use tokio_postgres::{Error as PgError, Row};

use crate::crypto::{base64url_decode, base64url_encode, format_iso8601_utc, parse_iso8601_ms, random_uuid_v4, sha256_hex, unix_timestamp_ms};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;

pub const ATTACHMENT_PROVIDER_R2: &str = "cloudflare-r2";
pub const ATTACHMENT_CONTENT_TYPE_PNG: &str = "image/png";
pub const ATTACHMENT_MAX_COUNT: usize = 5;
pub const ATTACHMENT_MAX_OUTPUT_BYTES: i32 = 4 * 1024 * 1024;
pub const ATTACHMENT_MAX_OUTPUT_DIMENSION: i32 = 1_600;
pub const ATTACHMENT_DAILY_LIMIT: i64 = 50;
pub const ATTACHMENT_PENDING_LIMIT: i64 = 10;
pub const PHOTO_REVIEW_DEFAULT_LIMIT: i64 = 12;
pub const PHOTO_REVIEW_MAX_LIMIT: i64 = 20;
pub const MAX_CURSOR_CHARS: usize = 512;

pub const PROBE_ATTACHMENT_TABLE_SQL: &str = r#"SELECT CASE WHEN to_regclass('public.creator_marketplace_review_attachment') IS NULL THEN false ELSE COALESCE(has_table_privilege(to_regclass('public.creator_marketplace_review_attachment'), 'SELECT'), false) END"#;
pub const LOCK_ACTIVE_USER_SQL: &str = r#"SELECT "id"::text FROM public."user" WHERE "id" = $1::text AND "status" = 'active' AND "deletedAt" IS NULL AND "mergedIntoUserId" IS NULL FOR UPDATE"#;
pub const SELECT_EXISTING_INTENT_SQL: &str = r#"SELECT "id"::text, "ownerId"::text, "titleId"::text, "state"::text, ("expiresAt" <= now())::bool, to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.creator_marketplace_review_attachment WHERE "ownerId" = $1::text AND "operationId" = $2::text LIMIT 1"#;
pub const COUNT_ATTACHMENT_QUOTA_SQL: &str = r#"SELECT count(*) FILTER (WHERE "createdAt" >= now() - interval '24 hours')::int8,
  count(*) FILTER (WHERE "reviewId" IS NULL AND "state" IN ('reserved', 'uploading', 'ready') AND "expiresAt" > now())::int8
FROM public.creator_marketplace_review_attachment WHERE "ownerId" = $1::text"#;
pub const INSERT_ATTACHMENT_INTENT_SQL: &str = r#"INSERT INTO public.creator_marketplace_review_attachment ("id", "ownerId", "operationId", "titleId", "resourceId", "position", "state", "expiresAt", "cleanupAt", "createdAt", "updatedAt")
VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, 0, 'reserved', now() + interval '24 hours', now() + interval '24 hours', now(), now())
RETURNING "id"::text, to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
pub const SELECT_OWNED_ATTACHMENT_RO_SQL: &str = r#"SELECT "id"::text, "ownerId"::text, "titleId"::text, "reviewId"::text, "state"::text, ("expiresAt" <= now())::bool
FROM public.creator_marketplace_review_attachment WHERE "id" = $1::text LIMIT 1"#;
pub const LOCK_ATTACHMENT_FOR_UPLOAD_SQL: &str = r#"SELECT "id"::text, "ownerId"::text, "titleId"::text, "reviewId"::text, "state"::text, ("expiresAt" <= now())::bool, "contentType"::text, "width"::int4, "height"::int4, "byteLength"::int4, "digest"::text,
  CASE WHEN "leaseExpiresAt" IS NULL THEN NULL ELSE to_char(("leaseExpiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END
FROM public.creator_marketplace_review_attachment WHERE "id" = $1::text FOR UPDATE"#;
pub const CLAIM_ATTACHMENT_UPLOAD_SQL: &str = r#"UPDATE public.creator_marketplace_review_attachment
SET "state" = 'uploading', "leaseToken" = $2::text, "leaseExpiresAt" = now() + interval '2 minutes', "cleanupAt" = now() + interval '3 minutes', "updatedAt" = now()
WHERE "id" = $1::text AND "state" = 'reserved' AND "reviewId" IS NULL AND "expiresAt" > now()
RETURNING "leaseToken"::text, to_char(("leaseExpiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
pub const PREPARE_ATTACHMENT_UPLOAD_SQL: &str = r#"UPDATE public.creator_marketplace_review_attachment
SET "providerId" = $3::text, "bucket" = $4::text, "objectPath" = $5::text, "digest" = $6::text, "byteLength" = $7::int4, "contentType" = $8::text, "width" = $9::int4, "height" = $10::int4, "updatedAt" = now()
WHERE "id" = $1::text AND "state" = 'uploading' AND "leaseToken" = $2::text AND "leaseExpiresAt" > now() AND "digest" IS NULL AND "reviewId" IS NULL"#;
pub const FINISH_ATTACHMENT_UPLOAD_SQL: &str = r#"UPDATE public.creator_marketplace_review_attachment
SET "state" = 'ready', "leaseToken" = NULL, "leaseExpiresAt" = NULL, "cleanupAt" = "expiresAt", "updatedAt" = now()
WHERE "id" = $1::text AND "state" = 'uploading' AND "leaseToken" = $2::text AND "leaseExpiresAt" > now() AND "reviewId" IS NULL
RETURNING "id"::text, "contentType"::text, "width"::int4, "height"::int4, "byteLength"::int4"#;
pub const FAIL_ATTACHMENT_UPLOAD_SQL: &str = r#"UPDATE public.creator_marketplace_review_attachment SET "state" = 'deleting', "leaseToken" = NULL, "updatedAt" = now() WHERE "id" = $1::text AND "state" = 'uploading' AND "leaseToken" = $2::text AND "reviewId" IS NULL"#;
pub const OBSERVE_RETIRED_UPLOAD_SQL: &str = r#"UPDATE public.creator_marketplace_review_attachment
SET "state" = 'deleting', "leaseToken" = NULL, "deletedAt" = NULL, "cleanupAt" = greatest(COALESCE("leaseExpiresAt", now()), now()) + interval '60 seconds', "updatedAt" = now()
WHERE "id" = $1::text AND "state" IN ('deleting', 'deleted') AND "reviewId" IS NULL AND "digest" = $2::text AND "bucket" = $3::text AND "providerId" = $4::text AND "objectPath" = $5::text"#;
pub const CANCEL_ATTACHMENT_SQL: &str = r#"UPDATE public.creator_marketplace_review_attachment SET "state" = 'deleting', "leaseToken" = NULL, "cleanupAt" = greatest(now(), COALESCE("leaseExpiresAt", now())) + interval '60 seconds', "updatedAt" = now() WHERE "id" = $1::text AND "reviewId" IS NULL"#;
pub const LOCK_REVIEW_FOR_BIND_SQL: &str = r#"SELECT "id"::text FROM public."review" WHERE "id" = $1::text AND "userId" = $2::text AND "titleId" = $3::text FOR UPDATE"#;
pub const SELECT_BOUND_ATTACHMENT_IDS_SQL: &str = r#"SELECT "id"::text FROM public.creator_marketplace_review_attachment WHERE "reviewId" = $1::text"#;
pub const LOCK_ATTACHMENTS_FOR_BIND_SQL: &str = r#"SELECT "id"::text, "ownerId"::text, "titleId"::text, "reviewId"::text, "reviewKey"::text, "state"::text, ("expiresAt" <= now())::bool,
  "providerId"::text, "bucket"::text, "objectPath"::text, "digest"::text, "contentType"::text, "byteLength"::int4, "width"::int4, "height"::int4
FROM public.creator_marketplace_review_attachment WHERE "id" = ANY($1::text[]) ORDER BY "id" ASC FOR UPDATE"#;
pub const DETACH_ATTACHMENT_SQL: &str = r#"UPDATE public.creator_marketplace_review_attachment SET "reviewId" = NULL, "state" = 'deleting', "leaseToken" = NULL, "cleanupAt" = greatest(now(), COALESCE("leaseExpiresAt", now())) + interval '60 seconds', "updatedAt" = now() WHERE "id" = $1::text"#;
pub const BIND_ATTACHMENT_SQL: &str = r#"UPDATE public.creator_marketplace_review_attachment SET "reviewId" = $2::text, "reviewKey" = $2::text, "position" = $3::int4, "updatedAt" = now() WHERE "id" = $1::text"#;
/// 서버 내부 객체 읽기 전용 조회(공개 JSON 직렬화 금지).
pub const SELECT_READABLE_ATTACHMENT_OBJECT_SQL: &str = r#"SELECT a."id"::text, a."providerId"::text, a."bucket"::text, a."objectPath"::text, a."digest"::text, a."byteLength"::int4, a."contentType"::text, a."width"::int4, a."height"::int4
FROM public.creator_marketplace_review_attachment AS a
LEFT JOIN public."review" AS r ON a."reviewId" = r."id"
LEFT JOIN public."user" AS u ON u."id" = a."ownerId"
WHERE a."id" = $1::text AND a."titleId" = $2::text AND a."state" = 'ready'
  AND ((a."reviewId" IS NOT NULL AND r."id" IS NOT NULL AND r."hidden" = false AND r."titleId" = $2::text AND a."ownerId" = r."userId")
    OR (a."reviewId" IS NULL AND a."reviewKey" IS NULL AND $3::text IS NOT NULL AND a."ownerId" = $3::text AND u."id" IS NOT NULL AND u."status" = 'active' AND u."deletedAt" IS NULL AND u."mergedIntoUserId" IS NULL AND a."expiresAt" > now()))
LIMIT 1"#;
/// 공개 투영 전용: 내부 `objectPath`, `bucket`, `providerId`, `digest`, `leaseToken`, `reviewKey` 미조회.
pub const SELECT_PUBLIC_ATTACHMENTS_SQL: &str = r#"SELECT a."reviewId"::text, a."id"::text, a."contentType"::text, a."width"::int4, a."height"::int4, a."byteLength"::int4
FROM public.creator_marketplace_review_attachment AS a INNER JOIN public."review" AS r ON a."reviewId" = r."id"
WHERE r."id" = ANY($1::text[]) AND r."titleId" = $2::text AND r."hidden" = false AND a."titleId" = $2::text AND a."ownerId" = r."userId" AND a."state" = 'ready'
ORDER BY a."position" ASC, a."id" ASC LIMIT 505"#;
pub const SELECT_PHOTO_CURSOR_ANCHOR_SQL: &str = r#"SELECT "reviewKey"::text FROM public.creator_marketplace_review_attachment WHERE "id" = $1::text AND "titleId" = $2::text LIMIT 1"#;
/// 포토 후기 페이지 조회: `review."createdAt"`은 naive UTC `timestamp` (`AT TIME ZONE` 금지).
pub const SELECT_PHOTO_REVIEWS_SQL: &str = r#"WITH scoped AS (
  SELECT r."id"::text AS "id", r."rating"::int4 AS "rating", r."text"::text AS "text", COALESCE(r."tags", '[]'::jsonb) AS "tags",
    r."userId"::text AS "userId", u."name"::text AS "authorName", u."image"::text AS "avatarImage", u."avatar"::text AS "avatarColor",
    date_trunc('milliseconds', COALESCE(r."createdAt", timestamp '1970-01-01 00:00:00')) AS "chrono",
    CASE WHEN $2::bool THEN COALESCE((SELECT CASE c."placement" WHEN 'featured' THEN 0 WHEN 'deprioritized' THEN 2 ELSE 1 END FROM public.creator_marketplace_review_curation AS c WHERE c."reviewId" = r."id"), 1) ELSE 1 END AS "prio",
    (SELECT a."id"::text FROM public.creator_marketplace_review_attachment AS a WHERE a."reviewId" = r."id" AND a."ownerId" = r."userId" AND a."titleId" = $1::text AND a."state" = 'ready' ORDER BY a."position" ASC, a."id" ASC LIMIT 1) AS "anchorId"
  FROM public."review" AS r INNER JOIN public."user" AS u ON u."id" = r."userId"
  WHERE r."titleId" = $1::text AND r."hidden" = false
    AND EXISTS (SELECT 1 FROM public.creator_marketplace_review_attachment AS a WHERE a."reviewId" = r."id" AND a."ownerId" = r."userId" AND a."titleId" = $1::text AND a."state" = 'ready')
)
SELECT s."id", s."rating", s."text", s."tags", s."userId", s."authorName", s."avatarImage", s."avatarColor", s."prio"::int4, to_char(s."chrono", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), s."anchorId"
FROM scoped AS s
WHERE ($3::text IS NULL OR (($2::bool AND s."prio" > $5::int4) OR ((NOT $2::bool OR s."prio" = $5::int4) AND (s."chrono" < $3::text::timestamp without time zone OR (s."chrono" = $3::text::timestamp without time zone AND s."id" < $4::text)))))
ORDER BY CASE WHEN $2::bool THEN s."prio" ELSE 1 END ASC, s."chrono" DESC, s."id" DESC LIMIT $6::int8"#;
pub const COUNT_PHOTO_REVIEWS_SQL: &str = r#"SELECT count(*)::int8 FROM public."review" AS r INNER JOIN public."user" AS u ON u."id" = r."userId"
WHERE r."titleId" = $1::text AND r."hidden" = false
  AND EXISTS (SELECT 1 FROM public.creator_marketplace_review_attachment AS a WHERE a."reviewId" = r."id" AND a."ownerId" = r."userId" AND a."titleId" = $1::text AND a."state" = 'ready')"#;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReviewAttachmentScope { pub title_id: String, pub resource_id: String }

#[derive(Clone, PartialEq, Eq)]
pub struct ReviewAttachmentObjectSpec {
    pub id: String, pub provider_id: String, pub bucket: String, pub object_path: String,
    pub digest: String, pub byte_length: i32, pub content_type: String, pub width: i32, pub height: i32,
}
impl fmt::Debug for ReviewAttachmentObjectSpec {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("ReviewAttachmentObjectSpec").field("id", &self.id).field("provider_id", &"[REDACTED]")
            .field("bucket", &"[REDACTED]").field("object_path", &"[REDACTED]").field("digest", &"[REDACTED]")
            .field("byte_length", &self.byte_length).field("content_type", &self.content_type)
            .field("width", &self.width).field("height", &self.height).finish()
    }
}

#[derive(Clone, PartialEq, Eq)]
pub struct ClaimedAttachmentUpload {
    pub id: String, pub state: String, pub lease_token: Option<String>, pub lease_expires_at: Option<String>,
    pub digest: Option<String>, pub byte_length: Option<i32>, pub content_type: Option<String>, pub width: Option<i32>, pub height: Option<i32>,
}
impl fmt::Debug for ClaimedAttachmentUpload {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("ClaimedAttachmentUpload").field("id", &self.id).field("state", &self.state)
            .field("lease_token", &self.lease_token.as_ref().map(|_| "[REDACTED]")).field("byte_length", &self.byte_length).finish()
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PhotoReviewQuery { pub cursor: Option<String>, pub limit: i64, pub curated: bool }
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PhotoCursor { pub anchor: String, pub created_at: String, pub priority: Option<i32> }
struct PhotoReviewRow { id: String, rating_x10: i32, text: String, tags: Value, user_id: String, author_name: Option<String>, avatar_image: Option<String>, avatar_color: Option<String>, priority: i32, created_at: String, anchor_id: String }

fn map_pg_unavailable(context: &str, err: PgError) -> PgRwError {
    let reason = err.as_db_error().map_or_else(|| "database unavailable".to_string(), |db| format!("database error {}", db.code().code()));
    PgRwError::Unavailable(redact_pg_error_text(&format!("{context}: {reason}"), ""))
}
fn col<T: for<'a> FromSql<'a>>(row: &Row, idx: usize, ctx: &str) -> Result<T, PgRwError> {
    row.try_get(idx).map_err(|e| map_pg_unavailable(ctx, e))
}
fn require_conflict(code: &str, msg: &str) -> PgRwError {
    PgRwError::Conflict { code: Some(code.into()), message: msg.into(), details: None }
}
fn is_valid_uuid(raw: &str) -> bool {
    let b = raw.as_bytes();
    if b.len() != 36 { return false; }
    for (idx, &ch) in b.iter().enumerate() {
        match idx {
            8 | 13 | 18 | 23 if ch != b'-' => return false,
            8 | 13 | 18 | 23 => {}
            14 if !matches!(ch, b'1'..=b'8') => return false,
            19 if !matches!(ch, b'8' | b'9' | b'a' | b'b' | b'A' | b'B') => return false,
            _ if !ch.is_ascii_hexdigit() => return false,
            _ => {}
        }
    }
    true
}
fn is_valid_bucket(raw: &str) -> bool {
    let b = raw.as_bytes();
    let is_alnum_lower = |c: &u8| c.is_ascii_lowercase() || c.is_ascii_digit();
    (3..=63).contains(&b.len()) && b.first().is_some_and(is_alnum_lower) && b.last().is_some_and(is_alnum_lower)
        && b.iter().all(|c| is_alnum_lower(c) || matches!(c, b'.' | b'-'))
}
fn is_hex64_lower(raw: &str) -> bool { raw.len() == 64 && raw.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)) }
pub fn canonical_review_object_path(attachment_id: &str, digest: &str) -> String { format!("market-review-images/{attachment_id}/{digest}.png") }

pub fn validate_object_spec(spec: &ReviewAttachmentObjectSpec) -> Result<(), PgRwError> {
    let ok = is_valid_uuid(&spec.id) && spec.provider_id == ATTACHMENT_PROVIDER_R2 && is_valid_bucket(&spec.bucket)
        && is_hex64_lower(&spec.digest) && spec.object_path == canonical_review_object_path(&spec.id, &spec.digest)
        && spec.content_type == ATTACHMENT_CONTENT_TYPE_PNG && (1..=ATTACHMENT_MAX_OUTPUT_BYTES).contains(&spec.byte_length)
        && (1..=ATTACHMENT_MAX_OUTPUT_DIMENSION).contains(&spec.width) && (1..=ATTACHMENT_MAX_OUTPUT_DIMENSION).contains(&spec.height);
    if ok { Ok(()) } else { Err(PgRwError::BadRequest("review_attachment_invalid_object".into())) }
}

pub fn public_attachment_json(id: &str, resource_id: &str, content_type: &str, width: i32, height: i32, byte_length: i32) -> Value {
    json!({
        "id": id, "contentUrl": format!("/api/creator/marketplace/resources/{resource_id}/review-attachments/{id}/content"),
        "contentType": content_type, "width": width, "height": height, "byteLength": byte_length,
    })
}

fn cursor_scope(title_id: &str) -> String { sha256_hex(title_id.as_bytes())[..16].to_string() }
pub fn encode_photo_cursor(title_id: &str, anchor: &str, created_at: &str, priority: Option<i32>) -> String {
    let scope = cursor_scope(title_id);
    let val = match priority {
        Some(p) => json!({ "v": 2, "scope": scope, "anchor": anchor, "createdAt": created_at, "priority": p }),
        None => json!({ "v": 1, "scope": scope, "anchor": anchor, "createdAt": created_at }),
    };
    base64url_encode(val.to_string().as_bytes())
}

pub fn parse_photo_cursor(raw: Option<&str>, title_id: &str, curated: bool) -> Result<Option<PhotoCursor>, PgRwError> {
    let Some(token) = raw.map(str::trim).filter(|s| !s.is_empty()) else { return Ok(None); };
    let invalid = || PgRwError::BadRequest("review_photo_cursor_invalid".into());
    if token.len() > MAX_CURSOR_CHARS || !token.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-')) { return Err(invalid()); }
    let bytes = base64url_decode(token).ok_or_else(invalid)?;
    let Value::Object(obj) = serde_json::from_slice(&bytes).map_err(|_| invalid())? else { return Err(invalid()); };
    let (expected_v, expected_len) = if curated { (2_u64, 5_usize) } else { (1_u64, 4_usize) };
    if obj.len() != expected_len || obj.get("v").and_then(Value::as_u64) != Some(expected_v)
        || obj.get("scope").and_then(Value::as_str) != Some(cursor_scope(title_id).as_str()) { return Err(invalid()); }
    let anchor = obj.get("anchor").and_then(Value::as_str).filter(|s| is_valid_uuid(s)).ok_or_else(invalid)?.to_string();
    let created_at = obj.get("createdAt").and_then(Value::as_str).ok_or_else(invalid)?.to_string();
    let ms = parse_iso8601_ms(&created_at).and_then(|v| u64::try_from(v).ok()).ok_or_else(invalid)?;
    if format_iso8601_utc(ms) != created_at { return Err(invalid()); }
    let priority = if curated {
        Some(obj.get("priority").and_then(Value::as_i64).filter(|&v| (0..=2).contains(&v)).ok_or_else(invalid)? as i32)
    } else { None };
    Ok(Some(PhotoCursor { anchor, created_at, priority }))
}

/// 1) `POST /resources/:id/review-attachments/intents`
pub fn reserve_attachment_intent(pool: &PgRwPool, scope: &ReviewAttachmentScope, user_id: &str, operation_id: &str) -> Result<Value, PgRwError> {
    if !is_valid_uuid(operation_id) || !is_valid_uuid(&scope.resource_id) || scope.title_id.is_empty() || scope.title_id.chars().count() > 400 {
        return Err(PgRwError::BadRequest("review_attachment_invalid_input".into()));
    }
    let (uid, op_id, sc, new_id) = (user_id.trim().to_string(), operation_id.to_ascii_lowercase(), scope.clone(), random_uuid_v4());
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        if client.query_opt(LOCK_ACTIVE_USER_SQL, &[&uid]).await.map_err(|e| map_pg_unavailable("att.reserve.user", e))?.is_none() {
            return Err(PgRwError::Forbidden("review_attachment_account_unavailable".into()));
        }
        if let Some(ex) = client.query_opt(SELECT_EXISTING_INTENT_SQL, &[&uid, &op_id]).await.map_err(|e| map_pg_unavailable("att.reserve.existing", e))? {
            if col::<String>(&ex, 2, "att.ex.title")? != sc.title_id { return Err(PgRwError::NotFound("review_attachment_not_found".into())); }
            let state: String = col(&ex, 3, "att.ex.state")?;
            if col::<bool>(&ex, 4, "att.ex.expired")? || matches!(state.as_str(), "deleting" | "deleted") {
                return Err(require_conflict("review_attachment_intent_expired", "만료되었거나 취소된 사진 예약이에요."));
            }
            return Ok(json!({ "attachmentId": col::<String>(&ex, 0, "att.ex.id")?, "expiresAt": col::<String>(&ex, 5, "att.ex.exp")? }));
        }
        let (daily, pending) = match client.query_opt(COUNT_ATTACHMENT_QUOTA_SQL, &[&uid]).await.map_err(|e| map_pg_unavailable("att.reserve.quota", e))? {
            Some(r) => (col::<i64>(&r, 0, "att.q.d")?, col::<i64>(&r, 1, "att.q.p")?),
            None => (0, 0),
        };
        if daily >= ATTACHMENT_DAILY_LIMIT || pending >= ATTACHMENT_PENDING_LIMIT {
            return Err(PgRwError::RateLimited("review_attachment_quota_exceeded".into()));
        }
        let row = client.query_opt(INSERT_ATTACHMENT_INTENT_SQL, &[&new_id, &uid, &op_id, &sc.title_id, &sc.resource_id]).await
            .map_err(|e| map_pg_unavailable("att.reserve.ins", e))?.ok_or_else(|| require_conflict("review_attachment_intent_failed", "사진 예약을 만들지 못했어요."))?;
        Ok(json!({ "attachmentId": col::<String>(&row, 0, "att.ins.id")?, "expiresAt": col::<String>(&row, 1, "att.ins.exp")? }))
    }))
}

/// 2a) 업로드 사전 권한 확인(RO, 무잠금).
pub fn authorize_attachment_upload(pool: &PgRwPool, scope: &ReviewAttachmentScope, user_id: &str, attachment_id: &str) -> Result<(), PgRwError> {
    if !is_valid_uuid(attachment_id) { return Err(PgRwError::NotFound("review_attachment_not_found".into())); }
    let (sc, uid, id) = (scope.clone(), user_id.trim().to_string(), attachment_id.to_ascii_lowercase());
    pool.with_query_client(move |client| Box::pin(async move {
        let row = client.query_opt(SELECT_OWNED_ATTACHMENT_RO_SQL, &[&id]).await.map_err(|e| map_pg_unavailable("att.auth", e))?
            .ok_or_else(|| PgRwError::NotFound("review_attachment_not_found".into()))?;
        if col::<Option<String>>(&row, 1, "a.owner")?.as_deref() != Some(uid.as_str()) || col::<String>(&row, 2, "a.title")? != sc.title_id {
            return Err(PgRwError::NotFound("review_attachment_not_found".into()));
        }
        if col::<Option<String>>(&row, 3, "a.rev")?.is_some() { return Err(require_conflict("attachment_already_attached", "이미 후기에 첨부된 사진은 변경할 수 없어요.")); }
        let state: String = col(&row, 4, "a.state")?;
        if col::<bool>(&row, 5, "a.exp")? || !matches!(state.as_str(), "reserved" | "ready") {
            return Err(require_conflict("review_attachment_not_uploadable", "업로드할 수 없는 상태예요."));
        }
        Ok(())
    }))
}

/// 2b) 업로드 리스 획득(RW tx). 외부 R2 PUT은 이 트랜잭션 밖에서 실행한다.
pub fn claim_attachment_upload(pool: &PgRwPool, scope: &ReviewAttachmentScope, user_id: &str, attachment_id: &str) -> Result<ClaimedAttachmentUpload, PgRwError> {
    if !is_valid_uuid(attachment_id) { return Err(PgRwError::NotFound("review_attachment_not_found".into())); }
    let (sc, uid, id, lease_token) = (scope.clone(), user_id.trim().to_string(), attachment_id.to_ascii_lowercase(), random_uuid_v4());
    pool.with_rw_tx(move |tx| Box::pin(async move {
        super::require_active_actor_tx(tx, &uid).await?;
        let client = PgRwClient::Tx(tx);
        let row = client.query_opt(LOCK_ATTACHMENT_FOR_UPLOAD_SQL, &[&id]).await.map_err(|e| map_pg_unavailable("att.claim.lock", e))?
            .ok_or_else(|| PgRwError::NotFound("review_attachment_not_found".into()))?;
        if col::<Option<String>>(&row, 1, "c.owner")?.as_deref() != Some(uid.as_str()) || col::<String>(&row, 2, "c.title")? != sc.title_id {
            return Err(PgRwError::NotFound("review_attachment_not_found".into()));
        }
        if col::<Option<String>>(&row, 3, "c.rev")?.is_some() { return Err(require_conflict("attachment_already_attached", "이미 후기에 첨부된 사진은 변경할 수 없어요.")); }
        if col::<bool>(&row, 5, "c.exp")? { return Err(require_conflict("review_attachment_intent_expired", "만료된 사진 예약이에요.")); }
        let state: String = col(&row, 4, "c.state")?;
        if state == "ready" {
            return Ok(ClaimedAttachmentUpload {
                id, state, lease_token: None, lease_expires_at: None, digest: col(&row, 10, "c.dig")?,
                byte_length: col(&row, 9, "c.len")?, content_type: col(&row, 6, "c.ct")?, width: col(&row, 7, "c.w")?, height: col(&row, 8, "c.h")?,
            });
        }
        if state != "reserved" { return Err(require_conflict("review_attachment_upload_in_progress", "사진 업로드가 진행 중이에요.")); }
        let claimed = client.query_opt(CLAIM_ATTACHMENT_UPLOAD_SQL, &[&id, &lease_token]).await.map_err(|e| map_pg_unavailable("att.claim.upd", e))?
            .ok_or_else(|| require_conflict("review_attachment_upload_in_progress", "사진 업로드가 진행 중이에요."))?;
        Ok(ClaimedAttachmentUpload {
            id, state: "uploading".into(), lease_token: Some(col(&claimed, 0, "c.tok")?), lease_expires_at: Some(col(&claimed, 1, "c.lexp")?),
            digest: None, byte_length: None, content_type: None, width: None, height: None,
        })
    }))
}

pub fn prepare_attachment_upload(pool: &PgRwPool, lease_token: &str, spec: &ReviewAttachmentObjectSpec) -> Result<(), PgRwError> {
    validate_object_spec(spec)?;
    let (tok, obj) = (lease_token.trim().to_string(), spec.clone());
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let n = tx.execute(PREPARE_ATTACHMENT_UPLOAD_SQL, &[&obj.id, &tok, &obj.provider_id, &obj.bucket, &obj.object_path, &obj.digest, &obj.byte_length, &obj.content_type, &obj.width, &obj.height]).await
            .map_err(|e| map_pg_unavailable("att.prepare", e))?;
        if n == 0 { return Err(require_conflict("review_attachment_upload_expired", "업로드 세션이 만료되었어요.")); }
        Ok(())
    }))
}

pub fn finish_attachment_upload(pool: &PgRwPool, resource_id: &str, attachment_id: &str, lease_token: &str) -> Result<Value, PgRwError> {
    let (rid, id, tok) = (resource_id.to_string(), attachment_id.to_ascii_lowercase(), lease_token.trim().to_string());
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let row = tx.query_opt(FINISH_ATTACHMENT_UPLOAD_SQL, &[&id, &tok]).await.map_err(|e| map_pg_unavailable("att.finish", e))?
            .ok_or_else(|| require_conflict("review_attachment_upload_expired", "업로드 세션이 만료되었어요."))?;
        Ok(public_attachment_json(&col::<String>(&row, 0, "f.id")?, &rid, &col::<String>(&row, 1, "f.ct")?, col(&row, 2, "f.w")?, col(&row, 3, "f.h")?, col(&row, 4, "f.len")?))
    }))
}

pub fn fail_attachment_upload(pool: &PgRwPool, attachment_id: &str, lease_token: &str) -> Result<(), PgRwError> {
    let (id, tok) = (attachment_id.to_ascii_lowercase(), lease_token.trim().to_string());
    pool.with_rw_tx(move |tx| Box::pin(async move {
        tx.execute(FAIL_ATTACHMENT_UPLOAD_SQL, &[&id, &tok]).await.map_err(|e| map_pg_unavailable("att.fail", e))?;
        Ok(())
    }))
}

pub fn observe_retired_upload(pool: &PgRwPool, spec: &ReviewAttachmentObjectSpec) -> Result<(), PgRwError> {
    validate_object_spec(spec)?;
    let obj = spec.clone();
    pool.with_rw_tx(move |tx| Box::pin(async move {
        tx.execute(OBSERVE_RETIRED_UPLOAD_SQL, &[&obj.id, &obj.digest, &obj.bucket, &obj.provider_id, &obj.object_path]).await.map_err(|e| map_pg_unavailable("att.retired", e))?;
        Ok(())
    }))
}

/// 3) `DELETE /resources/:id/review-attachments/:attachmentId`
pub fn cancel_attachment(pool: &PgRwPool, scope: &ReviewAttachmentScope, user_id: &str, attachment_id: &str) -> Result<Value, PgRwError> {
    if !is_valid_uuid(attachment_id) { return Err(PgRwError::NotFound("review_attachment_not_found".into())); }
    let (sc, uid, id) = (scope.clone(), user_id.trim().to_string(), attachment_id.to_ascii_lowercase());
    pool.with_rw_tx(move |tx| Box::pin(async move {
        super::require_active_actor_tx(tx, &uid).await?;
        let client = PgRwClient::Tx(tx);
        let row = client.query_opt(LOCK_ATTACHMENT_FOR_UPLOAD_SQL, &[&id]).await.map_err(|e| map_pg_unavailable("att.cancel.lock", e))?
            .ok_or_else(|| PgRwError::NotFound("review_attachment_not_found".into()))?;
        if col::<Option<String>>(&row, 1, "x.owner")?.as_deref() != Some(uid.as_str()) || col::<String>(&row, 2, "x.title")? != sc.title_id {
            return Err(PgRwError::NotFound("review_attachment_not_found".into()));
        }
        if col::<Option<String>>(&row, 3, "x.rev")?.is_some() { return Err(require_conflict("attachment_already_attached", "이미 후기에 첨부된 사진은 삭제할 수 없어요.")); }
        if !matches!(col::<String>(&row, 4, "x.state")?.as_str(), "deleting" | "deleted") {
            client.execute(CANCEL_ATTACHMENT_SQL, &[&id]).await.map_err(|e| map_pg_unavailable("att.cancel.upd", e))?;
        }
        Ok(crate::http_types::json_deleted(true))
    }))
}

/// 후기 upsert와 동일 트랜잭션에서 첨부 사진 결합을 직렬화한다(`[]`는 명시적 전체 해제).
pub async fn bind_attachments_in_client(client: &PgRwClient<'_>, scope: &ReviewAttachmentScope, user_id: &str, review_id: &str, attachment_ids: &[String]) -> Result<(), PgRwError> {
    if attachment_ids.len() > ATTACHMENT_MAX_COUNT { return Err(PgRwError::BadRequest("사진은 최대 5장까지 첨부할 수 있어요.".into())); }
    let (mut seen, mut ids) = (HashSet::new(), Vec::with_capacity(attachment_ids.len()));
    for raw in attachment_ids {
        if !is_valid_uuid(raw) { return Err(PgRwError::BadRequest("첨부 식별자는 UUID여야 해요.".into())); }
        let norm = raw.to_ascii_lowercase();
        if !seen.insert(norm.clone()) { return Err(PgRwError::BadRequest("같은 사진은 한 번만 첨부할 수 있어요.".into())); }
        ids.push(norm);
    }
    if client.query_opt(LOCK_REVIEW_FOR_BIND_SQL, &[&review_id, &user_id, &scope.title_id]).await.map_err(|e| map_pg_unavailable("att.bind.rev", e))?.is_none() {
        return Err(PgRwError::NotFound("review_attachment_review_not_found".into()));
    }
    let mut lock_set: HashSet<String> = ids.iter().cloned().collect();
    for r in client.query(SELECT_BOUND_ATTACHMENT_IDS_SQL, &[&review_id]).await.map_err(|e| map_pg_unavailable("att.bind.cur", e))? {
        lock_set.insert(col::<String>(&r, 0, "b.cur")?);
    }
    let mut all_ids: Vec<String> = lock_set.into_iter().collect();
    all_ids.sort();
    let locked = if all_ids.is_empty() { Vec::new() } else { client.query(LOCK_ATTACHMENTS_FOR_BIND_SQL, &[&all_ids]).await.map_err(|e| map_pg_unavailable("att.bind.lock", e))? };
    let mut by_id = HashMap::with_capacity(locked.len());
    for r in &locked { by_id.insert(col::<String>(r, 0, "b.id")?, r); }
    for id in &ids {
        let Some(r) = by_id.get(id) else { return Err(PgRwError::NotFound("review_attachment_not_found".into())); };
        if col::<Option<String>>(r, 1, "b.own")?.as_deref() != Some(user_id) || col::<String>(r, 2, "b.title")? != scope.title_id {
            return Err(PgRwError::NotFound("review_attachment_not_found".into()));
        }
        let (rev_id, rev_key, state, expired) = (col::<Option<String>>(r, 3, "b.rid")?, col::<Option<String>>(r, 4, "b.rk")?, col::<String>(r, 5, "b.st")?, col::<bool>(r, 6, "b.exp")?);
        if state != "ready" || rev_id.as_deref().is_some_and(|v| v != review_id) || rev_key.as_deref().is_some_and(|v| v != review_id) || (rev_id.is_none() && expired) {
            return Err(require_conflict("review_attachment_not_attachable", "첨부할 수 없는 상태의 사진이에요."));
        }
        let (Some(provider_id), Some(bucket), Some(object_path), Some(digest), Some(content_type), Some(byte_length), Some(width), Some(height)) = (
            col::<Option<String>>(r, 7, "b.prov")?, col::<Option<String>>(r, 8, "b.bkt")?, col::<Option<String>>(r, 9, "b.pth")?, col::<Option<String>>(r, 10, "b.dig")?,
            col::<Option<String>>(r, 11, "b.ct")?, col::<Option<i32>>(r, 12, "b.len")?, col::<Option<i32>>(r, 13, "b.w")?, col::<Option<i32>>(r, 14, "b.h")?,
        ) else { return Err(require_conflict("review_attachment_not_ready", "사진 저장 정보가 불완전해요.")); };
        validate_object_spec(&ReviewAttachmentObjectSpec { id: id.clone(), provider_id, bucket, object_path, digest, byte_length, content_type, width, height })?;
    }
    for r in &locked {
        let row_id: String = col(r, 0, "b.did")?;
        if col::<Option<String>>(r, 3, "b.drid")?.as_deref() == Some(review_id) && !seen.contains(&row_id) {
            client.execute(DETACH_ATTACHMENT_SQL, &[&row_id]).await.map_err(|e| map_pg_unavailable("att.bind.detach", e))?;
        }
    }
    for (pos, id) in ids.iter().enumerate() {
        let pos_i32 = pos as i32;
        client.execute(BIND_ATTACHMENT_SQL, &[id, &review_id, &pos_i32]).await.map_err(|e| map_pg_unavailable("att.bind.set", e))?;
    }
    Ok(())
}

/// 4) `GET /resources/:id/review-attachments/:attachmentId/content` (RO, 서버 내부 스트리밍 전용).
pub fn resolve_readable_attachment(pool: &PgRwPool, scope: &ReviewAttachmentScope, attachment_id: &str, viewer_id: Option<&str>) -> Result<ReviewAttachmentObjectSpec, PgRwError> {
    if !is_valid_uuid(attachment_id) { return Err(PgRwError::NotFound("review_attachment_not_found".into())); }
    let (id, title, viewer) = (attachment_id.to_ascii_lowercase(), scope.title_id.clone(), viewer_id.map(str::to_string));
    pool.with_query_client(move |client| Box::pin(async move {
        let row = client.query_opt(SELECT_READABLE_ATTACHMENT_OBJECT_SQL, &[&id, &title, &viewer]).await.map_err(|e| map_pg_unavailable("att.read", e))?
            .ok_or_else(|| PgRwError::NotFound("review_attachment_not_found".into()))?;
        let spec = ReviewAttachmentObjectSpec {
            id: col(&row, 0, "rd.id")?, provider_id: col(&row, 1, "rd.prov")?, bucket: col(&row, 2, "rd.bkt")?,
            object_path: col(&row, 3, "rd.pth")?, digest: col(&row, 4, "rd.dig")?, byte_length: col(&row, 5, "rd.len")?,
            content_type: col(&row, 6, "rd.ct")?, width: col(&row, 7, "rd.w")?, height: col(&row, 8, "rd.h")?,
        };
        validate_object_spec(&spec)?;
        Ok(spec)
    }))
}

/// 5) `GET /resources/:id/photo-reviews` (RO, 무잠금, 내부 저장소 경로 완전 제외).
pub fn list_photo_reviews(pool: &PgRwPool, scope: &ReviewAttachmentScope, query: &PhotoReviewQuery) -> Result<Value, PgRwError> {
    let limit = query.limit.clamp(1, PHOTO_REVIEW_MAX_LIMIT);
    let cursor = parse_photo_cursor(query.cursor.as_deref(), &scope.title_id, query.curated)?;
    let (sc, curated) = (scope.clone(), query.curated);
    pool.with_query_client(move |client| Box::pin(async move {
        let (cursor_ts, anchor_rev, cursor_prio) = match cursor {
            Some(ref c) => {
                let arow = client.query_opt(SELECT_PHOTO_CURSOR_ANCHOR_SQL, &[&c.anchor, &sc.title_id]).await.map_err(|e| map_pg_unavailable("pr.anchor", e))?
                    .ok_or_else(|| PgRwError::BadRequest("review_photo_cursor_invalid".into()))?;
                let rk = col::<Option<String>>(&arow, 0, "pr.anchor_key")?.ok_or_else(|| PgRwError::BadRequest("review_photo_cursor_invalid".into()))?;
                (Some(c.created_at.clone()), Some(rk), c.priority.unwrap_or(1))
            }
            None => (None, None, 1),
        };
        let sentinel = limit + 1;
        let rows = client.query(SELECT_PHOTO_REVIEWS_SQL, &[&sc.title_id, &curated, &cursor_ts, &anchor_rev, &cursor_prio, &sentinel]).await.map_err(|e| map_pg_unavailable("pr.list", e))?;
        let total_count = client.query_opt(COUNT_PHOTO_REVIEWS_SQL, &[&sc.title_id]).await.map_err(|e| map_pg_unavailable("pr.cnt", e))?
            .map(|r| col::<i64>(&r, 0, "pr.total")).transpose()?.unwrap_or(0);
        let has_more = rows.len() as i64 > limit;
        let mut parsed = Vec::with_capacity(rows.len());
        let mut review_ids = Vec::with_capacity(rows.len());
        for row in rows.iter().take(limit as usize) {
            let rid: String = col(row, 0, "pr.id")?;
            review_ids.push(rid.clone());
            parsed.push(PhotoReviewRow {
                id: rid, rating_x10: col(row, 1, "pr.rate")?, text: col(row, 2, "pr.txt")?, tags: col(row, 3, "pr.tags")?,
                user_id: col(row, 4, "pr.uid")?, author_name: col(row, 5, "pr.name")?, avatar_image: col(row, 6, "pr.img")?,
                avatar_color: col(row, 7, "pr.av")?, priority: col(row, 8, "pr.prio")?, created_at: col(row, 9, "pr.ts")?, anchor_id: col(row, 10, "pr.anc")?,
            });
        }
        let mut att_map: HashMap<String, Vec<Value>> = HashMap::new();
        if !review_ids.is_empty() {
            for ar in client.query(SELECT_PUBLIC_ATTACHMENTS_SQL, &[&review_ids, &sc.title_id]).await.map_err(|e| map_pg_unavailable("pr.atts", e))? {
                att_map.entry(col(&ar, 0, "pa.rid")?).or_default().push(public_attachment_json(
                    &col::<String>(&ar, 1, "pa.id")?, &sc.resource_id, &col::<String>(&ar, 2, "pa.ct")?, col(&ar, 3, "pa.w")?, col(&ar, 4, "pa.h")?, col(&ar, 5, "pa.len")?,
                ));
            }
        }
        let next_cursor = if has_more { parsed.last().map(|last| encode_photo_cursor(&sc.title_id, &last.anchor_id, &last.created_at, curated.then_some(last.priority))) } else { None };
        let items: Vec<Value> = parsed.into_iter().filter_map(|item| {
            let atts = att_map.remove(&item.id)?;
            (!atts.is_empty()).then(|| json!({
                "reviewId": item.id, "ratingX10": item.rating_x10, "text": item.text, "tags": item.tags,
                "userId": item.user_id, "authorName": item.author_name, "avatarImage": item.avatar_image,
                "avatarColor": item.avatar_color, "curationPriority": item.priority, "createdAt": item.created_at, "attachments": atts,
            }))
        }).collect();
        Ok(json!({ "resourceId": sc.resource_id, "items": items, "totalCount": total_count, "nextCursor": next_cursor, "generatedAt": format_iso8601_utc(unix_timestamp_ms()) }))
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
    fn attachments_sql_checks_timestamptz3_naive_review_ro_and_omits_internal_fields() {
        for (sql, count) in [
            (PROBE_ATTACHMENT_TABLE_SQL, 0), (LOCK_ACTIVE_USER_SQL, 1), (SELECT_EXISTING_INTENT_SQL, 2), (COUNT_ATTACHMENT_QUOTA_SQL, 1),
            (INSERT_ATTACHMENT_INTENT_SQL, 5), (SELECT_OWNED_ATTACHMENT_RO_SQL, 1), (LOCK_ATTACHMENT_FOR_UPLOAD_SQL, 1),
            (CLAIM_ATTACHMENT_UPLOAD_SQL, 2), (PREPARE_ATTACHMENT_UPLOAD_SQL, 10), (FINISH_ATTACHMENT_UPLOAD_SQL, 2),
            (FAIL_ATTACHMENT_UPLOAD_SQL, 2), (OBSERVE_RETIRED_UPLOAD_SQL, 5), (CANCEL_ATTACHMENT_SQL, 1),
            (LOCK_REVIEW_FOR_BIND_SQL, 3), (SELECT_BOUND_ATTACHMENT_IDS_SQL, 1), (LOCK_ATTACHMENTS_FOR_BIND_SQL, 1),
            (DETACH_ATTACHMENT_SQL, 1), (BIND_ATTACHMENT_SQL, 3), (SELECT_READABLE_ATTACHMENT_OBJECT_SQL, 3),
            (SELECT_PUBLIC_ATTACHMENTS_SQL, 2), (SELECT_PHOTO_CURSOR_ANCHOR_SQL, 2), (SELECT_PHOTO_REVIEWS_SQL, 6), (COUNT_PHOTO_REVIEWS_SQL, 1),
        ] { assert_no_ddl_and_sequential_params(sql, count); }
        for ro in [PROBE_ATTACHMENT_TABLE_SQL, SELECT_OWNED_ATTACHMENT_RO_SQL, SELECT_READABLE_ATTACHMENT_OBJECT_SQL, SELECT_PUBLIC_ATTACHMENTS_SQL, SELECT_PHOTO_CURSOR_ANCHOR_SQL, SELECT_PHOTO_REVIEWS_SQL, COUNT_PHOTO_REVIEWS_SQL] {
            assert!(!ro.contains("FOR UPDATE") && !ro.contains("FOR SHARE"), "RO lock-free: {ro}");
        }
        assert!(LOCK_ACTIVE_USER_SQL.contains(r#""deletedAt" IS NULL"#) && LOCK_ACTIVE_USER_SQL.contains(r#""mergedIntoUserId" IS NULL"#));
        assert!(SELECT_READABLE_ATTACHMENT_OBJECT_SQL.contains(r#"LEFT JOIN public."user" AS u"#) && SELECT_READABLE_ATTACHMENT_OBJECT_SQL.contains(r#"u."mergedIntoUserId" IS NULL"#));
        assert!(SELECT_EXISTING_INTENT_SQL.contains(r#"("expiresAt" AT TIME ZONE 'UTC')"#) && INSERT_ATTACHMENT_INTENT_SQL.contains("now() + interval '24 hours'"));
        assert!(!SELECT_PHOTO_REVIEWS_SQL.contains("AT TIME ZONE") && SELECT_PHOTO_REVIEWS_SQL.contains("timestamp without time zone"));
        for (idx, secret) in ["objectPath", "bucket", "providerId", "digest", "leaseToken", "reviewKey", "operationId", "cleanupAt"].iter().enumerate() {
            assert!(!SELECT_PUBLIC_ATTACHMENTS_SQL.contains(secret) && !SELECT_PHOTO_REVIEWS_SQL.contains(secret), "public SQL leaked forbidden field #{idx}");
        }
        let (att_id, res_id) = ("11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222");
        let dto = public_attachment_json(att_id, res_id, "image/png", 800, 600, 12345);
        assert_eq!(dto.as_object().unwrap().len(), 6);
        assert!(dto.get("objectPath").is_none() && dto.get("bucket").is_none() && dto.get("digest").is_none());
        let spec = ReviewAttachmentObjectSpec {
            id: att_id.into(), provider_id: ATTACHMENT_PROVIDER_R2.into(), bucket: "private-bucket".into(),
            object_path: canonical_review_object_path(att_id, &"a".repeat(64)), digest: "a".repeat(64),
            byte_length: 1024, content_type: "image/png".into(), width: 100, height: 100,
        };
        assert!(validate_object_spec(&spec).is_ok());
        let dbg = format!("{spec:?}");
        assert!(!dbg.contains("private-bucket") && !dbg.contains("market-review-images") && !dbg.contains(&"a".repeat(64)));
        let cur = encode_photo_cursor("toonspectrum:market-package:abc", att_id, "2026-12-27T01:02:03.456Z", Some(0));
        assert_eq!(parse_photo_cursor(Some(&cur), "toonspectrum:market-package:abc", true).unwrap().unwrap().priority, Some(0));
        assert!(parse_photo_cursor(Some(&cur), "toonspectrum:market-package:other", true).is_err());
        assert!(parse_photo_cursor(Some(&cur), "toonspectrum:market-package:abc", false).is_err());
    }
}
