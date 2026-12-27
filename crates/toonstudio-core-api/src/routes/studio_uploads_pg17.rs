#![forbid(unsafe_code)]
//! `studio-chunked-upload` PG 17 직접 R/W 라우트 핸들러 (`studio_uploads::pg17`).
//! - 객체 저장소(`derived` 임시 청크 · `source` 최종 객체)는 `CaptureStorageBackend`를 사용한다.
//! - 저장소 미구성 또는 I/O·검증 실패 시 로컬 메모리·디스크 폴백 없이 `503` (`studio_chunked_upload_storage_unavailable`)로 fail-closed 한다.
//! - DB 트랜잭션 바깥에서 청크 업로드·다운로드·조립·고아 청크 정리를 수행한다.

use serde::Deserialize;
use serde_json::{json, Value};

use super::{
    require_upload_user, DOMAIN_NAME, STUDIO_CHUNKED_UPLOAD_MAX_CHUNKS,
    STUDIO_CHUNKED_UPLOAD_MAX_TOTAL_BYTES, STUDIO_CHUNK_SIZE_BYTES,
};
use crate::crypto::{sha256_hex, unix_timestamp_ms};
use crate::http_types::{extract_multipart_chunk, HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::{studio_chunked_upload as pg_cu, PgRwError, PgRwPool};
use crate::routes::admin_production_changes::capture_storage::CaptureStorageBackend;
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

const PRIVATE_NO_STORE: &str = "private, no-store, max-age=0";
const MAX_CREATE_SESSION_JSON_BYTES: usize = 16 * 1024;
const STORAGE_UNAVAILABLE_CODE: &str = "studio_chunked_upload_storage_unavailable";

#[derive(Debug, Clone, PartialEq, Eq)]
enum UploadRoute<'a> {
    CreateSession,
    GetSession(&'a str),
    PutChunk(&'a str, &'a str),
    CompleteSession(&'a str),
    AbortSession(&'a str),
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Pg17CreateUploadSessionBody {
    file_name: String,
    content_type: String,
    total_bytes: u64,
    #[serde(default)]
    expected_sha256: Option<String>,
}

fn is_creator_uploads_prefix(api: &str, creator: &str, uploads: &str) -> bool {
    api.eq_ignore_ascii_case("api")
        && creator.eq_ignore_ascii_case("creator")
        && uploads.eq_ignore_ascii_case("uploads")
}

fn parse_upload_route<'a>(method: &HttpMethod, path: &'a str) -> Option<UploadRoute<'a>> {
    let segs: Vec<&'a str> = path.split('/').filter(|s| !s.is_empty()).collect();
    match (method, segs.as_slice()) {
        (HttpMethod::Post, [api, creator, uploads])
            if is_creator_uploads_prefix(api, creator, uploads) =>
        {
            Some(UploadRoute::CreateSession)
        }
        (HttpMethod::Get, [api, creator, uploads, session_id])
            if is_creator_uploads_prefix(api, creator, uploads) =>
        {
            Some(UploadRoute::GetSession(session_id))
        }
        (HttpMethod::Put, [api, creator, uploads, session_id, chunks, index_str])
            if is_creator_uploads_prefix(api, creator, uploads)
                && chunks.eq_ignore_ascii_case("chunks") =>
        {
            Some(UploadRoute::PutChunk(session_id, index_str))
        }
        (HttpMethod::Post, [api, creator, uploads, session_id, complete])
            if is_creator_uploads_prefix(api, creator, uploads)
                && complete.eq_ignore_ascii_case("complete") =>
        {
            Some(UploadRoute::CompleteSession(session_id))
        }
        (HttpMethod::Delete, [api, creator, uploads, session_id])
            if is_creator_uploads_prefix(api, creator, uploads) =>
        {
            Some(UploadRoute::AbortSession(session_id))
        }
        _ => None,
    }
}

pub fn is_admin_purge_path(path: &str) -> bool {
    let segs: Vec<&str> = path.split('/').filter(|s| !s.is_empty()).collect();
    matches!(
        segs.as_slice(),
        [api, admin, group, action]
            if api.eq_ignore_ascii_case("api")
                && admin.eq_ignore_ascii_case("admin")
                && group.eq_ignore_ascii_case("chunked-uploads")
                && action.eq_ignore_ascii_case("purge-expired")
    )
}

fn with_no_store(mut res: HttpResponse) -> HttpResponse {
    res.set_static_header("Cache-Control", PRIVATE_NO_STORE);
    res
}

fn with_no_store_err(mut err: ApiError) -> ApiError {
    err.headers
        .retain(|(k, _)| !k.eq_ignore_ascii_case("cache-control"));
    err.headers
        .push(("Cache-Control".into(), PRIVATE_NO_STORE.into()));
    err
}

fn storage_unavailable_503(message: &str) -> ApiError {
    with_no_store_err(ApiError::new(
        503,
        json!({
            "statusCode": 503,
            "error": "Service Unavailable",
            "code": STORAGE_UNAVAILABLE_CODE,
            "message": message,
        }),
    ))
}

fn map_pg_rw_err(err: PgRwError) -> ApiError {
    let mapped = match err {
        PgRwError::Unauthorized(m) => ApiError::unauthorized(None, &m),
        PgRwError::Forbidden(m) => ApiError::forbidden(&m),
        PgRwError::NotFound(m) => ApiError::not_found(&m),
        PgRwError::BadRequest(m) => ApiError::bad_request(&m),
        PgRwError::Conflict {
            code,
            message,
            details,
        } => ApiError::conflict(
            code.as_deref().unwrap_or("studio_chunked_upload_conflict"),
            &message,
            details,
        ),
        PgRwError::RateLimited(m) => ApiError::new(
            429,
            json!({ "statusCode": 429, "error": "Too Many Requests", "message": m }),
        ),
        PgRwError::Unavailable(_) | PgRwError::InvalidConfig(_) => {
            database_unavailable_503(DOMAIN_NAME)
        }
    };
    with_no_store_err(mapped)
}

fn parse_chunk_index(index_str: &str) -> Result<u32, ApiError> {
    if index_str.is_empty() || !index_str.bytes().all(|b| b.is_ascii_digit()) {
        return Err(ApiError::bad_request("청크 번호가 올바르지 않아요."));
    }
    index_str
        .parse::<u32>()
        .ok()
        .filter(|&i| i < STUDIO_CHUNKED_UPLOAD_MAX_CHUNKS)
        .ok_or_else(|| ApiError::bad_request("청크 번호가 올바르지 않아요."))
}

fn parse_chunk_sha256_header(req: &HttpRequest) -> Result<Option<&str>, ApiError> {
    let mut found: Option<&str> = None;
    for (k, v) in &req.headers {
        if k.eq_ignore_ascii_case("x-chunk-sha256") {
            if found.is_some() {
                return Err(ApiError::bad_request("청크 해시 형식이 올바르지 않아요."));
            }
            found = Some(v.as_str());
        }
    }
    match found {
        Some(raw) if !pg_cu::is_valid_raw_sha256(raw) => {
            Err(ApiError::bad_request("청크 해시 형식이 올바르지 않아요."))
        }
        other => Ok(other),
    }
}

fn extract_chunk_bytes(req: &HttpRequest, chunk_index: u32) -> Result<bytes::Bytes, ApiError> {
    let mut ct_opt: Option<&str> = None;
    for (k, v) in &req.headers {
        if k.eq_ignore_ascii_case("content-type") {
            if ct_opt.is_some() {
                return Err(ApiError::bad_request("Content-Type 형식이 올바르지 않아요."));
            }
            ct_opt = Some(v.as_str());
        }
    }
    let chunk_bytes = match ct_opt {
        Some(ct)
            if ct
                .trim_start()
                .to_ascii_lowercase()
                .starts_with("multipart/form-data") =>
        {
            extract_multipart_chunk(ct, &req.body)
                .ok_or_else(|| ApiError::bad_request("청크 파일을 보내주세요."))?
        }
        _ => req.body.clone(),
    };
    if chunk_bytes.is_empty() {
        return Err(ApiError::bad_request("청크 파일을 보내주세요."));
    }
    let byte_len = u64::try_from(chunk_bytes.len())
        .map_err(|_| ApiError::bad_request(&format!("청크 {chunk_index}번 크기가 올바르지 않아요.")))?;
    if byte_len > STUDIO_CHUNK_SIZE_BYTES {
        return Err(ApiError::bad_request(&format!(
            "청크 {chunk_index}번 크기가 올바르지 않아요."
        )));
    }
    Ok(chunk_bytes)
}

fn json_field<'a>(obj: &'a serde_json::Map<String, Value>, key: &str) -> &'a str {
    obj.get(key).and_then(Value::as_str).unwrap_or("")
}

fn build_control_json(session_id: &str, operation_id: String, purpose: &str) -> String {
    json!({
        "documentId": format!("chunked-upload-{session_id}"),
        "operationId": operation_id,
        "labels": { "purpose": purpose },
    })
    .to_string()
}

fn parse_uploaded_object_ref(
    reference: &Value,
    expected_purpose: &str,
    expected_provider: &str,
    expected_raw_sha256: &str,
    expected_byte_length: u64,
    expected_content_type: &str,
) -> Result<pg_cu::StorageObjectRef, ApiError> {
    let unavailable =
        || storage_unavailable_503("저장소 응답을 검증하지 못했어요. 잠시 뒤 다시 시도하세요.");
    let obj = reference.as_object().ok_or_else(unavailable)?;
    let (contract_version, provider_id, purpose) = (
        json_field(obj, "contractVersion"),
        json_field(obj, "providerId"),
        json_field(obj, "purpose"),
    );
    let (digest, object_path, content_type) = (
        json_field(obj, "digest"),
        json_field(obj, "objectPath"),
        json_field(obj, "contentType"),
    );
    let byte_length = obj.get("byteLength").and_then(Value::as_u64).unwrap_or(0);
    let expected_digest = format!("sha256:{expected_raw_sha256}");
    let expected_path = pg_cu::derive_object_path(expected_raw_sha256).map_err(|_| unavailable())?;
    if contract_version != pg_cu::PRIVATE_OBJECT_STORAGE_CONTRACT_VERSION
        || !pg_cu::is_valid_provider_id(provider_id)
        || provider_id != expected_provider
        || purpose != expected_purpose
        || digest != expected_digest.as_str()
        || object_path != expected_path.as_str()
        || byte_length != expected_byte_length
        || content_type != expected_content_type
    {
        return Err(unavailable());
    }
    Ok(pg_cu::StorageObjectRef {
        purpose: purpose.to_string(),
        digest: digest.to_string(),
        contract_version: contract_version.to_string(),
        provider_id: provider_id.to_string(),
        object_path: object_path.to_string(),
        byte_length,
        content_type: content_type.to_string(),
    })
}

fn build_orphan_chunk_delete_ref(chunk: &pg_cu::OrphanedChunkRef) -> Option<Value> {
    if !pg_cu::is_valid_provider_id(&chunk.provider_id)
        || !pg_cu::is_valid_raw_sha256(&chunk.sha256)
        || chunk.byte_length == 0
        || chunk.byte_length > STUDIO_CHUNK_SIZE_BYTES
    {
        return None;
    }
    let object_path = pg_cu::derive_object_path(&chunk.sha256).ok()?;
    Some(json!({
        "contractVersion": pg_cu::PRIVATE_OBJECT_STORAGE_CONTRACT_VERSION,
        "providerId": chunk.provider_id,
        "purpose": pg_cu::STUDIO_CHUNKED_UPLOAD_CHUNK_PURPOSE,
        "digest": format!("sha256:{}", chunk.sha256),
        "objectPath": object_path,
        "byteLength": chunk.byte_length,
    }))
}

/// TODO(safe-gc): 콘텐츠 주소 지정 청크를 즉시 `delete_object`로 지우면 동시 업로드 세션의
/// `upload_immutable_v2` → `record_put_chunk` 사이 객체를 파괴할 수 있다.
/// 물리 삭제는 유예 기간·활성 provider 확인을 거치는 오프라인 GC나 버킷 수명주기 정책으로 지연한다.
fn count_deferred_orphaned_chunks(orphaned: &[pg_cu::OrphanedChunkRef]) -> usize {
    orphaned
        .iter()
        .filter(|chunk| build_orphan_chunk_delete_ref(chunk).is_some())
        .count()
}

pub(super) fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
) -> Result<Option<HttpResponse>, ApiError> {
    let Some(route) = parse_upload_route(&req.method, &req.path) else {
        return Ok(None);
    };
    let Some(pool) = state.pg_rw.as_deref() else {
        return Err(with_no_store_err(database_unavailable_503(DOMAIN_NAME)));
    };
    // 인증 가드는 본문 파싱·multipart 추출·해시 계산보다 먼저 실행한다.
    let owner = require_upload_user(ctx).map_err(with_no_store_err)?;
    let res = match route {
        UploadRoute::CreateSession => create_session(req, owner, pool),
        UploadRoute::GetSession(session_id) => get_session(owner, session_id, pool),
        UploadRoute::PutChunk(session_id, index_str) => {
            put_chunk(req, owner, session_id, index_str, state, pool)
        }
        UploadRoute::CompleteSession(session_id) => complete_session(owner, session_id, state, pool),
        UploadRoute::AbortSession(session_id) => abort_session(owner, session_id, pool),
    };
    res.map(|r| Some(with_no_store(r)))
        .map_err(with_no_store_err)
}

pub(super) fn handle_admin_purge(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
) -> Result<Option<HttpResponse>, ApiError> {
    if req.method != HttpMethod::Post || !is_admin_purge_path(&req.path) {
        return Ok(None);
    }
    let Some(pool) = state.pg_rw.as_deref() else {
        return Err(with_no_store_err(database_unavailable_503(DOMAIN_NAME)));
    };
    let actor_id = require_upload_user(ctx).map_err(with_no_store_err)?;
    let outcome =
        pg_cu::purge_expired_sessions(pool, actor_id, unix_timestamp_ms()).map_err(map_pg_rw_err)?;
    let orphaned_count = count_deferred_orphaned_chunks(&outcome.orphaned_chunks);
    Ok(Some(with_no_store(HttpResponse::json(
        201,
        &json!({
            "purgedSessionIds": outcome.purged_session_ids,
            "purgedChunkCount": outcome.purged_chunk_count,
            "orphanedCount": orphaned_count,
        }),
    ))))
}

fn create_session(
    req: &HttpRequest,
    owner: &str,
    pool: &PgRwPool,
) -> Result<HttpResponse, ApiError> {
    if req.body.len() > MAX_CREATE_SESSION_JSON_BYTES {
        return Err(ApiError::bad_request(
            "업로드 세션 생성 본문 형식이 올바르지 않아요.",
        ));
    }
    let body: Pg17CreateUploadSessionBody = serde_json::from_slice(&req.body)
        .map_err(|_| ApiError::bad_request("업로드 세션 생성 본문 형식이 올바르지 않아요."))?;
    let input = pg_cu::CreateUploadSessionInput {
        file_name: body.file_name,
        content_type: body.content_type,
        total_bytes: body.total_bytes,
        expected_sha256: body.expected_sha256,
    };
    let dto = pg_cu::create_session(pool, owner, &input).map_err(map_pg_rw_err)?;
    Ok(HttpResponse::serializable_json(201, &dto))
}

fn get_session(owner: &str, session_id: &str, pool: &PgRwPool) -> Result<HttpResponse, ApiError> {
    let dto = pg_cu::get_session_for_owner(pool, owner, session_id, unix_timestamp_ms())
        .map_err(map_pg_rw_err)?;
    Ok(HttpResponse::serializable_json(200, &dto))
}

fn put_chunk(
    req: &HttpRequest,
    owner: &str,
    session_id: &str,
    index_str: &str,
    state: &CoreState,
    pool: &PgRwPool,
) -> Result<HttpResponse, ApiError> {
    let chunk_index = parse_chunk_index(index_str)?;
    let client_sha = parse_chunk_sha256_header(req)?;
    let chunk_bytes = extract_chunk_bytes(req, chunk_index)?;
    let byte_len = u64::try_from(chunk_bytes.len())
        .map_err(|_| ApiError::bad_request(&format!("청크 {chunk_index}번 크기가 올바르지 않아요.")))?;
    // 소유권·세션 상태·청크 번호·크기·중복 수신 여부를 무거운 SHA-256 계산보다 먼저 확인한다.
    let prepared = pg_cu::prepare_put_chunk(
        pool,
        owner,
        session_id,
        chunk_index,
        byte_len,
        client_sha,
        unix_timestamp_ms(),
    )
    .map_err(map_pg_rw_err)?;
    let (canonical_sid, content_type, expected_byte_length, expected_raw_sha256) = match prepared {
        pg_cu::PreparePutChunkOutcome::AlreadyReceived(outcome) => {
            if client_sha.is_some_and(|expected| expected != outcome.sha256.as_str()) {
                return Err(ApiError::bad_request(
                    "청크 해시가 일치하지 않아요. 해당 청크를 다시 보내주세요.",
                ));
            }
            return Ok(HttpResponse::serializable_json(200, &outcome));
        }
        pg_cu::PreparePutChunkOutcome::Ready {
            session_id,
            content_type,
            expected_byte_length,
            raw_sha256,
            ..
        } => (session_id, content_type, expected_byte_length, raw_sha256),
    };
    let actual_sha = sha256_hex(&chunk_bytes);
    if client_sha.is_some_and(|expected| expected != actual_sha.as_str()) {
        return Err(ApiError::bad_request(
            "청크 해시가 일치하지 않아요. 해당 청크를 다시 보내주세요.",
        ));
    }
    if byte_len != expected_byte_length
        || expected_raw_sha256
            .as_deref()
            .is_some_and(|expected| expected != actual_sha.as_str())
    {
        return Err(storage_unavailable_503(
            "청크 검증에 실패했어요. 해당 청크를 다시 보내주세요.",
        ));
    }
    let backend = CaptureStorageBackend::from_env().ok_or_else(|| {
        storage_unavailable_503("파일 저장소가 준비되지 않았어요. 잠시 뒤 다시 시도하세요.")
    })?;
    let derived_provider = backend
        .provider_id_for(pg_cu::STUDIO_CHUNKED_UPLOAD_CHUNK_PURPOSE)
        .ok_or_else(|| {
            storage_unavailable_503("파일 저장소가 준비되지 않았어요. 잠시 뒤 다시 시도하세요.")
        })?;
    let op_suffix = actual_sha.get(..12).unwrap_or(&actual_sha);
    let control = build_control_json(&canonical_sid, format!("chunk-{chunk_index}-{op_suffix}"), "chunk");
    let uploaded = backend
        .upload_immutable_v2(
            state,
            pg_cu::STUDIO_CHUNKED_UPLOAD_CHUNK_PURPOSE,
            &chunk_bytes,
            &content_type,
            &control,
        )
        .map_err(|_| storage_unavailable_503("청크를 저장소에 올리지 못했어요. 잠시 뒤 같은 청크를 다시 보내주세요."))?;
    let verified = parse_uploaded_object_ref(
        &uploaded,
        pg_cu::STUDIO_CHUNKED_UPLOAD_CHUNK_PURPOSE,
        derived_provider,
        &actual_sha,
        expected_byte_length,
        &content_type,
    )?;
    let outcome = pg_cu::record_put_chunk(
        pool,
        owner,
        &canonical_sid,
        chunk_index,
        expected_byte_length,
        &actual_sha,
        &verified.provider_id,
        unix_timestamp_ms(),
    )
    .map_err(map_pg_rw_err)?;
    Ok(HttpResponse::serializable_json(200, &outcome))
}

fn complete_session(
    owner: &str,
    session_id: &str,
    state: &CoreState,
    pool: &PgRwPool,
) -> Result<HttpResponse, ApiError> {
    let plan = pg_cu::prepare_complete(pool, owner, session_id, unix_timestamp_ms())
        .map_err(map_pg_rw_err)?;
    let total_len = usize::try_from(plan.total_bytes)
        .ok()
        .filter(|_| plan.total_bytes > 0 && plan.total_bytes <= STUDIO_CHUNKED_UPLOAD_MAX_TOTAL_BYTES)
        .ok_or_else(|| {
            storage_unavailable_503("조립한 파일 크기가 세션 기록과 달라요. 처음부터 다시 올려주세요.")
        })?;
    let backend = CaptureStorageBackend::from_env().ok_or_else(|| {
        storage_unavailable_503("파일 저장소가 준비되지 않았어요. 잠시 뒤 다시 시도하세요.")
    })?;
    let source_provider = backend
        .provider_id_for(pg_cu::STUDIO_CHUNKED_UPLOAD_FINAL_PURPOSE)
        .ok_or_else(|| {
            storage_unavailable_503("파일 저장소가 준비되지 않았어요. 잠시 뒤 다시 시도하세요.")
        })?;
    let mut assembled = Vec::new();
    assembled.try_reserve_exact(total_len).map_err(|_| {
        storage_unavailable_503("조립할 메모리를 확보하지 못했어요. 잠시 뒤 다시 시도하세요.")
    })?;
    let max_chunk_bytes = usize::try_from(STUDIO_CHUNK_SIZE_BYTES).map_err(|_| {
        storage_unavailable_503("저장소 설정을 확인하지 못했어요. 잠시 뒤 다시 시도하세요.")
    })?;
    for chunk in &plan.chunks {
        let chunk_len = usize::try_from(chunk.byte_length).map_err(|_| {
            storage_unavailable_503("저장된 청크 크기가 기록과 달라요. 해당 청크를 다시 올려주세요.")
        })?;
        let chunk_ref = json!({
            "contractVersion": pg_cu::PRIVATE_OBJECT_STORAGE_CONTRACT_VERSION,
            "providerId": chunk.provider_id,
            "purpose": pg_cu::STUDIO_CHUNKED_UPLOAD_CHUNK_PURPOSE,
            "digest": format!("sha256:{}", chunk.sha256),
            "objectPath": chunk.object_path,
            "byteLength": chunk.byte_length,
            "contentType": plan.content_type,
        });
        let bytes = backend
            .fetch_signed_object(
                state,
                &chunk_ref,
                &plan.content_type,
                chunk_len,
                &chunk.sha256,
                max_chunk_bytes,
            )
            .map_err(|_| {
                storage_unavailable_503("저장소에서 청크를 읽지 못했어요. 잠시 뒤 다시 시도하세요.")
            })?;
        assembled.extend_from_slice(&bytes);
    }
    let assembled_len = u64::try_from(assembled.len()).unwrap_or(u64::MAX);
    if assembled_len != plan.total_bytes {
        return Err(storage_unavailable_503(
            "조립한 파일 크기가 세션 기록과 달라요. 처음부터 다시 올려주세요.",
        ));
    }
    let final_hex = sha256_hex(&assembled);
    let final_digest = format!("sha256:{final_hex}");
    if let Some(expected) = plan
        .expected_sha256
        .as_deref()
        .filter(|&exp| exp != final_digest.as_str())
    {
        return Err(ApiError::conflict(
            "digest_mismatch",
            "조립한 파일 해시가 세션 생성 시 알린 해시와 달라요. 파일을 확인한 뒤 다시 올려주세요.",
            Some(json!({ "expectedSha256": expected, "actualSha256": final_digest })),
        ));
    }
    let op_suffix = final_hex.get(..16).unwrap_or(&final_hex);
    let control = build_control_json(&plan.session_id, format!("complete-{op_suffix}"), "source");
    let final_uploaded = backend
        .upload_immutable_v2(
            state,
            pg_cu::STUDIO_CHUNKED_UPLOAD_FINAL_PURPOSE,
            &assembled,
            &plan.content_type,
            &control,
        )
        .map_err(|_| storage_unavailable_503("최종 파일을 저장소에 올리지 못했어요. 잠시 뒤 다시 시도하세요."))?;
    let storage_ref = parse_uploaded_object_ref(
        &final_uploaded,
        pg_cu::STUDIO_CHUNKED_UPLOAD_FINAL_PURPOSE,
        source_provider,
        &final_hex,
        plan.total_bytes,
        &plan.content_type,
    )?;
    let outcome = pg_cu::finalize_complete(
        pool,
        owner,
        &plan.session_id,
        &storage_ref,
        unix_timestamp_ms(),
    )
    .map_err(map_pg_rw_err)?;
    // 동시 업로드 중인 콘텐츠 주소 지정 청크 보호를 위해 동기 delete_object는 호출하지 않는다.
    let _deferred_orphans = outcome.orphaned_chunks.len();
    Ok(HttpResponse::serializable_json(201, &outcome.response))
}

fn abort_session(
    owner: &str,
    session_id: &str,
    pool: &PgRwPool,
) -> Result<HttpResponse, ApiError> {
    let outcome = pg_cu::abort_session(pool, owner, session_id).map_err(map_pg_rw_err)?;
    // 동시 업로드 중인 콘텐츠 주소 지정 청크 보호를 위해 동기 delete_object는 호출하지 않는다.
    let _deferred_orphans = outcome.orphaned_chunks.len();
    Ok(HttpResponse::serializable_json(200, &outcome.session))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::aes_gcm::VerifiedSession;
    use crate::config::ServerConfig;
    use crate::storage::InMemoryStorage;
    use std::collections::HashMap;
    use std::sync::Arc;

    const VALID_HEX: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

    fn mk_req(
        method: HttpMethod,
        path: &str,
        headers: Vec<(String, String)>,
        body: &'static [u8],
    ) -> HttpRequest {
        HttpRequest {
            method,
            raw_target: path.into(),
            path: path.into(),
            normalized_lower_path: path.to_ascii_lowercase(),
            raw_query: String::new(),
            query: HashMap::new(),
            headers,
            body: bytes::Bytes::from_static(body),
        }
    }

    fn ctx_for(uid: Option<&str>) -> RequestContext {
        RequestContext {
            request_id: "req_test".into(),
            auth_user: uid.map(|u| VerifiedSession {
                user_id: u.into(),
                session_version: 1,
                expires_at_ms: u64::MAX,
            }),
            auth_source: None,
        }
    }

    fn assert_private_no_store(headers: &[(String, String)]) {
        assert!(headers
            .iter()
            .any(|(k, v)| k.eq_ignore_ascii_case("cache-control") && v == PRIVATE_NO_STORE));
    }

    #[test]
    fn route_matching_collapses_slashes_lowercases_keywords_and_preserves_session_id_case() {
        assert_eq!(parse_upload_route(&HttpMethod::Post, "/API//Creator///Uploads/"), Some(UploadRoute::CreateSession));
        assert_eq!(parse_upload_route(&HttpMethod::Get, "/api/creator/uploads//Sess-AbC123/"), Some(UploadRoute::GetSession("Sess-AbC123")));
        assert_eq!(parse_upload_route(&HttpMethod::Put, "/API/creator//uploads//Sess-AbC123//CHUNKS//7"), Some(UploadRoute::PutChunk("Sess-AbC123", "7")));
        assert_eq!(parse_upload_route(&HttpMethod::Post, "/api/creator/uploads/Sess-AbC123//COMPLETE"), Some(UploadRoute::CompleteSession("Sess-AbC123")));
        assert_eq!(parse_upload_route(&HttpMethod::Delete, "/api//creator/uploads/Sess-AbC123"), Some(UploadRoute::AbortSession("Sess-AbC123")));
        assert_eq!(parse_upload_route(&HttpMethod::Get, "/api/creator/uploads"), None);
        assert_eq!(parse_upload_route(&HttpMethod::Post, "/api/creator/uploads-other"), None);
        assert_eq!(parse_upload_route(&HttpMethod::Post, "/api/creator/uploads/a/b"), None);
        assert!(is_admin_purge_path("/API//Admin///Chunked-Uploads//Purge-Expired/"));
        assert!(!is_admin_purge_path("/api/admin/chunked-uploads/other"));
    }

    #[test]
    fn missing_pool_fails_closed_503_with_private_no_store_on_all_six_routes() {
        let state = CoreState::with_storage(ServerConfig::from_env_map(|_| None).unwrap(), Arc::new(InMemoryStorage::new()), "in-memory");
        for (method, path) in [
            (HttpMethod::Post, "/API//creator/uploads"),
            (HttpMethod::Get, "/api/creator/uploads/AbC"),
            (HttpMethod::Put, "/api/creator/uploads/AbC/CHUNKS/0"),
            (HttpMethod::Post, "/api/creator/uploads/AbC/COMPLETE"),
            (HttpMethod::Delete, "/api/creator/uploads/AbC"),
        ] {
            let err = handle(&mk_req(method, path, vec![], b""), &ctx_for(Some("u1")), &state).err().expect("503 when pg_rw is None");
            assert_eq!(err.status, 503);
            assert_private_no_store(&err.headers);
            assert_eq!(err.body["capability"], json!(DOMAIN_NAME));
        }
        let purge_err = handle_admin_purge(&mk_req(HttpMethod::Post, "/API//admin/chunked-uploads//PURGE-EXPIRED", vec![], b""), &ctx_for(Some("admin-1")), &state).err().expect("503 on purge when pg_rw is None");
        assert_eq!(purge_err.status, 503);
        assert_private_no_store(&purge_err.headers);
        assert!(handle(&mk_req(HttpMethod::Get, "/api/creator/uploads-other", vec![], b""), &ctx_for(Some("u1")), &state).unwrap().is_none());
    }

    #[test]
    fn validates_chunk_index_strict_sha256_header_and_multipart_body() {
        assert_eq!((parse_chunk_index("0").unwrap(), parse_chunk_index("63").unwrap()), (0, 63));
        for bad in ["", "-1", "+0", " 0", "64", "abc", "0x1"] { assert!(parse_chunk_index(bad).is_err(), "{bad}"); }
        let hdr_req = |h| mk_req(HttpMethod::Put, "/api/creator/uploads/s1/chunks/0", h, b"abc");
        assert_eq!(parse_chunk_sha256_header(&hdr_req(vec![("X-Chunk-Sha256".into(), VALID_HEX.into())])).unwrap(), Some(VALID_HEX));
        for bad in [VALID_HEX.to_ascii_uppercase(), format!("sha256:{VALID_HEX}"), String::new(), VALID_HEX[..63].to_string()] {
            assert_eq!(parse_chunk_sha256_header(&hdr_req(vec![("x-chunk-sha256".into(), bad.clone())])).expect_err("bad sha256").status, 400, "{bad}");
        }
        assert_eq!(parse_chunk_sha256_header(&hdr_req(vec![("x-chunk-sha256".into(), VALID_HEX.into()), ("X-Chunk-Sha256".into(), VALID_HEX.into())])).expect_err("dup sha256").status, 400);
        assert_eq!(extract_chunk_bytes(&mk_req(HttpMethod::Put, "/api/creator/uploads/s1/chunks/0", vec![], b""), 0).expect_err("empty").status, 400);
        let multipart = b"--b1\r\nContent-Disposition: form-data; name=\"chunk\"; filename=\"a.bin\"\r\n\r\nxyz\r\n--b1--\r\n";
        let extracted = extract_chunk_bytes(&mk_req(HttpMethod::Put, "/api/creator/uploads/s1/chunks/0", vec![("Content-Type".into(), "multipart/form-data; boundary=b1".into())], multipart), 0).unwrap();
        assert_eq!(extracted.as_ref(), b"xyz");
    }

    #[test]
    fn validates_object_ref_contract_and_redacts_internal_errors() {
        let good = json!({
            "contractVersion": pg_cu::PRIVATE_OBJECT_STORAGE_CONTRACT_VERSION,
            "providerId": "cloudflare-r2", "purpose": "derived",
            "digest": format!("sha256:{VALID_HEX}"), "objectPath": format!("sha256/01/{VALID_HEX}"),
            "byteLength": 12, "contentType": "application/octet-stream",
        });
        assert!(parse_uploaded_object_ref(&good, "derived", "cloudflare-r2", VALID_HEX, 12, "application/octet-stream").is_ok());
        for (field, bad_val) in [
            ("contractVersion", json!("toonspectrum.supabase-object-storage.v1")),
            ("providerId", json!("backblaze-b2")),
            ("purpose", json!("source")),
            ("objectPath", json!(format!("sha256/02/{VALID_HEX}"))),
            ("byteLength", json!(13)),
            ("contentType", json!("image/png")),
        ] {
            let mut mutated = good.clone();
            mutated[field] = bad_val;
            let err = parse_uploaded_object_ref(&mutated, "derived", "cloudflare-r2", VALID_HEX, 12, "application/octet-stream").expect_err("reject tampered ref");
            assert_eq!((err.status, err.body["code"].as_str()), (503, Some(STORAGE_UNAVAILABLE_CODE)), "{field}");
            assert_private_no_store(&err.headers);
        }
        let mapped = map_pg_rw_err(PgRwError::Unavailable("postgres://user:secret@host/db SQLSTATE 42P01".into()));
        assert_eq!(mapped.status, 503);
        assert_private_no_store(&mapped.headers);
        let text = mapped.body.to_string();
        for leaked in ["secret", "postgres://", "SQLSTATE", "42P01", "providerId", "objectPath"] { assert!(!text.contains(leaked), "leaked {leaked}"); }
        let conflict = map_pg_rw_err(PgRwError::Conflict { code: Some("chunks_missing".into()), message: "누락".into(), details: Some(json!({ "missingChunkIndexes": [1] })) });
        assert_eq!((conflict.status, conflict.body["code"].as_str()), (409, Some("chunks_missing")));
        assert_private_no_store(&conflict.headers);
    }

    #[test]
    fn orphan_delete_ref_uses_real_db_byte_length_and_rejects_invalid_rows() {
        let valid = pg_cu::OrphanedChunkRef { provider_id: "cloudflare-r2".into(), sha256: VALID_HEX.into(), byte_length: 4_096 };
        let built = build_orphan_chunk_delete_ref(&valid).expect("valid orphan ref");
        assert_eq!(built["byteLength"], json!(4_096));
        assert_eq!(built["objectPath"], json!(format!("sha256/01/{VALID_HEX}")));
        let invalid = [
            pg_cu::OrphanedChunkRef { byte_length: 0, ..valid.clone() },
            pg_cu::OrphanedChunkRef { byte_length: STUDIO_CHUNK_SIZE_BYTES + 1, ..valid.clone() },
            pg_cu::OrphanedChunkRef { provider_id: "s3".into(), ..valid.clone() },
            pg_cu::OrphanedChunkRef { sha256: "bad".into(), ..valid.clone() },
        ];
        let all: Vec<_> = std::iter::once(valid).chain(invalid).collect();
        assert_eq!(count_deferred_orphaned_chunks(&all), 1);
    }
}
