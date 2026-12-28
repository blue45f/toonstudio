#![forbid(unsafe_code)]
//! `studio-chunked-upload` PostgreSQL 17 직접 읽기/쓰기 모듈 (`0139`/`0024`/`0048` 정본, 자동 DDL 금지).
//! - 읽기 경로(`with_query_client`)는 순수 `SELECT`만 실행한다(`FOR SHARE`/`FOR UPDATE` 금지).
//! - 만료된 `uploading` 세션은 조회 시 `"expired"`로 계산해 반환하며 읽기 트랜잭션에서 `UPDATE`하지 않는다.
//! - 객체 저장소 HTTP 호출은 DB 트랜잭션 바깥에서 수행하는 분할 단계(prepare -> I/O -> record/finalize)다.
//! - `creator_asset_storage_object` 쓰기는 제한된 7열 ACL과 `v2` 계약만 허용한다.

use std::collections::{BTreeMap, BTreeSet};
use deadpool_postgres::Transaction;
use serde::{Deserialize, Serialize};
use serde_json::json;
use tokio_postgres::Row;
use super::membership_wallet::{decode_err, map_pg_error, require_admin_mutation_tx};
use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};

pub const STUDIO_CHUNK_SIZE_BYTES: u64 = 8 * 1024 * 1024;
pub const STUDIO_CHUNKED_UPLOAD_MAX_TOTAL_BYTES: u64 = 512 * 1024 * 1024;
pub const STUDIO_CHUNKED_UPLOAD_MAX_CHUNKS: u32 = 64;
pub const STUDIO_CHUNKED_UPLOAD_TTL_MS: u64 = 24 * 60 * 60 * 1_000;
pub const STUDIO_CHUNKED_UPLOAD_CHUNK_PURPOSE: &str = "derived";
pub const STUDIO_CHUNKED_UPLOAD_FINAL_PURPOSE: &str = "source";
pub const PRIVATE_OBJECT_STORAGE_CONTRACT_VERSION: &str = "toonspectrum.private-object-storage.v2";
pub const ALLOWED_STORAGE_PROVIDERS: [&str; 3] = ["supabase", "cloudflare-r2", "backblaze-b2"];
pub const ALLOWED_SESSION_STATES: [&str; 4] = ["uploading", "completed", "aborted", "expired"];
pub const MAX_SESSION_ID_CHARS: usize = 160;
pub const MAX_FILE_NAME_CHARS: usize = 255;
pub const MIN_CONTENT_TYPE_LEN: usize = 3;
pub const MAX_CONTENT_TYPE_LEN: usize = 160;
const PURGE_EXPIRED_BATCH_LIMIT: i64 = 500;

// 읽기 전용(`with_query_client`) 및 RW 공통 순수 SELECT (행 잠금 없음).
const SELECT_SESSION_SQL: &str = r#"SELECT "id"::text, "ownerUserId"::text, "fileName"::text, "contentType"::text, "totalBytes"::bigint, "chunkSizeBytes"::integer, "totalChunks"::integer, "expectedSha256"::text, "state"::text, floor(extract(epoch FROM "expiresAt") * 1000)::bigint FROM public."studio_upload_session" WHERE "id" = $1::text LIMIT 1"#;
const SELECT_CHUNKS_SQL: &str = r#"SELECT "chunkIndex"::integer, "byteLength"::integer, "sha256"::text, "providerId"::text FROM public."studio_upload_session_chunk" WHERE "sessionId" = $1::text ORDER BY "chunkIndex" ASC"#;
const SELECT_CHUNK_SQL: &str = r#"SELECT "chunkIndex"::integer, "byteLength"::integer, "sha256"::text, "providerId"::text FROM public."studio_upload_session_chunk" WHERE "sessionId" = $1::text AND "chunkIndex" = $2::integer LIMIT 1"#;
const COUNT_ACTIVE_CHUNK_REFS_SQL: &str = r#"SELECT COUNT(*)::bigint FROM public."studio_upload_session_chunk" c INNER JOIN public."studio_upload_session" s ON s."id" = c."sessionId" WHERE c."providerId" = $1::text AND c."sha256" = $2::text AND s."state" = 'uploading' AND ($3::text IS NULL OR c."sessionId" <> $3::text)"#;

// RW 전용 쿼리 (`with_rw_tx` 내부에서만 호출).
const INSERT_SESSION_SQL: &str = r#"INSERT INTO public."studio_upload_session" ("id", "ownerUserId", "organizationId", "fileName", "contentType", "totalBytes", "chunkSizeBytes", "totalChunks", "expectedSha256", "state", "createdAt", "updatedAt", "expiresAt") VALUES ($1::text, $2::text, NULL, $3::text, $4::text, $5::bigint, $6::integer, $7::integer, $8::text, 'uploading', $9::text::timestamptz, $9::text::timestamptz, $10::text::timestamptz) RETURNING "id"::text, "ownerUserId"::text, "fileName"::text, "contentType"::text, "totalBytes"::bigint, "chunkSizeBytes"::integer, "totalChunks"::integer, "expectedSha256"::text, "state"::text, floor(extract(epoch FROM "expiresAt") * 1000)::bigint"#;
const LOCK_SESSION_FOR_UPDATE_SQL: &str = r#"SELECT "id"::text, "ownerUserId"::text, "fileName"::text, "contentType"::text, "totalBytes"::bigint, "chunkSizeBytes"::integer, "totalChunks"::integer, "expectedSha256"::text, "state"::text, floor(extract(epoch FROM "expiresAt") * 1000)::bigint FROM public."studio_upload_session" WHERE "id" = $1::text LIMIT 1 FOR UPDATE"#;
const INSERT_CHUNK_SQL: &str = r#"INSERT INTO public."studio_upload_session_chunk" ("sessionId", "chunkIndex", "byteLength", "sha256", "providerId", "receivedAt") VALUES ($1::text, $2::integer, $3::integer, $4::text, $5::text, $6::text::timestamptz) ON CONFLICT ("sessionId", "chunkIndex") DO NOTHING RETURNING "chunkIndex"::integer, "byteLength"::integer, "sha256"::text, "providerId"::text"#;
const TOUCH_SESSION_EXPIRY_SQL: &str = r#"UPDATE public."studio_upload_session" SET "updatedAt" = GREATEST("createdAt", $2::text::timestamptz), "expiresAt" = GREATEST("expiresAt", $3::text::timestamptz) WHERE "id" = $1::text AND "state" = 'uploading'"#;
const UPDATE_SESSION_STATE_SQL: &str = r#"UPDATE public."studio_upload_session" SET "state" = $2::text, "updatedAt" = GREATEST("createdAt", $3::text::timestamptz) WHERE "id" = $1::text AND "state" = 'uploading'"#;
const DELETE_SESSION_CHUNKS_SQL: &str = r#"DELETE FROM public."studio_upload_session_chunk" WHERE "sessionId" = $1::text"#;
const LOCK_EXPIRED_SESSIONS_FOR_UPDATE_SQL: &str = r#"SELECT "id"::text FROM public."studio_upload_session" WHERE "state" = 'uploading' AND "expiresAt" <= $1::text::timestamptz ORDER BY "expiresAt" ASC, "id" ASC LIMIT $2::bigint FOR UPDATE"#;
const LOCK_CHUNK_REF_ADVISORY_SQL: &str = r#"SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('studio-chunk-ref:' || $1::text || ':' || $2::text, 0))"#;
const SELECT_CHUNKS_FOR_SESSIONS_SQL: &str = r#"SELECT "providerId"::text, "sha256"::text, "byteLength"::integer FROM public."studio_upload_session_chunk" WHERE "sessionId" = ANY($1::text[])"#;
const DELETE_SESSIONS_CHUNKS_BATCH_SQL: &str = r#"DELETE FROM public."studio_upload_session_chunk" WHERE "sessionId" = ANY($1::text[])"#;
const UPDATE_SESSIONS_EXPIRED_BATCH_SQL: &str = r#"UPDATE public."studio_upload_session" SET "state" = 'expired', "updatedAt" = GREATEST("createdAt", $2::text::timestamptz) WHERE "id" = ANY($1::text[]) AND "state" = 'uploading'"#;
const SELECT_ORPHANED_CHUNK_REFS_SQL: &str = r#"SELECT p.provider_id, p.sha256, p.byte_length FROM unnest($1::text[], $2::text[], $3::bigint[]) AS p(provider_id, sha256, byte_length) WHERE p.byte_length > 0 AND NOT EXISTS (SELECT 1 FROM public."studio_upload_session_chunk" c INNER JOIN public."studio_upload_session" s ON s."id" = c."sessionId" WHERE c."providerId" = p.provider_id AND c."sha256" = p.sha256 AND s."state" = 'uploading' AND NOT (c."sessionId" = ANY($4::text[]))) ORDER BY p.provider_id ASC, p.sha256 ASC"#;
const INSERT_STORAGE_OBJECT_SQL: &str = r#"INSERT INTO public."creator_asset_storage_object" ("purpose", "digest", "contractVersion", "providerId", "objectPath", "byteLength", "contentType") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::bigint, $7::text) ON CONFLICT DO NOTHING"#;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateUploadSessionInput {
    pub file_name: String,
    pub content_type: String,
    pub total_bytes: u64,
    #[serde(default)]
    pub expected_sha256: Option<String>,
}

/// 공개 세션 DTO (`providerId`·`objectPath`·자격증명·내부 식별자 미포함).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UploadSessionDto {
    pub session_id: String, pub file_name: String, pub content_type: String,
    pub total_bytes: u64, pub chunk_size_bytes: u64, pub total_chunks: u32,
    pub received_chunk_indexes: Vec<u32>, pub received_bytes: u64, pub percent: u64,
    pub next_missing_chunk_index: Option<u32>, pub state: String, pub expires_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PutChunkOutcome {
    pub session_id: String, pub chunk_index: u32, pub byte_length: u64,
    pub sha256: String, pub already_received: bool, pub received_chunks: u32, pub total_chunks: u32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PreparePutChunkOutcome {
    Ready { session_id: String, content_type: String, chunk_index: u32, expected_byte_length: u64, raw_sha256: Option<String> },
    AlreadyReceived(PutChunkOutcome),
}

/// 서버 내부 전용 청크 위치 계획 (공개 DTO 직렬화 금지).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PreparedChunkLocator {
    pub chunk_index: u32, pub byte_length: u64, pub sha256: String,
    pub provider_id: String, pub object_path: String,
}

/// 서버 내부 전용 최종 조립 계획 (공개 DTO 직렬화 금지).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PrepareCompletePlan {
    pub session_id: String, pub file_name: String, pub content_type: String,
    pub total_bytes: u64, pub total_chunks: u32, pub expected_sha256: Option<String>,
    pub chunks: Vec<PreparedChunkLocator>,
}

/// 최종 `source` 객체 등록 입력 (`0048` v2 계약 전용).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StorageObjectRef {
    pub purpose: String, pub digest: String, pub contract_version: String,
    pub provider_id: String, pub object_path: String, pub byte_length: u64, pub content_type: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompleteSessionDto {
    pub session_id: String, pub file_name: String, pub content_type: String,
    pub digest: String, pub byte_length: u64,
}

/// DB 실측 `byteLength`를 보존한 고아 청크 후보(콘텐츠 주소 지정 지연 GC 입력).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OrphanedChunkRef { pub provider_id: String, pub sha256: String, pub byte_length: u64 }
/// 다른 활성(`uploading`) 세션이 참조하지 않는 청크 후보(`max("byteLength")` 포함).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FinalizeCompleteOutcome { pub response: CompleteSessionDto, pub orphaned_chunks: Vec<OrphanedChunkRef> }
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AbortSessionOutcome { pub session: UploadSessionDto, pub orphaned_chunks: Vec<OrphanedChunkRef> }
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PurgeExpiredOutcome { pub purged_session_ids: Vec<String>, pub purged_chunk_count: u64, pub orphaned_chunks: Vec<OrphanedChunkRef> }

#[derive(Debug, Clone, PartialEq, Eq)]
struct SessionRow {
    id: String, owner_user_id: String, file_name: String, content_type: String,
    total_bytes: u64, chunk_size_bytes: u64, total_chunks: u32,
    expected_sha256: Option<String>, state: String, expires_at_ms: u64,
}
#[derive(Debug, Clone, PartialEq, Eq)]
struct ChunkRow { chunk_index: u32, byte_length: u64, sha256: String, provider_id: String }

fn metadata_err() -> PgRwError { PgRwError::Unavailable("업로드 세션 정보를 읽을 수 없어요.".into()) }
fn invalid_ref_err() -> PgRwError { PgRwError::BadRequest("저장소 참조 정보가 올바르지 않아요.".into()) }
fn invalid_hash_err() -> PgRwError { PgRwError::BadRequest("해시 형식이 올바르지 않아요.".into()) }
fn invalid_idx_err() -> PgRwError { PgRwError::BadRequest("청크 번호가 올바르지 않아요.".into()) }
fn not_found_err() -> PgRwError { PgRwError::NotFound("업로드 세션을 찾을 수 없습니다.".into()) }
fn conflict_msg(message: &str) -> PgRwError { PgRwError::Conflict { code: None, message: message.into(), details: None } }

impl SessionRow {
    fn from_row(row: &Row) -> Result<Self, PgRwError> {
        let total_bytes: i64 = row.try_get(4).map_err(decode_err)?;
        let chunk_size_bytes: i32 = row.try_get(5).map_err(decode_err)?;
        let total_chunks: i32 = row.try_get(6).map_err(decode_err)?;
        let expires_at_ms: i64 = row.try_get(9).map_err(decode_err)?;
        Ok(Self {
            id: row.try_get(0).map_err(decode_err)?,
            owner_user_id: row.try_get(1).map_err(decode_err)?,
            file_name: row.try_get(2).map_err(decode_err)?,
            content_type: row.try_get(3).map_err(decode_err)?,
            total_bytes: u64::try_from(total_bytes).map_err(|_| metadata_err())?,
            chunk_size_bytes: u64::try_from(chunk_size_bytes).map_err(|_| metadata_err())?,
            total_chunks: u32::try_from(total_chunks).map_err(|_| metadata_err())?,
            expected_sha256: row.try_get(7).map_err(decode_err)?,
            state: row.try_get(8).map_err(decode_err)?,
            expires_at_ms: u64::try_from(expires_at_ms).map_err(|_| metadata_err())?,
        })
    }
}

impl ChunkRow {
    fn from_row(row: &Row) -> Result<Self, PgRwError> {
        let chunk_index: i32 = row.try_get(0).map_err(decode_err)?;
        let byte_length: i32 = row.try_get(1).map_err(decode_err)?;
        Ok(Self {
            chunk_index: u32::try_from(chunk_index).map_err(|_| metadata_err())?,
            byte_length: u64::try_from(byte_length).map_err(|_| metadata_err())?,
            sha256: row.try_get(2).map_err(decode_err)?,
            provider_id: row.try_get(3).map_err(decode_err)?,
        })
    }
}

fn is_valid_mime_part(part: &str) -> bool {
    let bytes = part.as_bytes();
    bytes.first().is_some_and(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
        && bytes[1..].iter().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'!' | b'#' | b'$' | b'&' | b'^' | b'_' | b'.' | b'+' | b'-'))
}

/// `0139`/`0048` CHECK 정규식(`^[a-z0-9][a-z0-9!#$&^_.+-]*/[a-z0-9][a-z0-9!#$&^_.+-]*$`, 길이 3..=160).
pub fn is_valid_content_type(ct: &str) -> bool {
    ct.is_ascii()
        && (MIN_CONTENT_TYPE_LEN..=MAX_CONTENT_TYPE_LEN).contains(&ct.len())
        && ct.split_once('/').is_some_and(|(top, sub)| is_valid_mime_part(top) && is_valid_mime_part(sub))
}

/// `studio_upload_session_chunk.sha256`용 순수 소문자 64-hex 검증.
pub fn is_valid_raw_sha256(val: &str) -> bool {
    val.len() == 64 && val.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

/// `expectedSha256`·`creator_asset_storage_object.digest`용 `sha256:<64 lower hex>` 검증.
pub fn is_valid_prefixed_sha256(val: &str) -> bool {
    val.strip_prefix("sha256:").is_some_and(is_valid_raw_sha256)
}

pub fn is_valid_provider_id(val: &str) -> bool { ALLOWED_STORAGE_PROVIDERS.contains(&val) }
pub fn is_valid_contract_version(val: &str) -> bool { val == PRIVATE_OBJECT_STORAGE_CONTRACT_VERSION }

/// 순수 소문자 64-hex로부터 `sha256/<hh>/<raw64hex>` 경로를 파생한다.
pub fn derive_object_path(raw_sha256: &str) -> Result<String, PgRwError> {
    if !is_valid_raw_sha256(raw_sha256) { return Err(invalid_hash_err()); }
    Ok(format!("sha256/{}/{}", &raw_sha256[..2], raw_sha256))
}

/// `sha256:<64 lower hex>` digest로부터 `sha256/<hh>/<raw64hex>` 경로를 파생한다.
pub fn derive_object_path_from_digest(digest: &str) -> Result<String, PgRwError> {
    derive_object_path(digest.strip_prefix("sha256:").ok_or_else(invalid_hash_err)?)
}

fn validate_owner_user_id(raw: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || raw.contains('\0') || trimmed.chars().any(char::is_control) {
        return Err(PgRwError::Forbidden("로그인이 필요해요.".into()));
    }
    Ok(trimmed.to_string())
}

fn validate_session_id(raw: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    let count = trimmed.chars().count();
    if count == 0 || count > MAX_SESSION_ID_CHARS || raw.contains('\0') || trimmed.chars().any(char::is_control) {
        return Err(PgRwError::BadRequest("업로드 세션 식별자가 올바르지 않아요.".into()));
    }
    Ok(trimmed.to_string())
}

/// `0139` CHECK: PostgreSQL `length()`는 문자 수 기준이며 제어문자(`[[:cntrl:]]`)를 금지한다.
pub fn validate_file_name(raw: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    let count = trimmed.chars().count();
    if raw.contains('\0') || count == 0 || count > MAX_FILE_NAME_CHARS || trimmed.chars().any(char::is_control) {
        return Err(PgRwError::BadRequest("파일 이름이 올바르지 않아요.".into()));
    }
    Ok(trimmed.to_string())
}

pub fn validate_total_bytes(total_bytes: u64) -> Result<u32, PgRwError> {
    if total_bytes == 0 || total_bytes > STUDIO_CHUNKED_UPLOAD_MAX_TOTAL_BYTES {
        return Err(PgRwError::BadRequest("이어 올리기는 1바이트 이상 512MB까지 지원해요.".into()));
    }
    let total_chunks = total_bytes.div_ceil(STUDIO_CHUNK_SIZE_BYTES);
    if total_chunks == 0 || total_chunks > u64::from(STUDIO_CHUNKED_UPLOAD_MAX_CHUNKS) {
        return Err(PgRwError::BadRequest("청크 수가 상한을 넘었어요.".into()));
    }
    u32::try_from(total_chunks).map_err(|_| PgRwError::BadRequest("청크 수가 상한을 넘었어요.".into()))
}

pub fn expected_chunk_byte_length(total_bytes: u64, total_chunks: u32, chunk_index: u32) -> Result<u64, PgRwError> {
    if validate_total_bytes(total_bytes)? != total_chunks || chunk_index >= total_chunks {
        return Err(invalid_idx_err());
    }
    if chunk_index + 1 == total_chunks {
        let offset = u64::from(chunk_index) * STUDIO_CHUNK_SIZE_BYTES;
        total_bytes.checked_sub(offset).filter(|&len| (1..=STUDIO_CHUNK_SIZE_BYTES).contains(&len)).ok_or_else(invalid_idx_err)
    } else {
        Ok(STUDIO_CHUNK_SIZE_BYTES)
    }
}

fn validate_chunk_index_and_size(session: &SessionRow, chunk_index: u32, byte_length: u64) -> Result<u64, PgRwError> {
    if session.chunk_size_bytes != STUDIO_CHUNK_SIZE_BYTES { return Err(metadata_err()); }
    let expected = expected_chunk_byte_length(session.total_bytes, session.total_chunks, chunk_index)?;
    if byte_length != expected {
        return Err(PgRwError::BadRequest(format!("청크 {chunk_index}번 크기가 올바르지 않아요. {expected}바이트여야 해요.")));
    }
    Ok(expected)
}

fn validate_raw_sha256_param(raw_sha256: &str) -> Result<String, PgRwError> {
    if !is_valid_raw_sha256(raw_sha256) { return Err(invalid_hash_err()); }
    Ok(raw_sha256.to_string())
}

fn validate_provider_param(provider_id: &str) -> Result<String, PgRwError> {
    if !is_valid_provider_id(provider_id) { return Err(invalid_ref_err()); }
    Ok(provider_id.to_string())
}

fn validate_create_input(input: &CreateUploadSessionInput) -> Result<(CreateUploadSessionInput, u32), PgRwError> {
    let file_name = validate_file_name(&input.file_name)?;
    if !is_valid_content_type(&input.content_type) {
        return Err(PgRwError::BadRequest("Content-Type 형식이 올바르지 않아요.".into()));
    }
    let total_chunks = validate_total_bytes(input.total_bytes)?;
    let expected_sha256 = match input.expected_sha256.as_deref() {
        Some(exp) if is_valid_prefixed_sha256(exp) => Some(exp.to_string()),
        Some(_) => return Err(PgRwError::BadRequest("expectedSha256 형식이 올바르지 않아요.".into())),
        None => None,
    };
    Ok((CreateUploadSessionInput { file_name, content_type: input.content_type.clone(), total_bytes: input.total_bytes, expected_sha256 }, total_chunks))
}

fn validate_storage_object_ref(session: &SessionRow, storage_ref: &StorageObjectRef) -> Result<(), PgRwError> {
    let valid_shape = storage_ref.purpose == STUDIO_CHUNKED_UPLOAD_FINAL_PURPOSE
        && is_valid_contract_version(&storage_ref.contract_version)
        && is_valid_provider_id(&storage_ref.provider_id)
        && is_valid_prefixed_sha256(&storage_ref.digest)
        && is_valid_content_type(&storage_ref.content_type)
        && storage_ref.byte_length == session.total_bytes
        && storage_ref.content_type == session.content_type;
    if !valid_shape || storage_ref.object_path != derive_object_path_from_digest(&storage_ref.digest)? {
        return Err(invalid_ref_err());
    }
    if let Some(expected) = session.expected_sha256.as_deref().filter(|&exp| exp != storage_ref.digest) {
        return Err(PgRwError::Conflict {
            code: Some("digest_mismatch".into()),
            message: "조립한 파일 해시가 세션 생성 시 알린 해시와 달라요. 파일을 확인한 뒤 다시 올려주세요.".into(),
            details: Some(json!({ "expectedSha256": expected, "actualSha256": storage_ref.digest })),
        });
    }
    Ok(())
}

/// 읽기 시점 계산 만료 상태(`with_query_client`에서 DB 쓰기 없이 만료를 표현).
pub fn effective_session_state(stored_state: &str, expires_at_ms: u64, now_ms: u64) -> &'static str {
    match stored_state {
        "uploading" if expires_at_ms <= now_ms => "expired",
        "uploading" => "uploading",
        "completed" => "completed",
        "aborted" => "aborted",
        _ => "expired",
    }
}

fn ensure_owned(session: &SessionRow, owner_user_id: &str) -> Result<(), PgRwError> {
    if session.owner_user_id != owner_user_id {
        return Err(PgRwError::Forbidden("본인의 업로드 세션만 이용할 수 있어요.".into()));
    }
    Ok(())
}

fn ensure_uploading(session: &SessionRow, now_ms: u64) -> Result<(), PgRwError> {
    match effective_session_state(&session.state, session.expires_at_ms, now_ms) {
        "uploading" => Ok(()),
        "expired" => Err(conflict_msg("업로드 세션이 만료됐어요. 새로 만들어 다시 올려주세요.")),
        _ => Err(conflict_msg("이미 완료·중단된 업로드 세션이에요. 새로 만들어 다시 올려주세요.")),
    }
}

fn ensure_complete_chunks(session: &SessionRow, chunks: &[ChunkRow]) -> Result<(), PgRwError> {
    let present: BTreeSet<u32> = chunks.iter().map(|c| c.chunk_index).collect();
    let missing: Vec<u32> = (0..session.total_chunks).filter(|idx| !present.contains(idx)).collect();
    if !missing.is_empty() {
        let joined = missing.iter().map(u32::to_string).collect::<Vec<_>>().join(", ");
        return Err(PgRwError::Conflict {
            code: Some("chunks_missing".into()),
            message: format!("아직 안 받은 청크가 있어요. {joined}번 청크를 먼저 올려주세요."),
            details: Some(json!({ "missingChunkIndexes": missing })),
        });
    }
    let mut summed = 0_u64;
    for chunk in chunks {
        let expected = expected_chunk_byte_length(session.total_bytes, session.total_chunks, chunk.chunk_index)?;
        if chunk.byte_length != expected || !is_valid_raw_sha256(&chunk.sha256) || !is_valid_provider_id(&chunk.provider_id) {
            return Err(metadata_err());
        }
        summed = summed.saturating_add(chunk.byte_length);
    }
    if summed != session.total_bytes { return Err(metadata_err()); }
    Ok(())
}

fn build_session_dto(session: &SessionRow, chunks: &[ChunkRow], now_ms: u64) -> UploadSessionDto {
    let received_chunk_indexes: Vec<u32> = chunks.iter().map(|c| c.chunk_index).collect();
    let received_bytes = chunks.iter().fold(0_u64, |acc, c| acc.saturating_add(c.byte_length));
    let percent = received_bytes.saturating_mul(100).checked_div(session.total_bytes).unwrap_or(0).min(100);
    let next_missing_chunk_index = (0..session.total_chunks).find(|idx| received_chunk_indexes.binary_search(idx).is_err());
    UploadSessionDto {
        session_id: session.id.clone(), file_name: session.file_name.clone(), content_type: session.content_type.clone(),
        total_bytes: session.total_bytes, chunk_size_bytes: session.chunk_size_bytes, total_chunks: session.total_chunks,
        received_chunk_indexes, received_bytes, percent, next_missing_chunk_index,
        state: effective_session_state(&session.state, session.expires_at_ms, now_ms).to_string(),
        expires_at: format_iso8601_utc(session.expires_at_ms),
    }
}

fn to_chunk_outcome(session: &SessionRow, chunk: &ChunkRow, already_received: bool, count: usize) -> PutChunkOutcome {
    PutChunkOutcome {
        session_id: session.id.clone(), chunk_index: chunk.chunk_index, byte_length: chunk.byte_length,
        sha256: chunk.sha256.clone(), already_received,
        received_chunks: u32::try_from(count).unwrap_or(session.total_chunks), total_chunks: session.total_chunks,
    }
}

fn ttl_expiry_iso(now_ms: u64) -> Result<(String, String), PgRwError> {
    let expires_ms = now_ms.checked_add(STUDIO_CHUNKED_UPLOAD_TTL_MS).ok_or_else(metadata_err)?;
    Ok((format_iso8601_utc(now_ms), format_iso8601_utc(expires_ms)))
}

async fn select_owned_session_ro(client: &PgRwClient<'_>, owner: &str, sid: &str) -> Result<SessionRow, PgRwError> {
    let row = client.query_opt(SELECT_SESSION_SQL, &[&sid]).await.map_err(map_pg_error)?.ok_or_else(not_found_err)?;
    let session = SessionRow::from_row(&row)?;
    ensure_owned(&session, owner)?;
    Ok(session)
}

async fn load_chunks_ro(client: &PgRwClient<'_>, sid: &str) -> Result<Vec<ChunkRow>, PgRwError> {
    client.query(SELECT_CHUNKS_SQL, &[&sid]).await.map_err(map_pg_error)?.iter().map(ChunkRow::from_row).collect()
}

async fn lock_owned_session_tx(tx: &Transaction<'_>, owner: &str, sid: &str) -> Result<SessionRow, PgRwError> {
    let row = tx.query_opt(LOCK_SESSION_FOR_UPDATE_SQL, &[&sid]).await.map_err(map_pg_error)?.ok_or_else(not_found_err)?;
    let session = SessionRow::from_row(&row)?;
    ensure_owned(&session, owner)?;
    Ok(session)
}

async fn load_chunks_tx(tx: &Transaction<'_>, sid: &str) -> Result<Vec<ChunkRow>, PgRwError> {
    tx.query(SELECT_CHUNKS_SQL, &[&sid]).await.map_err(map_pg_error)?.iter().map(ChunkRow::from_row).collect()
}

fn sorted_unique_chunk_refs(refs: impl IntoIterator<Item = (String, String)>) -> Vec<(String, String)> {
    refs.into_iter().collect::<BTreeSet<_>>().into_iter().collect()
}

fn collect_chunk_candidates(chunks: impl IntoIterator<Item = (String, String, u64)>) -> BTreeMap<(String, String), u64> {
    let mut map = BTreeMap::new();
    for (provider_id, sha256, byte_length) in chunks {
        let entry = map.entry((provider_id, sha256)).or_insert(0_u64);
        if byte_length > *entry { *entry = byte_length; }
    }
    map
}

/// 세션 행 잠금 뒤 `(provider_id, sha256)` 오름차순으로 advisory xact lock을 잡아 교착 없이 직렬화한다.
async fn lock_chunk_refs_tx(tx: &Transaction<'_>, refs: &[(String, String)]) -> Result<(), PgRwError> {
    for (provider_id, sha256) in sorted_unique_chunk_refs(refs.iter().cloned()) {
        tx.execute(LOCK_CHUNK_REF_ADVISORY_SQL, &[&provider_id, &sha256]).await.map_err(map_pg_error)?;
    }
    Ok(())
}

async fn find_orphaned_chunks_tx(
    tx: &Transaction<'_>, candidates: BTreeMap<(String, String), u64>, excluded_session_ids: &[String],
) -> Result<Vec<OrphanedChunkRef>, PgRwError> {
    if candidates.is_empty() { return Ok(Vec::new()); }
    let (mut providers, mut hashes, mut byte_lengths) = (Vec::with_capacity(candidates.len()), Vec::with_capacity(candidates.len()), Vec::with_capacity(candidates.len()));
    for ((provider_id, sha256), byte_length) in candidates {
        providers.push(provider_id);
        hashes.push(sha256);
        byte_lengths.push(i64::try_from(byte_length).map_err(|_| metadata_err())?);
    }
    let rows = tx.query(SELECT_ORPHANED_CHUNK_REFS_SQL, &[&providers, &hashes, &byte_lengths, &excluded_session_ids.to_vec()]).await.map_err(map_pg_error)?;
    rows.into_iter().map(|row| {
        let byte_len_i64: i64 = row.try_get(2).map_err(decode_err)?;
        Ok(OrphanedChunkRef { provider_id: row.try_get(0).map_err(decode_err)?, sha256: row.try_get(1).map_err(decode_err)?, byte_length: u64::try_from(byte_len_i64).map_err(|_| metadata_err())? })
    }).collect()
}

pub fn create_session(pool: &PgRwPool, owner_user_id: &str, input: &CreateUploadSessionInput) -> Result<UploadSessionDto, PgRwError> {
    let owner = validate_owner_user_id(owner_user_id)?;
    let (clean, total_chunks) = validate_create_input(input)?;
    let session_id = random_uuid_v4();
    let now_ms = unix_timestamp_ms();
    let (now_iso, expires_iso) = ttl_expiry_iso(now_ms)?;
    let total_bytes_i64 = i64::try_from(clean.total_bytes).map_err(|_| PgRwError::BadRequest("이어 올리기는 1바이트 이상 512MB까지 지원해요.".into()))?;
    let chunk_size_i32 = i32::try_from(STUDIO_CHUNK_SIZE_BYTES).map_err(|_| metadata_err())?;
    let total_chunks_i32 = i32::try_from(total_chunks).map_err(|_| metadata_err())?;
    let session = pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let row = tx.query_opt(
                INSERT_SESSION_SQL,
                &[&session_id, &owner, &clean.file_name, &clean.content_type, &total_bytes_i64, &chunk_size_i32, &total_chunks_i32, &clean.expected_sha256, &now_iso, &expires_iso],
            ).await.map_err(map_pg_error)?.ok_or_else(metadata_err)?;
            SessionRow::from_row(&row)
        })
    })?;
    Ok(build_session_dto(&session, &[], now_ms))
}

/// 엄격한 읽기 전용 조회: 만료 시 `UPDATE` 없이 계산된 `"expired"` 상태를 반환한다.
pub fn get_session_for_owner(pool: &PgRwPool, owner_user_id: &str, session_id: &str, now_ms: u64) -> Result<UploadSessionDto, PgRwError> {
    let (owner, sid) = (validate_owner_user_id(owner_user_id)?, validate_session_id(session_id)?);
    pool.with_query_client(|client| {
        Box::pin(async move {
            let session = select_owned_session_ro(&client, &owner, &sid).await?;
            let chunks = load_chunks_ro(&client, &sid).await?;
            Ok(build_session_dto(&session, &chunks, now_ms))
        })
    })
}

/// 만료 시각이 지난 `uploading` 세션을 RW 트랜잭션에서 `'expired'`로 확정한다.
pub fn mark_session_expired_if_due(pool: &PgRwPool, owner_user_id: &str, session_id: &str, now_ms: u64) -> Result<bool, PgRwError> {
    let (owner, sid, now_iso) = (validate_owner_user_id(owner_user_id)?, validate_session_id(session_id)?, format_iso8601_utc(now_ms));
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let session = lock_owned_session_tx(tx, &owner, &sid).await?;
            if session.state != "uploading" || session.expires_at_ms > now_ms { return Ok(false); }
            Ok(tx.execute(UPDATE_SESSION_STATE_SQL, &[&sid, &"expired", &now_iso]).await.map_err(map_pg_error)? > 0)
        })
    })
}

/// 분할 1단계(읽기 전용): 소유권·세션 상태·청크 크기·(선택)해시 형식을 검증하고 기존 수신 여부를 확인한다.
pub fn prepare_put_chunk(
    pool: &PgRwPool, owner_user_id: &str, session_id: &str, chunk_index: u32,
    byte_length: u64, raw_sha256: Option<&str>, now_ms: u64,
) -> Result<PreparePutChunkOutcome, PgRwError> {
    let (owner, sid) = (validate_owner_user_id(owner_user_id)?, validate_session_id(session_id)?);
    let sha256 = raw_sha256.map(validate_raw_sha256_param).transpose()?;
    let idx_i32 = i32::try_from(chunk_index).map_err(|_| invalid_idx_err())?;
    pool.with_query_client(|client| {
        Box::pin(async move {
            let session = select_owned_session_ro(&client, &owner, &sid).await?;
            ensure_uploading(&session, now_ms)?;
            let expected_len = validate_chunk_index_and_size(&session, chunk_index, byte_length)?;
            if let Some(existing_row) = client.query_opt(SELECT_CHUNK_SQL, &[&sid, &idx_i32]).await.map_err(map_pg_error)? {
                let existing = ChunkRow::from_row(&existing_row)?;
                let all_chunks = load_chunks_ro(&client, &sid).await?;
                return Ok(PreparePutChunkOutcome::AlreadyReceived(to_chunk_outcome(&session, &existing, true, all_chunks.len())));
            }
            Ok(PreparePutChunkOutcome::Ready { session_id: session.id, content_type: session.content_type, chunk_index, expected_byte_length: expected_len, raw_sha256: sha256 })
        })
    })
}

/// 분할 2단계(RW 트랜잭션): 객체 저장소 업로드가 끝난 청크를 행 잠금 하에 멱등 기록한다.
#[allow(clippy::too_many_arguments)]
pub fn record_put_chunk(
    pool: &PgRwPool, owner_user_id: &str, session_id: &str, chunk_index: u32,
    byte_length: u64, raw_sha256: &str, provider_id: &str, now_ms: u64,
) -> Result<PutChunkOutcome, PgRwError> {
    let (owner, sid) = (validate_owner_user_id(owner_user_id)?, validate_session_id(session_id)?);
    let (sha256, provider) = (validate_raw_sha256_param(raw_sha256)?, validate_provider_param(provider_id)?);
    let idx_i32 = i32::try_from(chunk_index).map_err(|_| invalid_idx_err())?;
    if byte_length == 0 || byte_length > STUDIO_CHUNK_SIZE_BYTES {
        return Err(PgRwError::BadRequest(format!("청크 {chunk_index}번 크기가 올바르지 않아요.")));
    }
    let len_i32 = i32::try_from(byte_length).map_err(|_| PgRwError::BadRequest(format!("청크 {chunk_index}번 크기가 올바르지 않아요.")))?;
    let (now_iso, expires_iso) = ttl_expiry_iso(now_ms)?;
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let session = lock_owned_session_tx(tx, &owner, &sid).await?;
            ensure_uploading(&session, now_ms)?;
            validate_chunk_index_and_size(&session, chunk_index, byte_length)?;
            lock_chunk_refs_tx(tx, std::slice::from_ref(&(provider.clone(), sha256.clone()))).await?;
            let inserted = tx.query_opt(INSERT_CHUNK_SQL, &[&sid, &idx_i32, &len_i32, &sha256, &provider, &now_iso]).await.map_err(map_pg_error)?;
            let (recorded, already_received) = match inserted {
                Some(row) => {
                    tx.execute(TOUCH_SESSION_EXPIRY_SQL, &[&sid, &now_iso, &expires_iso]).await.map_err(map_pg_error)?;
                    (ChunkRow::from_row(&row)?, false)
                }
                None => {
                    let existing = tx.query_opt(SELECT_CHUNK_SQL, &[&sid, &idx_i32]).await.map_err(map_pg_error)?.ok_or_else(metadata_err)?;
                    (ChunkRow::from_row(&existing)?, true)
                }
            };
            let chunks = load_chunks_tx(tx, &sid).await?;
            Ok(to_chunk_outcome(&session, &recorded, already_received, chunks.len()))
        })
    })
}

/// 최종 조립 1단계(읽기 전용): 모든 청크 수신 여부를 확인하고 서버 전용 청크 위치 목록을 반환한다.
pub fn prepare_complete(pool: &PgRwPool, owner_user_id: &str, session_id: &str, now_ms: u64) -> Result<PrepareCompletePlan, PgRwError> {
    let (owner, sid) = (validate_owner_user_id(owner_user_id)?, validate_session_id(session_id)?);
    pool.with_query_client(|client| {
        Box::pin(async move {
            let session = select_owned_session_ro(&client, &owner, &sid).await?;
            ensure_uploading(&session, now_ms)?;
            let chunks = load_chunks_ro(&client, &sid).await?;
            ensure_complete_chunks(&session, &chunks)?;
            let mut locators = Vec::with_capacity(chunks.len());
            for chunk in chunks {
                let object_path = derive_object_path(&chunk.sha256)?;
                locators.push(PreparedChunkLocator { chunk_index: chunk.chunk_index, byte_length: chunk.byte_length, sha256: chunk.sha256, provider_id: chunk.provider_id, object_path });
            }
            Ok(PrepareCompletePlan {
                session_id: session.id, file_name: session.file_name, content_type: session.content_type,
                total_bytes: session.total_bytes, total_chunks: session.total_chunks, expected_sha256: session.expected_sha256, chunks: locators,
            })
        })
    })
}

/// 최종 조립 2단계(RW 트랜잭션): `source` 객체 7열 ACL 등록, 세션 완료, 청크 행 정리 및 고아 목록 반환.
pub fn finalize_complete(
    pool: &PgRwPool, owner_user_id: &str, session_id: &str, storage_ref: &StorageObjectRef, now_ms: u64,
) -> Result<FinalizeCompleteOutcome, PgRwError> {
    let (owner, sid, obj, now_iso) = (validate_owner_user_id(owner_user_id)?, validate_session_id(session_id)?, storage_ref.clone(), format_iso8601_utc(now_ms));
    let byte_length_i64 = i64::try_from(obj.byte_length).map_err(|_| invalid_ref_err())?;
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let session = lock_owned_session_tx(tx, &owner, &sid).await?;
            ensure_uploading(&session, now_ms)?;
            validate_storage_object_ref(&session, &obj)?;
            let chunks = load_chunks_tx(tx, &sid).await?;
            ensure_complete_chunks(&session, &chunks)?;
            let candidates = collect_chunk_candidates(chunks.into_iter().map(|c| (c.provider_id, c.sha256, c.byte_length)));
            let lock_keys: Vec<(String, String)> = candidates.keys().cloned().collect();
            lock_chunk_refs_tx(tx, &lock_keys).await?;
            tx.execute(INSERT_STORAGE_OBJECT_SQL, &[&obj.purpose, &obj.digest, &obj.contract_version, &obj.provider_id, &obj.object_path, &byte_length_i64, &obj.content_type]).await.map_err(map_pg_error)?;
            tx.execute(UPDATE_SESSION_STATE_SQL, &[&sid, &"completed", &now_iso]).await.map_err(map_pg_error)?;
            tx.execute(DELETE_SESSION_CHUNKS_SQL, &[&sid]).await.map_err(map_pg_error)?;
            let orphaned_chunks = find_orphaned_chunks_tx(tx, candidates, std::slice::from_ref(&sid)).await?;
            Ok(FinalizeCompleteOutcome {
                response: CompleteSessionDto { session_id: session.id, file_name: session.file_name, content_type: session.content_type, digest: obj.digest, byte_length: session.total_bytes },
                orphaned_chunks,
            })
        })
    })
}

/// 세션 중단(RW 트랜잭션): 다른 활성(`uploading`) 세션이 참조하지 않는 청크 `(provider_id, sha256)`만 반환한다.
pub fn abort_session(pool: &PgRwPool, owner_user_id: &str, session_id: &str) -> Result<AbortSessionOutcome, PgRwError> {
    let (owner, sid, now_ms) = (validate_owner_user_id(owner_user_id)?, validate_session_id(session_id)?, unix_timestamp_ms());
    let now_iso = format_iso8601_utc(now_ms);
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let mut session = lock_owned_session_tx(tx, &owner, &sid).await?;
            match session.state.as_str() {
                "completed" => return Err(conflict_msg("이미 완료된 업로드 세션은 중단할 수 없어요.")),
                "expired" => return Err(conflict_msg("이미 만료된 업로드 세션이에요.")),
                "aborted" => {
                    let chunks = load_chunks_tx(tx, &sid).await?;
                    return Ok(AbortSessionOutcome { session: build_session_dto(&session, &chunks, now_ms), orphaned_chunks: Vec::new() });
                }
                "uploading" => {}
                _ => return Err(metadata_err()),
            }
            let candidates = collect_chunk_candidates(load_chunks_tx(tx, &sid).await?.into_iter().map(|c| (c.provider_id, c.sha256, c.byte_length)));
            let lock_keys: Vec<(String, String)> = candidates.keys().cloned().collect();
            lock_chunk_refs_tx(tx, &lock_keys).await?;
            tx.execute(DELETE_SESSION_CHUNKS_SQL, &[&sid]).await.map_err(map_pg_error)?;
            tx.execute(UPDATE_SESSION_STATE_SQL, &[&sid, &"aborted", &now_iso]).await.map_err(map_pg_error)?;
            session.state = "aborted".to_string();
            let orphaned_chunks = find_orphaned_chunks_tx(tx, candidates, std::slice::from_ref(&sid)).await?;
            Ok(AbortSessionOutcome { session: build_session_dto(&session, &[], now_ms), orphaned_chunks })
        })
    })
}

/// 관리자 전용 만료 세션 정리(RW 트랜잭션): `require_admin_mutation_tx` 통과 후 최대 500건 잠금·만료 처리.
pub fn purge_expired_sessions(pool: &PgRwPool, admin_id: &str, now_ms: u64) -> Result<PurgeExpiredOutcome, PgRwError> {
    let (actor, now_iso) = (admin_id.to_string(), format_iso8601_utc(now_ms));
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            require_admin_mutation_tx(tx, &actor).await?;
            let expired_rows = tx.query(LOCK_EXPIRED_SESSIONS_FOR_UPDATE_SQL, &[&now_iso, &PURGE_EXPIRED_BATCH_LIMIT]).await.map_err(map_pg_error)?;
            let purged_session_ids: Vec<String> = expired_rows.iter().map(|r| r.try_get(0).map_err(decode_err)).collect::<Result<_, _>>()?;
            if purged_session_ids.is_empty() {
                return Ok(PurgeExpiredOutcome { purged_session_ids, purged_chunk_count: 0, orphaned_chunks: Vec::new() });
            }
            let chunk_rows = tx.query(SELECT_CHUNKS_FOR_SESSIONS_SQL, &[&purged_session_ids]).await.map_err(map_pg_error)?;
            let purged_chunk_count = u64::try_from(chunk_rows.len()).unwrap_or(0);
            let mut raw_chunks = Vec::with_capacity(chunk_rows.len());
            for row in chunk_rows {
                let byte_length = u64::try_from(row.try_get::<_, i32>(2).map_err(decode_err)?).map_err(|_| metadata_err())?;
                if byte_length == 0 || byte_length > STUDIO_CHUNK_SIZE_BYTES { return Err(metadata_err()); }
                raw_chunks.push((row.try_get::<_, String>(0).map_err(decode_err)?, row.try_get::<_, String>(1).map_err(decode_err)?, byte_length));
            }
            let candidates = collect_chunk_candidates(raw_chunks);
            let lock_keys: Vec<(String, String)> = candidates.keys().cloned().collect();
            lock_chunk_refs_tx(tx, &lock_keys).await?;
            tx.execute(DELETE_SESSIONS_CHUNKS_BATCH_SQL, &[&purged_session_ids]).await.map_err(map_pg_error)?;
            tx.execute(UPDATE_SESSIONS_EXPIRED_BATCH_SQL, &[&purged_session_ids, &now_iso]).await.map_err(map_pg_error)?;
            let orphaned_chunks = find_orphaned_chunks_tx(tx, candidates, &purged_session_ids).await?;
            Ok(PurgeExpiredOutcome { purged_session_ids, purged_chunk_count, orphaned_chunks })
        })
    })
}

/// 엄격한 읽기 전용: 활성(`uploading`) 세션이 특정 `(provider_id, sha256)` 청크를 참조하는 수.
pub fn count_active_chunk_references(
    pool: &PgRwPool, provider_id: &str, raw_sha256: &str, exclude_session_id: Option<&str>,
) -> Result<u64, PgRwError> {
    let (provider, sha256) = (validate_provider_param(provider_id)?, validate_raw_sha256_param(raw_sha256)?);
    let excluded = match exclude_session_id { Some(raw) => Some(validate_session_id(raw)?), None => None };
    pool.with_query_client(|client| {
        Box::pin(async move {
            let row = client.query_opt(COUNT_ACTIVE_CHUNK_REFS_SQL, &[&provider, &sha256, &excluded]).await.map_err(map_pg_error)?.ok_or_else(metadata_err)?;
            let count: i64 = row.try_get(0).map_err(decode_err)?;
            u64::try_from(count).map_err(|_| metadata_err())
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    const SAMPLE_HEX: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

    #[test]
    fn sql_constants_have_zero_ddl_and_ro_paths_have_zero_locks_or_writes() {
        let ro_sql = [SELECT_SESSION_SQL, SELECT_CHUNKS_SQL, SELECT_CHUNK_SQL, COUNT_ACTIVE_CHUNK_REFS_SQL, SELECT_ORPHANED_CHUNK_REFS_SQL];
        let all_sql = [
            SELECT_SESSION_SQL, SELECT_CHUNKS_SQL, SELECT_CHUNK_SQL, COUNT_ACTIVE_CHUNK_REFS_SQL, SELECT_ORPHANED_CHUNK_REFS_SQL,
            INSERT_SESSION_SQL, LOCK_SESSION_FOR_UPDATE_SQL, INSERT_CHUNK_SQL, TOUCH_SESSION_EXPIRY_SQL, UPDATE_SESSION_STATE_SQL,
            DELETE_SESSION_CHUNKS_SQL, LOCK_EXPIRED_SESSIONS_FOR_UPDATE_SQL, SELECT_CHUNKS_FOR_SESSIONS_SQL,
            DELETE_SESSIONS_CHUNKS_BATCH_SQL, UPDATE_SESSIONS_EXPIRED_BATCH_SQL, INSERT_STORAGE_OBJECT_SQL, LOCK_CHUNK_REF_ADVISORY_SQL,
        ];
        for sql in all_sql {
            let upper = sql.to_ascii_uppercase();
            for forbidden in ["CREATE ", "ALTER ", "DROP ", "TRUNCATE ", "GRANT ", "REVOKE "] {
                assert!(!upper.contains(forbidden), "unexpected DDL {forbidden} in {sql}");
            }
        }
        for sql in ro_sql {
            let upper = sql.to_ascii_uppercase();
            for forbidden in ["FOR SHARE", "FOR UPDATE", "INSERT ", "UPDATE ", "DELETE "] {
                assert!(!upper.contains(forbidden), "non-RO clause {forbidden} in {sql}");
            }
        }
        assert!(INSERT_STORAGE_OBJECT_SQL.contains(r#"("purpose", "digest", "contractVersion", "providerId", "objectPath", "byteLength", "contentType")"#));
        assert!(INSERT_STORAGE_OBJECT_SQL.contains("ON CONFLICT DO NOTHING"));
        assert!(!INSERT_STORAGE_OBJECT_SQL.contains("deleteToken"));
        assert!(LOCK_SESSION_FOR_UPDATE_SQL.contains("FOR UPDATE"));
        assert!(COUNT_ACTIVE_CHUNK_REFS_SQL.contains("s.\"state\" = 'uploading'"));
        assert!(SELECT_ORPHANED_CHUNK_REFS_SQL.contains("s.\"state\" = 'uploading'") && SELECT_ORPHANED_CHUNK_REFS_SQL.contains("p.byte_length > 0"));
        assert!(SELECT_CHUNKS_FOR_SESSIONS_SQL.contains("\"byteLength\"::integer"));
        assert!(LOCK_CHUNK_REF_ADVISORY_SQL.contains("pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('studio-chunk-ref:' || $1::text || ':' || $2::text, 0))"));
    }

    #[test]
    fn sorts_dedups_chunk_refs_and_tracks_max_db_byte_length() {
        let other = "f".repeat(64);
        let raw = vec![
            ("cloudflare-r2".into(), other.clone(), 512), ("backblaze-b2".into(), SAMPLE_HEX.into(), 2048),
            ("cloudflare-r2".into(), other.clone(), 4096), ("backblaze-b2".into(), SAMPLE_HEX.into(), 1024),
        ];
        let candidates = collect_chunk_candidates(raw);
        let sorted = sorted_unique_chunk_refs(candidates.keys().cloned());
        assert_eq!(sorted, vec![(String::from("backblaze-b2"), String::from(SAMPLE_HEX)), (String::from("cloudflare-r2"), other.clone())]);
        assert_eq!(candidates.get(&(String::from("backblaze-b2"), String::from(SAMPLE_HEX))), Some(&2048));
        assert_eq!(candidates.get(&(String::from("cloudflare-r2"), other)), Some(&4096));
    }

    #[test]
    fn validates_hashes_object_path_provider_and_v2_contract() {
        let (digest, upper_hex) = (format!("sha256:{SAMPLE_HEX}"), SAMPLE_HEX.to_ascii_uppercase());
        assert!(is_valid_raw_sha256(SAMPLE_HEX) && !is_valid_raw_sha256(&upper_hex) && !is_valid_raw_sha256(&digest) && !is_valid_raw_sha256(&SAMPLE_HEX[..63]));
        assert!(is_valid_prefixed_sha256(&digest) && !is_valid_prefixed_sha256(SAMPLE_HEX) && !is_valid_prefixed_sha256(&format!("SHA256:{SAMPLE_HEX}")) && !is_valid_prefixed_sha256(&format!("sha256:{upper_hex}")));
        let expected_path = format!("sha256/01/{SAMPLE_HEX}");
        assert_eq!(derive_object_path(SAMPLE_HEX).unwrap(), expected_path);
        assert_eq!(derive_object_path_from_digest(&digest).unwrap(), expected_path);
        assert!(derive_object_path(&digest).is_err() && derive_object_path_from_digest(SAMPLE_HEX).is_err());
        for provider in ["supabase", "cloudflare-r2", "backblaze-b2"] { assert!(is_valid_provider_id(provider)); }
        for bad in ["", "s3", "r2", "SUPABASE", "cloudflare_r2"] { assert!(!is_valid_provider_id(bad)); }
        assert!(is_valid_contract_version("toonspectrum.private-object-storage.v2"));
        assert!(!is_valid_contract_version("toonspectrum.supabase-object-storage.v1") && !is_valid_contract_version("toonstudio.private-object-storage.v2"));
    }

    #[test]
    fn validates_mime_file_name_sizes_and_chunk_bounds() {
        for ok in ["a/b", "image/png", "application/vnd.toon+json", "x-a/b_c.d!#$&^+-"] { assert!(is_valid_content_type(ok), "{ok}"); }
        assert!(is_valid_content_type(&format!("a/{}", "b".repeat(158))) && !is_valid_content_type(&format!("a/{}", "b".repeat(159))));
        for bad in ["a/", "/b", "ab", "Image/png", "image/PNG", "image/png; charset=utf-8", "image/ png", "-a/b", "a/+b", "a/b/c", "그림/png"] {
            assert!(!is_valid_content_type(bad), "{bad}");
        }
        assert_eq!(validate_file_name("  원고_01화.psd  ").unwrap(), "원고_01화.psd");
        assert_eq!(validate_file_name(&"가".repeat(255)).unwrap().chars().count(), 255);
        for bad in [" ".repeat(3), "가".repeat(256), "bad\0name".into(), "bad\nname".into(), "bad\x7fname".into(), "bad\u{0085}name".into()] {
            assert!(validate_file_name(&bad).is_err(), "{bad:?}");
        }
        assert_eq!((validate_total_bytes(1).unwrap(), validate_total_bytes(STUDIO_CHUNK_SIZE_BYTES).unwrap(), validate_total_bytes(STUDIO_CHUNK_SIZE_BYTES + 1).unwrap(), validate_total_bytes(STUDIO_CHUNKED_UPLOAD_MAX_TOTAL_BYTES).unwrap()), (1, 1, 2, 64));
        assert!(validate_total_bytes(0).is_err() && validate_total_bytes(STUDIO_CHUNKED_UPLOAD_MAX_TOTAL_BYTES + 1).is_err());
        assert_eq!((expected_chunk_byte_length(STUDIO_CHUNK_SIZE_BYTES + 5, 2, 0).unwrap(), expected_chunk_byte_length(STUDIO_CHUNK_SIZE_BYTES + 5, 2, 1).unwrap()), (STUDIO_CHUNK_SIZE_BYTES, 5));
        assert!(expected_chunk_byte_length(STUDIO_CHUNK_SIZE_BYTES + 5, 2, 2).is_err() && expected_chunk_byte_length(STUDIO_CHUNK_SIZE_BYTES + 5, 3, 0).is_err());
    }

    #[test]
    fn enforces_computed_expiry_storage_ref_validation_and_redacted_dtos() {
        assert_eq!((effective_session_state("uploading", 1_000, 999), effective_session_state("uploading", 1_000, 1_000), effective_session_state("completed", 1_000, 9_999), effective_session_state("aborted", 1_000, 9_999), effective_session_state("unknown", 9_999, 1)), ("uploading", "expired", "completed", "aborted", "expired"));
        let digest = format!("sha256:{SAMPLE_HEX}");
        let session = SessionRow {
            id: "sess-1".into(), owner_user_id: "user-1".into(), file_name: "page.psd".into(), content_type: "application/octet-stream".into(),
            total_bytes: STUDIO_CHUNK_SIZE_BYTES + 10, chunk_size_bytes: STUDIO_CHUNK_SIZE_BYTES, total_chunks: 2,
            expected_sha256: Some(digest.clone()), state: "uploading".into(), expires_at_ms: 5_000,
        };
        let chunk = ChunkRow { chunk_index: 0, byte_length: STUDIO_CHUNK_SIZE_BYTES, sha256: SAMPLE_HEX.into(), provider_id: "cloudflare-r2".into() };
        let dto = build_session_dto(&session, &[chunk], 5_000);
        assert_eq!((dto.state.as_str(), dto.next_missing_chunk_index, dto.received_bytes, dto.percent), ("expired", Some(1), STUDIO_CHUNK_SIZE_BYTES, 99));
        let chunk_dto = PutChunkOutcome { session_id: "sess-1".into(), chunk_index: 0, byte_length: 10, sha256: SAMPLE_HEX.into(), already_received: false, received_chunks: 1, total_chunks: 2 };
        let complete_dto = CompleteSessionDto { session_id: "sess-1".into(), file_name: "page.psd".into(), content_type: "application/octet-stream".into(), digest: digest.clone(), byte_length: session.total_bytes };
        for payload in [serde_json::to_string(&dto).unwrap(), serde_json::to_string(&chunk_dto).unwrap(), serde_json::to_string(&complete_dto).unwrap()] {
            for leaked in ["providerId", "objectPath", "ownerUserId", "cloudflare-r2", "expectedSha256"] { assert!(!payload.contains(leaked), "leaked {leaked}"); }
        }
        let good_ref = StorageObjectRef {
            purpose: "source".into(), digest, contract_version: PRIVATE_OBJECT_STORAGE_CONTRACT_VERSION.into(),
            provider_id: "backblaze-b2".into(), object_path: format!("sha256/01/{SAMPLE_HEX}"), byte_length: session.total_bytes, content_type: session.content_type.clone(),
        };
        assert!(validate_storage_object_ref(&session, &good_ref).is_ok());
        let mut v1_ref = good_ref.clone(); v1_ref.contract_version = "toonspectrum.supabase-object-storage.v1".into();
        let mut bad_path = good_ref.clone(); bad_path.object_path = format!("sha256/02/{SAMPLE_HEX}");
        assert!(validate_storage_object_ref(&session, &v1_ref).is_err() && validate_storage_object_ref(&session, &bad_path).is_err());
        let mut mismatch = good_ref;
        let other_hex = "f".repeat(64);
        mismatch.digest = format!("sha256:{other_hex}"); mismatch.object_path = format!("sha256/ff/{other_hex}");
        assert!(matches!(validate_storage_object_ref(&session, &mismatch), Err(PgRwError::Conflict { code: Some(ref c), .. }) if c == "digest_mismatch"));
    }
}
