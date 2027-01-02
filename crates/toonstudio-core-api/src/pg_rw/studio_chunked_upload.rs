#![forbid(unsafe_code)]
//! `studio-chunked-upload` PostgreSQL 17 직접 읽기/쓰기 모듈 (`0139`/`0024`/`0048` 정본, 자동 DDL 금지).
//! - 읽기 경로(`with_query_client`)는 순수 `SELECT`만 실행한다(`FOR SHARE`/`FOR UPDATE` 금지).
//! - 만료된 `uploading` 세션은 조회 시 `"expired"`로 계산해 반환하며 읽기 트랜잭션에서 `UPDATE`하지 않는다.
//! - 객체 저장소 HTTP 호출은 DB 트랜잭션 바깥에서 수행하는 분할 단계(prepare -> I/O -> record/finalize)다.
//! - `creator_asset_storage_object` 쓰기는 제한된 7열 ACL과 `v2` 계약만 허용한다.

use std::collections::{BTreeMap, BTreeSet};
use deadpool_postgres::Transaction;
use serde::{Deserialize, Serialize};
use tokio_postgres::Row;
use super::membership_wallet::{decode_err, map_pg_error, require_admin_mutation_tx};
use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};

#[path = "studio_chunked_upload_validation.rs"]
mod validation;

pub use self::validation::{
    derive_object_path, derive_object_path_from_digest, effective_session_state,
    expected_chunk_byte_length, is_valid_content_type, is_valid_contract_version,
    is_valid_prefixed_sha256, is_valid_provider_id, is_valid_raw_sha256, validate_file_name,
    validate_total_bytes,
};
use self::validation::{
    build_session_dto, ensure_complete_chunks, ensure_owned, ensure_uploading, to_chunk_outcome,
    ttl_expiry_iso, validate_chunk_index_and_size, validate_create_input, validate_owner_user_id,
    validate_provider_param, validate_raw_sha256_param, validate_session_id,
    validate_storage_object_ref,
};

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
#[path = "studio_chunked_upload_tests.rs"]
mod tests;
