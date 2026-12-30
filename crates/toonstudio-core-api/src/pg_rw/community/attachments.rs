#![forbid(unsafe_code)]
//! 그룹 보드 비공개 첨부파일(`0164_community_post_attachments.sql`) PG17 저장소(5개 라우트).
//!
//! - `public.community_post_attachment`: **RLS ON, 정책 0개, `PUBLIC`/`anon`/`authenticated` `REVOKE ALL`**.
//!   런타임 DDL 없이 서버 권한 DB 롤에서만 접근한다.
//! - 시각 컬럼(`leaseExpiresAt`, `expiresAt`, `cleanupAt`, `createdAt`, `updatedAt`, `deletedAt`)은
//!   **`timestamptz(3)`** (`now()` 쓰기, `AT TIME ZONE 'UTC'` 읽기). `community_cafe_ban."expiresAt"`은 naive UTC `timestamp`.
//! - 내부 `objectPath`, `bucket`, `providerId`, `digest`, `leaseToken`, 스토리지 자격증명은 공개 DTO·오류·로그에 노출 금지.

use std::fmt;

use serde_json::{json, Map, Value};
use tokio_postgres::types::FromSql;
use tokio_postgres::{Error as PgError, Row};

use crate::crypto::random_uuid_v4;
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;

pub const ATTACHMENT_DAILY_LIMIT: i64 = 20;
pub const ATTACHMENT_PENDING_LIMIT: i64 = 6;
pub const ATTACHMENT_PENDING_MAX_BYTES: i64 = 32 * 1024 * 1024;
pub const ATTACHMENT_VIDEO_MAX_BYTES: i32 = 16 * 1024 * 1024;
pub const ATTACHMENT_PDF_MAX_BYTES: i32 = 4 * 1024 * 1024;
pub const ATTACHMENT_TEXT_MAX_BYTES: i32 = 1024 * 1024;
pub const ATTACHMENT_PROVIDER_R2: &str = "cloudflare-r2";
pub const ATTACHMENT_CONTENT_TYPES: [&str; 5] =
    ["application/pdf", "text/plain", "text/markdown", "video/mp4", "video/webm"];

/// 트랜잭션 풀러의 RO 트랜잭션이 `42P01`/`42501`로 중단되지 않도록 카탈로그 함수로 존재·권한만 확인한다.
pub const PROBE_ATTACHMENT_TABLE_SQL: &str = r#"SELECT CASE
  WHEN to_regclass('public.community_post_attachment') IS NULL THEN false
  ELSE COALESCE(has_table_privilege(to_regclass('public.community_post_attachment'), 'SELECT'), false)
END"#;

pub const SELECT_CAFE_POSTING_SCOPE_SQL: &str = r#"SELECT
  c."id"::text, c."slug"::text, c."status"::text, c."visibility"::text, c."postingPolicy"::text, m."role"::text,
  EXISTS (SELECT 1 FROM public.community_cafe_ban AS b
    WHERE b."cafeId" = c."id" AND b."userId" = $2::text
      AND (b."expiresAt" IS NULL OR b."expiresAt" > (now() AT TIME ZONE 'UTC')))::bool AS "isBanned"
FROM public.community_cafe AS c
LEFT JOIN public.community_cafe_member AS m ON m."cafeId" = c."id" AND m."userId" = $2::text
WHERE c."slug" = $1::text AND c."hidden" = false
LIMIT 1"#;

pub const LOCK_ACTIVE_USER_SQL: &str = r#"SELECT "id"::text FROM public."user"
WHERE "id" = $1::text AND "status" = 'active' AND "deletedAt" IS NULL FOR UPDATE"#;

pub const SELECT_EXISTING_INTENT_SQL: &str = r#"SELECT
  "id"::text, "ownerId"::text, "cafeId"::text, "cafeKey"::text, "targetSlug"::text,
  "postId"::text, "postKey"::text, "fileName"::text, "contentType"::text, "byteLength"::int4,
  "state"::text, ("expiresAt" <= now())::bool,
  to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.community_post_attachment
WHERE "ownerId" = $1::text AND "operationId" = $2::text LIMIT 1"#;

/// 일일 20건(`createdAt >= now() - 24h`) 및 미결합 대기 6건·32MiB 쿼터 SQL (`timestamptz(3)`).
pub const COUNT_ATTACHMENT_QUOTA_SQL: &str = r#"SELECT
  count(*) FILTER (WHERE "createdAt" >= now() - interval '24 hours')::int8,
  count(*) FILTER (WHERE "postKey" IS NULL AND "state" IN ('reserved', 'uploading', 'ready') AND "expiresAt" > now())::int8,
  COALESCE(sum("byteLength") FILTER (WHERE "postKey" IS NULL AND "state" IN ('reserved', 'uploading', 'ready') AND "expiresAt" > now()), 0)::int8
FROM public.community_post_attachment
WHERE "ownerId" = $1::text"#;

pub const INSERT_ATTACHMENT_INTENT_SQL: &str = r#"INSERT INTO public.community_post_attachment (
  "id", "ownerId", "operationId", "cafeId", "cafeKey", "targetSlug", "position", "state",
  "fileName", "contentType", "byteLength", "expiresAt", "cleanupAt", "createdAt", "updatedAt"
) VALUES (
  $1::text, $2::text, $3::text, $4::text, $5::text, $6::text, 0, 'reserved',
  $7::text, $8::text, $9::int4, now() + interval '24 hours', now() + interval '24 hours', now(), now()
)
RETURNING "id"::text, to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

pub const SELECT_OWNED_ATTACHMENT_SQL: &str = r#"SELECT
  "id"::text, "ownerId"::text, "cafeId"::text, "cafeKey"::text, "targetSlug"::text,
  "postId"::text, "postKey"::text, "state"::text, "fileName"::text, "contentType"::text,
  "byteLength"::int4, ("expiresAt" <= now())::bool
FROM public.community_post_attachment WHERE "id" = $1::text LIMIT 1"#;

pub const LOCK_ATTACHMENT_FOR_UPLOAD_SQL: &str = r#"SELECT
  "id"::text, "ownerId"::text, "cafeId"::text, "cafeKey"::text, "targetSlug"::text,
  "postId"::text, "postKey"::text, "state"::text, "fileName"::text, "contentType"::text,
  "byteLength"::int4, ("expiresAt" <= now())::bool, "digest"::text,
  to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.community_post_attachment WHERE "id" = $1::text FOR UPDATE"#;

pub const CLAIM_ATTACHMENT_UPLOAD_SQL: &str = r#"UPDATE public.community_post_attachment
SET "state" = 'uploading', "leaseToken" = $2::text,
    "leaseExpiresAt" = now() + interval '2 minutes', "cleanupAt" = now() + interval '3 minutes', "updatedAt" = now()
WHERE "id" = $1::text AND "state" = 'reserved' AND "postKey" IS NULL AND "expiresAt" > now()
RETURNING
  to_char(("leaseExpiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

pub const RECORD_UPLOAD_OBJECT_SQL: &str = r#"UPDATE public.community_post_attachment
SET "providerId" = $3::text, "bucket" = $4::text, "objectPath" = $5::text, "digest" = $6::text, "updatedAt" = now()
WHERE "id" = $1::text AND "state" = 'uploading' AND "leaseToken" = $2::text AND "leaseExpiresAt" > now()
  AND "digest" IS NULL AND "postKey" IS NULL AND "byteLength" = $7::int4 AND "contentType" = $8::text
RETURNING "id"::text"#;

pub const FINISH_ATTACHMENT_UPLOAD_SQL: &str = r#"UPDATE public.community_post_attachment
SET "state" = 'ready', "leaseToken" = NULL, "leaseExpiresAt" = NULL, "cleanupAt" = "expiresAt", "updatedAt" = now()
WHERE "id" = $1::text AND "state" = 'uploading' AND "leaseToken" = $2::text AND "leaseExpiresAt" > now()
  AND "postKey" IS NULL AND num_nonnulls("providerId", "bucket", "objectPath", "digest") = 4
RETURNING "id"::text, "fileName"::text, "contentType"::text, "byteLength"::int4,
  to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

pub const FAIL_ATTACHMENT_UPLOAD_SQL: &str = r#"UPDATE public.community_post_attachment
SET "state" = 'deleting', "leaseToken" = NULL, "leaseExpiresAt" = NULL,
    "cleanupAt" = now() + interval '60 seconds', "updatedAt" = now()
WHERE "id" = $1::text AND "state" = 'uploading' AND "leaseToken" = $2::text AND "postKey" IS NULL"#;

pub const LOCK_ATTACHMENT_FOR_CANCEL_SQL: &str = r#"SELECT
  "ownerId"::text, "targetSlug"::text, "postId"::text, "postKey"::text, "state"::text
FROM public.community_post_attachment WHERE "id" = $1::text FOR UPDATE"#;

pub const CANCEL_ATTACHMENT_SQL: &str = r#"UPDATE public.community_post_attachment
SET "state" = 'deleting', "leaseToken" = NULL, "leaseExpiresAt" = NULL,
    "cleanupAt" = greatest(COALESCE("leaseExpiresAt", now()), now()) + interval '60 seconds', "updatedAt" = now()
WHERE "id" = $1::text AND "postKey" IS NULL"#;

pub const SELECT_BOUND_ATTACHMENT_SQL: &str = r#"SELECT
  a."id"::text, a."postId"::text, a."cafeId"::text, a."targetSlug"::text, a."fileName"::text,
  a."contentType"::text, a."byteLength"::int4, a."providerId"::text, a."bucket"::text,
  a."objectPath"::text, a."digest"::text
FROM public.community_post_attachment AS a
INNER JOIN public.fan_post AS p ON p."id" = a."postId"
WHERE a."id" = $1::text AND a."postId" = $2::text AND a."postKey" = $2::text
  AND a."state" = 'ready' AND a."cafeId" IS NOT NULL AND a."cafeId" = a."cafeKey"
  AND p."hidden" = false AND p."scope" = 'cafe' AND a."ownerId" = p."userId" AND a."targetSlug" = p."targetId"
  AND ($3::text IS NULL OR NOT EXISTS (
    SELECT 1 FROM public."member_message_block" AS b
    WHERE (b."blockerId" = $3::text AND b."blockedUserId" = p."userId")
       OR (b."blockerId" = p."userId" AND b."blockedUserId" = $3::text)))
LIMIT 1"#;

pub const SELECT_CAFE_READ_ACCESS_SQL: &str = r#"SELECT
  c."id"::text, c."visibility"::text,
  EXISTS (SELECT 1 FROM public.community_cafe_member AS m WHERE m."cafeId" = c."id" AND m."userId" = $2::text)::bool,
  EXISTS (SELECT 1 FROM public.community_cafe_ban AS b
    WHERE b."cafeId" = c."id" AND b."userId" = $2::text
      AND (b."expiresAt" IS NULL OR b."expiresAt" > (now() AT TIME ZONE 'UTC')))::bool
FROM public.community_cafe AS c WHERE c."slug" = $1::text AND c."hidden" = false LIMIT 1"#;

pub const SELECT_PUBLIC_ATTACHMENTS_FOR_POSTS_SQL: &str = r#"SELECT
  a."id"::text, a."postId"::text, a."fileName"::text, a."contentType"::text, a."byteLength"::int4
FROM public.community_post_attachment AS a
INNER JOIN public.fan_post AS p ON p."id" = a."postId"
WHERE a."postId" = ANY($1::text[]) AND a."state" = 'ready' AND p."hidden" = false
  AND p."scope" = 'cafe' AND a."targetSlug" = p."targetId" AND a."ownerId" = p."userId"
ORDER BY a."postId" ASC, a."position" ASC, a."id" ASC LIMIT 300"#;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AttachmentIntentInput {
    pub file_name: String, pub content_type: String, pub byte_length: i32, pub operation_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RecordUploadObjectInput {
    pub attachment_id: String, pub lease_token: String, pub provider_id: String,
    pub bucket: String, pub digest: String, pub byte_length: i32, pub content_type: String,
}

#[derive(Clone, PartialEq, Eq)]
pub struct ClaimedUploadLease {
    pub attachment_id: String, pub cafe_id: String, pub file_name: String,
    pub content_type: String, pub byte_length: i32, pub already_ready: bool,
    pub lease_token: Option<String>, pub lease_expires_at: Option<String>,
    pub expires_at: String, existing_digest: Option<String>,
}

impl fmt::Debug for ClaimedUploadLease {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("ClaimedUploadLease")
            .field("attachment_id", &self.attachment_id).field("cafe_id", &self.cafe_id)
            .field("content_type", &self.content_type).field("byte_length", &self.byte_length)
            .field("already_ready", &self.already_ready)
            .field("lease_token", &"[REDACTED]").field("existing_digest", &"[REDACTED]").finish()
    }
}

impl ClaimedUploadLease {
    pub fn matches_ready_digest(&self, candidate_hex: &str) -> bool {
        self.existing_digest.as_deref() == Some(candidate_hex)
    }
}

/// 서버 내부 R2 읽기 전용 핸들(`Serialize` 미구현 + `Debug` 마스킹).
#[derive(Clone, PartialEq, Eq)]
pub struct BoundAttachmentReadHandle {
    pub id: String, pub post_id: String, pub file_name: String,
    pub content_type: String, pub byte_length: i32,
    provider_id: String, bucket: String, object_path: String, digest: String,
}

impl fmt::Debug for BoundAttachmentReadHandle {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("BoundAttachmentReadHandle")
            .field("id", &self.id).field("post_id", &self.post_id)
            .field("content_type", &self.content_type).field("byte_length", &self.byte_length)
            .field("provider_id", &"[REDACTED]").field("bucket", &"[REDACTED]")
            .field("object_path", &"[REDACTED]").field("digest", &"[REDACTED]").finish()
    }
}

impl BoundAttachmentReadHandle {
    pub fn provider_id(&self) -> &str { &self.provider_id }
    pub fn bucket(&self) -> &str { &self.bucket }
    pub fn object_path(&self) -> &str { &self.object_path }
    pub fn digest(&self) -> &str { &self.digest }
    pub fn to_public_json(&self) -> Value {
        public_attachment_dto(&self.id, &self.post_id, &self.file_name, &self.content_type, self.byte_length)
    }
}

fn map_pg_unavailable(context: &str, err: PgError) -> PgRwError {
    if let Some(db_err) = err.as_db_error() {
        return match db_err.code().code() {
            "23505" => conflict_code("community_attachment_retry_mismatch"),
            "23514" | "23503" => PgRwError::BadRequest("community_attachment_params_invalid".into()),
            _ => PgRwError::Unavailable(redact_pg_error_text(&format!("{context}: database error"), "")),
        };
    }
    PgRwError::Unavailable(redact_pg_error_text(&format!("{context}: database unavailable"), ""))
}

fn col<T: for<'a> FromSql<'a>>(row: &Row, idx: usize, ctx: &str) -> Result<T, PgRwError> {
    row.try_get(idx).map_err(|e| map_pg_unavailable(ctx, e))
}

fn conflict_code(code: &str) -> PgRwError {
    PgRwError::Conflict { code: Some(code.to_string()), message: code.to_string(), details: None }
}

fn require_user_403(raw: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(PgRwError::Forbidden("로그인이 필요해요.".into()));
    }
    Ok(trimmed.to_string())
}

pub fn is_valid_uuid(raw: &str) -> bool {
    let b = raw.as_bytes();
    b.len() == 36
        && b.iter().enumerate().all(|(i, &ch)| {
            if matches!(i, 8 | 13 | 18 | 23) { ch == b'-' } else { ch.is_ascii_hexdigit() }
        })
}

pub fn is_valid_cafe_slug(slug: &str) -> bool {
    (1..=160).contains(&slug.chars().count()) && slug.chars().all(|ch| ch.is_alphanumeric() || ch == '-')
}

pub fn attachment_byte_limit(content_type: &str) -> Option<i32> {
    match content_type {
        "video/mp4" | "video/webm" => Some(ATTACHMENT_VIDEO_MAX_BYTES),
        "application/pdf" => Some(ATTACHMENT_PDF_MAX_BYTES),
        "text/plain" | "text/markdown" => Some(ATTACHMENT_TEXT_MAX_BYTES),
        _ => None,
    }
}

pub fn attachment_type_for_name(file_name: &str) -> Option<&'static str> {
    match file_name.rsplit_once('.')?.1.to_ascii_lowercase().as_str() {
        "pdf" => Some("application/pdf"),
        "txt" => Some("text/plain"),
        "md" | "markdown" => Some("text/markdown"),
        "mp4" => Some("video/mp4"),
        "webm" => Some("video/webm"),
        _ => None,
    }
}

fn looks_non_nfc(name: &str) -> bool {
    let mut prev = false;
    for ch in name.chars() {
        let cp = ch as u32;
        if (0x1100..=0x11ff).contains(&cp) || ((0x0300..=0x036f).contains(&cp) && prev) { return true; }
        prev = ch.is_alphabetic() && !(0x0300..=0x036f).contains(&cp);
    }
    false
}

pub fn is_valid_attachment_filename(name: &str) -> bool {
    let unsafe_char = name.chars().any(|ch| {
        let cp = ch as u32;
        cp < 32 || (127..=159).contains(&cp) || (0x200b..=0x200f).contains(&cp)
            || (0x202a..=0x202e).contains(&cp) || (0x2066..=0x2069).contains(&cp)
            || matches!(ch, '/' | '\\' | '<' | '>' | ':' | '"' | '|' | '?' | '*')
    });
    (1..=120).contains(&name.chars().count()) && name.len() <= 240
        && name == name.trim() && !name.starts_with('.') && !unsafe_char && !looks_non_nfc(name)
}

pub fn is_valid_r2_bucket(bucket: &str) -> bool {
    let b = bucket.as_bytes();
    let ok = |ch: u8| ch.is_ascii_lowercase() || ch.is_ascii_digit();
    (3..=63).contains(&b.len()) && ok(b[0]) && ok(b[b.len() - 1])
        && b.iter().all(|&ch| ok(ch) || ch == b'.' || ch == b'-')
}

pub fn is_valid_sha256_hex(digest: &str) -> bool {
    digest.len() == 64 && digest.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

fn build_object_path(attachment_id: &str, digest: &str) -> String { format!("community-attachments/{attachment_id}/{digest}") }

fn validate_intent_input(slug: &str, input: &AttachmentIntentInput) -> Result<(), PgRwError> {
    if !is_valid_cafe_slug(slug) || !is_valid_uuid(&input.operation_id) {
        return Err(PgRwError::BadRequest("community_attachment_params_invalid".into()));
    }
    if !is_valid_attachment_filename(&input.file_name) {
        return Err(PgRwError::BadRequest("경로나 제어 문자가 없는 파일 이름을 사용해 주세요.".into()));
    }
    let Some(max_bytes) = attachment_byte_limit(&input.content_type).filter(|_| ATTACHMENT_CONTENT_TYPES.contains(&input.content_type.as_str())) else {
        return Err(PgRwError::BadRequest("지원하지 않는 첨부 형식이에요.".into()));
    };
    if input.byte_length <= 0 || input.byte_length > max_bytes { return Err(PgRwError::BadRequest("첨부 가능한 파일 크기를 초과했어요.".into())); }
    if attachment_type_for_name(&input.file_name) != Some(input.content_type.as_str()) {
        return Err(PgRwError::BadRequest("파일 확장자와 형식을 확인해 주세요.".into()));
    }
    Ok(())
}

fn verify_row_owned_temporary(row: &Row, uid: &str, cafe_id: &str, slug: &str) -> Result<(), PgRwError> {
    let (owner_id, row_cafe_id, row_ckey, row_slug): (Option<String>, Option<String>, String, String) =
        (col(row, 1, "att.sc.o")?, col(row, 2, "att.sc.c")?, col(row, 3, "att.sc.ck")?, col(row, 4, "att.sc.sl")?);
    if owner_id.as_deref() != Some(uid) || row_cafe_id.as_deref() != Some(cafe_id) || row_ckey != cafe_id || row_slug != slug {
        return Err(PgRwError::NotFound("community_attachment_not_found".into()));
    }
    let (post_id, post_key): (Option<String>, Option<String>) = (col(row, 5, "att.sc.p")?, col(row, 6, "att.sc.pk")?);
    if post_id.is_some() || post_key.is_some() { return Err(conflict_code("community_attachment_already_attached")); }
    Ok(())
}

fn public_attachment_dto(id: &str, post_id: &str, file_name: &str, content_type: &str, byte_length: i32) -> Value {
    let mut obj = Map::new();
    obj.insert("id".into(), json!(id));
    obj.insert("fileName".into(), json!(file_name));
    obj.insert("contentType".into(), json!(content_type));
    obj.insert("byteLength".into(), json!(byte_length));
    obj.insert("contentUrl".into(), json!(format!("/api/community/posts/{post_id}/attachments/{id}/content")));
    Value::Object(obj)
}

fn role_can_post(role: Option<&str>, posting_policy: &str) -> bool {
    match role {
        None => false,
        Some("owner" | "admin" | "moderator") => true,
        Some(_) => posting_policy == "members",
    }
}

async fn resolve_posting_cafe_id(client: &PgRwClient<'_>, slug: &str, user_id: &str) -> Result<String, PgRwError> {
    let row = client
        .query_opt(SELECT_CAFE_POSTING_SCOPE_SQL, &[&slug, &user_id])
        .await
        .map_err(|e| map_pg_unavailable("community.attachments.scope", e))?
        .ok_or_else(|| PgRwError::NotFound("커뮤니티를 찾을 수 없어요.".into()))?;
    let cafe_id: String = col(&row, 0, "att.scope.id")?;
    let status: String = col(&row, 2, "att.scope.status")?;
    let visibility: String = col(&row, 3, "att.scope.vis")?;
    let posting_policy: String = col(&row, 4, "att.scope.policy")?;
    let role: Option<String> = col(&row, 5, "att.scope.role")?;
    let is_banned: bool = col(&row, 6, "att.scope.ban")?;
    let effective_role = if is_banned { None } else { role.as_deref() };
    if visibility != "public" && effective_role.is_none() {
        return Err(PgRwError::NotFound("커뮤니티를 찾을 수 없어요.".into()));
    }
    if status != "active" {
        return Err(PgRwError::Forbidden("보관된 커뮤니티에는 글이나 댓글을 작성할 수 없어요.".into()));
    }
    if !role_can_post(effective_role, &posting_policy) {
        return Err(PgRwError::Forbidden(if posting_policy == "staff" {
            "운영진만 글과 댓글을 작성할 수 있어요.".into()
        } else {
            "가입한 회원만 글과 댓글을 작성할 수 있어요.".into()
        }));
    }
    Ok(cafe_id)
}

/// Route 1: `GET /api/community/cafes/:slug/attachment-policy`
pub fn get_attachment_policy(pool: &PgRwPool, user_id: &str, slug: &str) -> Result<Value, PgRwError> {
    let uid = require_user_403(user_id)?;
    if !is_valid_cafe_slug(slug) {
        return Err(PgRwError::BadRequest("community_attachment_params_invalid".into()));
    }
    let slug_owned = slug.to_string();
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let _cafe_id = resolve_posting_cafe_id(&client, &slug_owned, &uid).await?;
            let available = client
                .query_opt(PROBE_ATTACHMENT_TABLE_SQL, &[])
                .await
                .map_err(|e| map_pg_unavailable("community.attachments.policy", e))?
                .and_then(|r| r.try_get::<_, bool>(0).ok())
                .unwrap_or(false);
            Ok(json!({ "available": available }))
        })
    })
}

/// Route 2: `POST /api/community/cafes/:slug/attachments/intents`
pub fn create_attachment_intent(
    pool: &PgRwPool,
    user_id: &str,
    slug: &str,
    input: &AttachmentIntentInput,
) -> Result<Value, PgRwError> {
    let uid = require_user_403(user_id)?;
    validate_intent_input(slug, input)?;
    let (slug_owned, op_id) = (slug.to_string(), input.operation_id.clone());
    let (file_name, content_type, byte_length) = (input.file_name.clone(), input.content_type.clone(), input.byte_length);
    let attachment_id = random_uuid_v4();

    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            if tx.query_opt(LOCK_ACTIVE_USER_SQL, &[&uid]).await
                .map_err(|e| map_pg_unavailable("community.attachments.user_lock", e))?.is_none()
            {
                return Err(PgRwError::Forbidden("community_attachment_account_unavailable".into()));
            }
            let cafe_id = resolve_posting_cafe_id(&PgRwClient::Tx(tx), &slug_owned, &uid).await?;
            if cafe_id.chars().count() != 36 {
                return Err(PgRwError::BadRequest("community_attachment_params_invalid".into()));
            }
            if let Some(ex) = tx.query_opt(SELECT_EXISTING_INTENT_SQL, &[&uid, &op_id]).await
                .map_err(|e| map_pg_unavailable("community.attachments.intent.existing", e))?
            {
                verify_row_owned_temporary(&ex, &uid, &cafe_id, &slug_owned)?;
                let (ex_id, ex_name, ex_ct): (String, String, String) =
                    (col(&ex, 0, "att.ex.id")?, col(&ex, 7, "att.ex.name")?, col(&ex, 8, "att.ex.ct")?);
                let (ex_bytes, ex_state, expired, expires_at): (i32, String, bool, String) =
                    (col(&ex, 9, "att.ex.len")?, col(&ex, 10, "att.ex.st")?, col(&ex, 11, "att.ex.exp")?, col(&ex, 12, "att.ex.ea")?);
                if ex_name != file_name || ex_ct != content_type || ex_bytes != byte_length {
                    return Err(conflict_code("community_attachment_retry_mismatch"));
                }
                if expired || matches!(ex_state.as_str(), "deleting" | "deleted") {
                    return Err(conflict_code("community_attachment_intent_expired"));
                }
                return Ok(json!({ "attachmentId": ex_id, "expiresAt": expires_at }));
            }
            if let Some(q) = tx.query_opt(COUNT_ATTACHMENT_QUOTA_SQL, &[&uid]).await
                .map_err(|e| map_pg_unavailable("community.attachments.quota", e))?
            {
                let daily: i64 = col(&q, 0, "att.q.daily")?;
                let pending: i64 = col(&q, 1, "att.q.pending")?;
                let pending_bytes: i64 = col(&q, 2, "att.q.bytes")?;
                if daily >= ATTACHMENT_DAILY_LIMIT
                    || pending >= ATTACHMENT_PENDING_LIMIT
                    || pending_bytes.saturating_add(i64::from(byte_length)) > ATTACHMENT_PENDING_MAX_BYTES
                {
                    return Err(PgRwError::RateLimited("community_attachment_quota_exceeded".into()));
                }
            }
            let ins = tx.query_opt(
                INSERT_ATTACHMENT_INTENT_SQL,
                &[&attachment_id, &uid, &op_id, &cafe_id, &cafe_id, &slug_owned, &file_name, &content_type, &byte_length],
            ).await.map_err(|e| map_pg_unavailable("community.attachments.intent.insert", e))?
                .ok_or_else(|| conflict_code("community_attachment_intent_failed"))?;
            Ok(json!({ "attachmentId": col::<String>(&ins, 0, "att.ins.id")?, "expiresAt": col::<String>(&ins, 1, "att.ins.ea")? }))
        })
    })
}

fn require_slug_and_uuid(slug: &str, id: &str) -> Result<(String, String), PgRwError> {
    if !is_valid_cafe_slug(slug) || !is_valid_uuid(id) {
        return Err(PgRwError::BadRequest("community_attachment_params_invalid".into()));
    }
    Ok((slug.to_string(), id.to_string()))
}

/// Route 3 (사전 인가): `PUT /api/community/cafes/:slug/attachments/:attachmentId/content`
pub fn authorize_attachment_upload(pool: &PgRwPool, user_id: &str, slug: &str, attachment_id: &str) -> Result<(), PgRwError> {
    let uid = require_user_403(user_id)?;
    let (slug_owned, att_id) = require_slug_and_uuid(slug, attachment_id)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let cafe_id = resolve_posting_cafe_id(&client, &slug_owned, &uid).await?;
            let row = client.query_opt(SELECT_OWNED_ATTACHMENT_SQL, &[&att_id]).await
                .map_err(|e| map_pg_unavailable("community.attachments.authz", e))?
                .ok_or_else(|| PgRwError::NotFound("community_attachment_not_found".into()))?;
            verify_row_owned_temporary(&row, &uid, &cafe_id, &slug_owned)?;
            let (state, expired): (String, bool) = (col(&row, 7, "att.au.st")?, col(&row, 11, "att.au.exp")?);
            if expired || !matches!(state.as_str(), "reserved" | "ready") {
                return Err(conflict_code("community_attachment_not_uploadable"));
            }
            Ok(())
        })
    })
}

/// Route 3 (리스 획득): `PUT .../content`
pub fn claim_attachment_upload(pool: &PgRwPool, user_id: &str, slug: &str, attachment_id: &str) -> Result<ClaimedUploadLease, PgRwError> {
    let uid = require_user_403(user_id)?;
    let (slug_owned, att_id) = require_slug_and_uuid(slug, attachment_id)?;
    let new_token = random_uuid_v4();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let cafe_id = resolve_posting_cafe_id(&PgRwClient::Tx(tx), &slug_owned, &uid).await?;
            let row = tx.query_opt(LOCK_ATTACHMENT_FOR_UPLOAD_SQL, &[&att_id]).await
                .map_err(|e| map_pg_unavailable("community.attachments.claim.lock", e))?
                .ok_or_else(|| PgRwError::NotFound("community_attachment_not_found".into()))?;
            verify_row_owned_temporary(&row, &uid, &cafe_id, &slug_owned)?;
            let (state, file_name, content_type): (String, String, String) =
                (col(&row, 7, "att.cl.st")?, col(&row, 8, "att.cl.fn")?, col(&row, 9, "att.cl.ct")?);
            let (byte_length, expired, existing_digest, expires_at): (i32, bool, Option<String>, String) =
                (col(&row, 10, "att.cl.bl")?, col(&row, 11, "att.cl.exp")?, col(&row, 12, "att.cl.dg")?, col(&row, 13, "att.cl.ea")?);
            if expired { return Err(conflict_code("community_attachment_intent_expired")); }
            if state == "ready" {
                return Ok(ClaimedUploadLease {
                    attachment_id: att_id, cafe_id, file_name, content_type, byte_length,
                    already_ready: true, lease_token: None, lease_expires_at: None, expires_at, existing_digest,
                });
            }
            if state != "reserved" { return Err(conflict_code("community_attachment_upload_in_progress")); }
            let updated = tx.query_opt(CLAIM_ATTACHMENT_UPLOAD_SQL, &[&att_id, &new_token]).await
                .map_err(|e| map_pg_unavailable("community.attachments.claim.upd", e))?
                .ok_or_else(|| conflict_code("community_attachment_upload_in_progress"))?;
            Ok(ClaimedUploadLease {
                attachment_id: att_id, cafe_id, file_name, content_type, byte_length,
                already_ready: false, lease_token: Some(new_token),
                lease_expires_at: Some(col(&updated, 0, "att.cl.le")?),
                expires_at: col(&updated, 1, "att.cl.ne")?, existing_digest: None,
            })
        })
    })
}

/// Route 3 (객체 주소 기록): `0164` CHECK 규약 검증 후 내부 R2 위치를 기록한다.
pub fn record_attachment_upload_object(pool: &PgRwPool, input: &RecordUploadObjectInput) -> Result<(), PgRwError> {
    if !is_valid_uuid(&input.attachment_id) || !is_valid_uuid(&input.lease_token)
        || input.provider_id != ATTACHMENT_PROVIDER_R2 || !is_valid_r2_bucket(&input.bucket) || !is_valid_sha256_hex(&input.digest)
    {
        return Err(PgRwError::BadRequest("community_attachment_params_invalid".into()));
    }
    let (att_id, lease_token, provider_id) = (input.attachment_id.clone(), input.lease_token.clone(), input.provider_id.clone());
    let (bucket, digest, content_type, byte_length) =
        (input.bucket.clone(), input.digest.clone(), input.content_type.clone(), input.byte_length);
    let object_path = build_object_path(&att_id, &digest);
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let row = tx.query_opt(
                RECORD_UPLOAD_OBJECT_SQL,
                &[&att_id, &lease_token, &provider_id, &bucket, &object_path, &digest, &byte_length, &content_type],
            ).await.map_err(|e| map_pg_unavailable("community.attachments.record_object", e))?;
            if row.is_none() { return Err(conflict_code("community_attachment_upload_expired")); }
            Ok(())
        })
    })
}

/// Route 3 (업로드 확정): 내부 객체 필드를 제외한 공개 DTO만 반환한다.
pub fn finish_attachment_upload(
    pool: &PgRwPool, user_id: &str, slug: &str, expected_cafe_id: &str, attachment_id: &str, lease_token: &str,
) -> Result<Value, PgRwError> {
    let uid = require_user_403(user_id)?;
    let (slug_owned, att_id) = require_slug_and_uuid(slug, attachment_id)?;
    if !is_valid_uuid(lease_token) { return Err(PgRwError::BadRequest("community_attachment_params_invalid".into())); }
    let (expected_cafe, token) = (expected_cafe_id.to_string(), lease_token.to_string());
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            if resolve_posting_cafe_id(&PgRwClient::Tx(tx), &slug_owned, &uid).await? != expected_cafe {
                return Err(conflict_code("community_attachment_scope_changed"));
            }
            let row = tx.query_opt(FINISH_ATTACHMENT_UPLOAD_SQL, &[&att_id, &token]).await
                .map_err(|e| map_pg_unavailable("community.attachments.finish", e))?
                .ok_or_else(|| conflict_code("community_attachment_upload_expired"))?;
            Ok(json!({
                "id": col::<String>(&row, 0, "att.fin.id")?, "fileName": col::<String>(&row, 1, "att.fin.fn")?,
                "contentType": col::<String>(&row, 2, "att.fin.ct")?, "byteLength": col::<i32>(&row, 3, "att.fin.bl")?,
                "expiresAt": col::<String>(&row, 4, "att.fin.ea")?,
            }))
        })
    })
}

pub fn fail_attachment_upload(pool: &PgRwPool, attachment_id: &str, lease_token: &str) -> Result<(), PgRwError> {
    if !is_valid_uuid(attachment_id) || !is_valid_uuid(lease_token) { return Ok(()); }
    let (att_id, token) = (attachment_id.to_string(), lease_token.to_string());
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let _ = tx.execute(FAIL_ATTACHMENT_UPLOAD_SQL, &[&att_id, &token]).await
                .map_err(|e| map_pg_unavailable("community.attachments.fail", e))?;
            Ok(())
        })
    })
}

/// Route 4: `DELETE /api/community/cafes/:slug/attachments/:attachmentId`
pub fn delete_attachment_intent(pool: &PgRwPool, user_id: &str, slug: &str, attachment_id: &str) -> Result<Value, PgRwError> {
    let uid = require_user_403(user_id)?;
    let (slug_owned, att_id) = require_slug_and_uuid(slug, attachment_id)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let row = tx.query_opt(LOCK_ATTACHMENT_FOR_CANCEL_SQL, &[&att_id]).await
                .map_err(|e| map_pg_unavailable("community.attachments.cancel.lock", e))?
                .ok_or_else(|| PgRwError::NotFound("community_attachment_not_found".into()))?;
            let (owner_id, row_slug, state): (Option<String>, String, String) =
                (col(&row, 0, "att.del.o")?, col(&row, 1, "att.del.sl")?, col(&row, 4, "att.del.st")?);
            let (post_id, post_key): (Option<String>, Option<String>) =
                (col(&row, 2, "att.del.p")?, col(&row, 3, "att.del.pk")?);
            if owner_id.as_deref() != Some(uid.as_str()) || row_slug != slug_owned {
                return Err(PgRwError::NotFound("community_attachment_not_found".into()));
            }
            if post_id.is_some() || post_key.is_some() { return Err(conflict_code("community_attachment_already_attached")); }
            if !matches!(state.as_str(), "deleting" | "deleted") {
                tx.execute(CANCEL_ATTACHMENT_SQL, &[&att_id]).await
                    .map_err(|e| map_pg_unavailable("community.attachments.cancel.upd", e))?;
            }
            Ok(crate::http_types::json_deleted(true))
        })
    })
}

/// Route 5: `GET /api/community/posts/:postId/attachments/:attachmentId/content`
pub fn get_bound_attachment(
    pool: &PgRwPool, post_id: &str, attachment_id: &str, viewer_id: Option<&str>,
) -> Result<BoundAttachmentReadHandle, PgRwError> {
    if !is_valid_uuid(post_id) || !is_valid_uuid(attachment_id) {
        return Err(PgRwError::BadRequest("community_attachment_params_invalid".into()));
    }
    let (pid, att_id) = (post_id.to_string(), attachment_id.to_string());
    let viewer = viewer_id.map(str::trim).filter(|s| !s.is_empty()).map(str::to_string);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let row = client.query_opt(SELECT_BOUND_ATTACHMENT_SQL, &[&att_id, &pid, &viewer]).await
                .map_err(|e| map_pg_unavailable("community.attachments.bound", e))?
                .ok_or_else(|| PgRwError::NotFound("community_attachment_not_found".into()))?;
            let (id, bound_post_id, cafe_id, target_slug): (String, String, String, String) =
                (col(&row, 0, "att.b.id")?, col(&row, 1, "att.b.pid")?, col(&row, 2, "att.b.cid")?, col(&row, 3, "att.b.sl")?);
            let cafe_row = client.query_opt(SELECT_CAFE_READ_ACCESS_SQL, &[&target_slug, &viewer]).await
                .map_err(|e| map_pg_unavailable("community.attachments.bound.cafe", e))?
                .ok_or_else(|| PgRwError::NotFound("community_attachment_not_found".into()))?;
            let (cur_cid, vis, is_member, is_banned): (String, String, bool, bool) = (
                col(&cafe_row, 0, "att.bc.id")?, col(&cafe_row, 1, "att.bc.vis")?,
                col(&cafe_row, 2, "att.bc.mem")?, col(&cafe_row, 3, "att.bc.ban")?,
            );
            if cur_cid != cafe_id || (vis != "public" && (!is_member || is_banned)) {
                return Err(PgRwError::NotFound("community_attachment_not_found".into()));
            }
            let (provider_id, bucket, object_path, digest): (Option<String>, Option<String>, Option<String>, Option<String>) =
                (col(&row, 7, "att.b.pr")?, col(&row, 8, "att.b.bk")?, col(&row, 9, "att.b.op")?, col(&row, 10, "att.b.dg")?);
            let (Some(pr), Some(bk), Some(op), Some(dg)) = (provider_id, bucket, object_path, digest) else {
                return Err(conflict_code("community_attachment_not_ready"));
            };
            if pr != ATTACHMENT_PROVIDER_R2 || !is_valid_r2_bucket(&bk) || !is_valid_sha256_hex(&dg) || op != build_object_path(&id, &dg) {
                return Err(conflict_code("community_attachment_not_ready"));
            }
            Ok(BoundAttachmentReadHandle {
                id, post_id: bound_post_id,
                file_name: col(&row, 4, "att.b.fn")?, content_type: col(&row, 5, "att.b.ct")?,
                byte_length: col(&row, 6, "att.b.bl")?, provider_id: pr, bucket: bk, object_path: op, digest: dg,
            })
        })
    })
}

/// 게시글 목록에 공개 첨부 DTO만 일괄 투영한다(내부 객체 주소·자격증명 미조회).
pub fn list_public_attachments_for_posts(pool: &PgRwPool, post_ids: &[String]) -> Result<Map<String, Value>, PgRwError> {
    if post_ids.is_empty() { return Ok(Map::new()); }
    let ids = post_ids.to_vec();
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client.query(SELECT_PUBLIC_ATTACHMENTS_FOR_POSTS_SQL, &[&ids]).await
                .map_err(|e| map_pg_unavailable("community.attachments.for_posts", e))?;
            let mut grouped = Map::new();
            for row in rows {
                let (id, post_id): (String, String) = (col(&row, 0, "att.fp.id")?, col(&row, 1, "att.fp.pid")?);
                let dto = public_attachment_dto(
                    &id, &post_id, &col::<String>(&row, 2, "att.fp.fn")?,
                    &col::<String>(&row, 3, "att.fp.ct")?, col(&row, 4, "att.fp.bl")?,
                );
                let entry = grouped.entry(post_id).or_insert_with(|| Value::Array(Vec::new()));
                if let Some(arr) = entry.as_array_mut() { arr.push(dto); }
            }
            Ok(grouped)
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    fn assert_no_ddl_and_sequential_params(sql: &str, expected: usize) {
        let upper = sql.to_ascii_uppercase();
        for kw in ["CREATE ", "ALTER ", "DROP ", "TRUNCATE ", "GRANT ", "REVOKE ", "POLICY "] {
            assert!(!upper.contains(kw), "runtime DDL/ACL forbidden ({kw}): {sql}");
        }
        let mut seen = HashSet::new();
        let bytes = sql.as_bytes();
        let mut i = 0_usize;
        while i < bytes.len() {
            if bytes[i] == b'$' {
                let mut end = i + 1;
                while end < bytes.len() && bytes[end].is_ascii_digit() {
                    end += 1;
                }
                if end > i + 1 {
                    seen.insert(sql[i + 1..end].parse::<usize>().expect("placeholder int"));
                    i = end;
                    continue;
                }
            }
            i += 1;
        }
        assert_eq!(seen.len(), expected, "placeholder mismatch: {sql}");
        for idx in 1..=expected {
            assert!(seen.contains(&idx), "missing ${idx}: {sql}");
        }
    }

    #[test]
    fn attachments_sql_respects_0164_timestamptz_quota_and_no_ddl() {
        for (sql, count) in [
            (PROBE_ATTACHMENT_TABLE_SQL, 0), (SELECT_CAFE_POSTING_SCOPE_SQL, 2),
            (LOCK_ACTIVE_USER_SQL, 1), (SELECT_EXISTING_INTENT_SQL, 2),
            (COUNT_ATTACHMENT_QUOTA_SQL, 1), (INSERT_ATTACHMENT_INTENT_SQL, 9),
            (SELECT_OWNED_ATTACHMENT_SQL, 1), (LOCK_ATTACHMENT_FOR_UPLOAD_SQL, 1),
            (CLAIM_ATTACHMENT_UPLOAD_SQL, 2), (RECORD_UPLOAD_OBJECT_SQL, 8),
            (FINISH_ATTACHMENT_UPLOAD_SQL, 2), (FAIL_ATTACHMENT_UPLOAD_SQL, 2),
            (LOCK_ATTACHMENT_FOR_CANCEL_SQL, 1), (CANCEL_ATTACHMENT_SQL, 1),
            (SELECT_BOUND_ATTACHMENT_SQL, 3), (SELECT_CAFE_READ_ACCESS_SQL, 2),
            (SELECT_PUBLIC_ATTACHMENTS_FOR_POSTS_SQL, 1),
        ] { assert_no_ddl_and_sequential_params(sql, count); }
        for ro in [
            PROBE_ATTACHMENT_TABLE_SQL, SELECT_CAFE_POSTING_SCOPE_SQL, SELECT_EXISTING_INTENT_SQL,
            COUNT_ATTACHMENT_QUOTA_SQL, SELECT_OWNED_ATTACHMENT_SQL, SELECT_BOUND_ATTACHMENT_SQL,
            SELECT_CAFE_READ_ACCESS_SQL, SELECT_PUBLIC_ATTACHMENTS_FOR_POSTS_SQL,
        ] { assert!(!ro.contains("FOR UPDATE") && !ro.contains("FOR SHARE"), "lock-free RO required: {ro}"); }
        assert!(PROBE_ATTACHMENT_TABLE_SQL.contains("to_regclass"));
        assert!(INSERT_ATTACHMENT_INTENT_SQL.contains("now() + interval '24 hours'"));
        assert!(INSERT_ATTACHMENT_INTENT_SQL.contains(r#"("expiresAt" AT TIME ZONE 'UTC')"#));
        assert!(!INSERT_ATTACHMENT_INTENT_SQL.contains("(now() AT TIME ZONE 'UTC')"));
        assert!(COUNT_ATTACHMENT_QUOTA_SQL.contains("interval '24 hours'"));
        assert!(COUNT_ATTACHMENT_QUOTA_SQL.contains(r#""postKey" IS NULL"#));
        assert!(COUNT_ATTACHMENT_QUOTA_SQL.contains(r#""expiresAt" > now()"#));
        assert!(SELECT_CAFE_POSTING_SCOPE_SQL.contains("(now() AT TIME ZONE 'UTC')"));
        assert!(SELECT_CAFE_READ_ACCESS_SQL.contains("(now() AT TIME ZONE 'UTC')"));
        assert_eq!((ATTACHMENT_DAILY_LIMIT, ATTACHMENT_PENDING_LIMIT), (20, 6));
    }

    #[test]
    fn attachments_never_expose_internal_object_fields_or_secrets() {
        let finish_ret = FINISH_ATTACHMENT_UPLOAD_SQL.split("RETURNING").nth(1).expect("finish RETURNING");
        for (idx, secret) in ["objectPath", "providerId", "bucket", "digest", "leaseToken", "secret", "accessKey"].iter().enumerate() {
            assert!(!finish_ret.contains(secret), "finish RETURNING leaked forbidden field #{idx}");
        }
        for (sql_idx, public_sql) in [SELECT_EXISTING_INTENT_SQL, SELECT_OWNED_ATTACHMENT_SQL, SELECT_PUBLIC_ATTACHMENTS_FOR_POSTS_SQL].iter().enumerate() {
            for (idx, secret) in ["objectPath", "providerId", "bucket", "digest", "leaseToken", "secret", "accessKey"].iter().enumerate() {
                assert!(!public_sql.contains(secret), "public SQL #{sql_idx} must omit forbidden field #{idx}");
            }
        }
        let digest = "a".repeat(64);
        let id = "11111111-1111-4111-8111-111111111111";
        let post_id = "22222222-2222-4222-8222-222222222222";
        let handle = BoundAttachmentReadHandle {
            id: id.into(), post_id: post_id.into(),
            file_name: "guide.pdf".into(), content_type: "application/pdf".into(), byte_length: 128,
            provider_id: ATTACHMENT_PROVIDER_R2.into(), bucket: "toonstudio-private".into(),
            object_path: build_object_path(id, &digest), digest: digest.clone(),
        };
        let dbg = format!("{handle:?}");
        assert!(!dbg.contains("community-attachments/") && !dbg.contains("toonstudio-private") && !dbg.contains(&digest));
        let dto = handle.to_public_json();
        let serialized = dto.to_string();
        for forbidden in ["objectPath", "providerId", "bucket", "digest", "leaseToken", "community-attachments/"] {
            assert!(!serialized.contains(forbidden), "DTO leaked {forbidden}");
        }
        assert_eq!(dto["contentUrl"], format!("/api/community/posts/{post_id}/attachments/{id}/content"));
        assert!(is_valid_r2_bucket("toonstudio-private-01") && !is_valid_r2_bucket("-bad"));
        assert!(is_valid_sha256_hex(&digest) && !is_valid_sha256_hex(&"A".repeat(64)));
        assert!(is_valid_attachment_filename("작화-가이드.pdf"));
        assert!(!is_valid_attachment_filename("../secret.pdf") && !is_valid_attachment_filename(".hidden.txt"));
    }
}
