#![forbid(unsafe_code)]
//! `studio-chunked-upload` 순수 입력 검증·상태 계산·DTO 변환 보조 모듈.

use std::collections::BTreeSet;
use serde_json::json;

use super::{
    conflict_msg, invalid_hash_err, invalid_idx_err, invalid_ref_err, metadata_err, ChunkRow,
    CreateUploadSessionInput, PutChunkOutcome, SessionRow, StorageObjectRef, UploadSessionDto,
    ALLOWED_STORAGE_PROVIDERS, MAX_CONTENT_TYPE_LEN, MAX_FILE_NAME_CHARS, MAX_SESSION_ID_CHARS,
    MIN_CONTENT_TYPE_LEN, PRIVATE_OBJECT_STORAGE_CONTRACT_VERSION,
    STUDIO_CHUNKED_UPLOAD_FINAL_PURPOSE, STUDIO_CHUNKED_UPLOAD_MAX_CHUNKS,
    STUDIO_CHUNKED_UPLOAD_MAX_TOTAL_BYTES, STUDIO_CHUNKED_UPLOAD_TTL_MS, STUDIO_CHUNK_SIZE_BYTES,
};
use crate::crypto::format_iso8601_utc;
use crate::pg_rw::PgRwError;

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

pub(super) fn validate_owner_user_id(raw: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || raw.contains('\0') || trimmed.chars().any(char::is_control) {
        return Err(PgRwError::Forbidden("로그인이 필요해요.".into()));
    }
    Ok(trimmed.to_string())
}

pub(super) fn validate_session_id(raw: &str) -> Result<String, PgRwError> {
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

pub(super) fn validate_chunk_index_and_size(session: &SessionRow, chunk_index: u32, byte_length: u64) -> Result<u64, PgRwError> {
    if session.chunk_size_bytes != STUDIO_CHUNK_SIZE_BYTES { return Err(metadata_err()); }
    let expected = expected_chunk_byte_length(session.total_bytes, session.total_chunks, chunk_index)?;
    if byte_length != expected {
        return Err(PgRwError::BadRequest(format!("청크 {chunk_index}번 크기가 올바르지 않아요. {expected}바이트여야 해요.")));
    }
    Ok(expected)
}

pub(super) fn validate_raw_sha256_param(raw_sha256: &str) -> Result<String, PgRwError> {
    if !is_valid_raw_sha256(raw_sha256) { return Err(invalid_hash_err()); }
    Ok(raw_sha256.to_string())
}

pub(super) fn validate_provider_param(provider_id: &str) -> Result<String, PgRwError> {
    if !is_valid_provider_id(provider_id) { return Err(invalid_ref_err()); }
    Ok(provider_id.to_string())
}

pub(super) fn validate_create_input(input: &CreateUploadSessionInput) -> Result<(CreateUploadSessionInput, u32), PgRwError> {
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

pub(super) fn validate_storage_object_ref(session: &SessionRow, storage_ref: &StorageObjectRef) -> Result<(), PgRwError> {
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

pub(super) fn ensure_owned(session: &SessionRow, owner_user_id: &str) -> Result<(), PgRwError> {
    if session.owner_user_id != owner_user_id {
        return Err(PgRwError::Forbidden("본인의 업로드 세션만 이용할 수 있어요.".into()));
    }
    Ok(())
}

pub(super) fn ensure_uploading(session: &SessionRow, now_ms: u64) -> Result<(), PgRwError> {
    match effective_session_state(&session.state, session.expires_at_ms, now_ms) {
        "uploading" => Ok(()),
        "expired" => Err(conflict_msg("업로드 세션이 만료됐어요. 새로 만들어 다시 올려주세요.")),
        _ => Err(conflict_msg("이미 완료·중단된 업로드 세션이에요. 새로 만들어 다시 올려주세요.")),
    }
}

pub(super) fn ensure_complete_chunks(session: &SessionRow, chunks: &[ChunkRow]) -> Result<(), PgRwError> {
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

pub(super) fn build_session_dto(session: &SessionRow, chunks: &[ChunkRow], now_ms: u64) -> UploadSessionDto {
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

pub(super) fn to_chunk_outcome(session: &SessionRow, chunk: &ChunkRow, already_received: bool, count: usize) -> PutChunkOutcome {
    PutChunkOutcome {
        session_id: session.id.clone(), chunk_index: chunk.chunk_index, byte_length: chunk.byte_length,
        sha256: chunk.sha256.clone(), already_received,
        received_chunks: u32::try_from(count).unwrap_or(session.total_chunks), total_chunks: session.total_chunks,
    }
}

pub(super) fn ttl_expiry_iso(now_ms: u64) -> Result<(String, String), PgRwError> {
    let expires_ms = now_ms.checked_add(STUDIO_CHUNKED_UPLOAD_TTL_MS).ok_or_else(metadata_err)?;
    Ok((format_iso8601_utc(now_ms), format_iso8601_utc(expires_ms)))
}
