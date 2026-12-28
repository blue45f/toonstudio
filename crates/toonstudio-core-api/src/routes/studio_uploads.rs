#![forbid(unsafe_code)]
//! `studio-chunked-upload` 모듈 핸들러 (`/api/creator/uploads/*`, `/api/admin/chunked-uploads/purge-expired`).

#[path = "studio_uploads_pg17.rs"]
mod pg17;

pub use pg17::is_admin_purge_path;

use serde::Deserialize;
use serde_json::{json, Value};

use crate::crypto::{format_iso8601_utc, random_uuid_v4, sha256_hex, unix_timestamp_ms};
use crate::http_types::{extract_multipart_chunk, HttpMethod, HttpRequest, HttpResponse};
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};
use crate::storage::CoreStorage;
use crate::storage_types::{StorageError, UploadSessionRecord};

const DOMAIN_NAME: &str = "studio-chunked-upload";
pub const ADMIN_PURGE_EXPIRED_PATH: &str = "/api/admin/chunked-uploads/purge-expired";
pub const STUDIO_CHUNK_SIZE_BYTES: u64 = 8 * 1024 * 1024;
pub const STUDIO_CHUNKED_UPLOAD_MAX_TOTAL_BYTES: u64 = 512 * 1024 * 1024;
pub const STUDIO_CHUNKED_UPLOAD_MAX_CHUNKS: u32 = 64;
pub const STUDIO_CHUNKED_UPLOAD_TTL_MS: u64 = 24 * 60 * 60 * 1_000;

pub fn handle_with_state(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
) -> Result<Option<HttpResponse>, ApiError> {
    if state.config.is_pg17_domain_enabled(DOMAIN_NAME) {
        return pg17::handle(req, ctx, state);
    }
    handle(req, ctx, state.storage.as_ref())
}

pub fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
) -> Result<Option<HttpResponse>, ApiError> {
    if !req.path.starts_with("/api/creator/uploads") {
        return Ok(None);
    }
    let sub = req.path.trim_start_matches("/api/creator/uploads");
    let segs: Vec<&str> = sub.split('/').filter(|s| !s.is_empty()).collect();
    let owner = require_upload_user(ctx)?;

    match (&req.method, segs.as_slice()) {
        (HttpMethod::Post, []) => create_session(req, owner, storage).map(Some),
        (HttpMethod::Get, [session_id]) => get_session(owner, session_id, storage).map(Some),
        (HttpMethod::Put, [session_id, "chunks", index_str]) => {
            put_chunk(req, owner, session_id, index_str, storage).map(Some)
        }
        (HttpMethod::Post, [session_id, "complete"]) => {
            complete_session(owner, session_id, storage).map(Some)
        }
        (HttpMethod::Delete, [session_id]) => abort_session(owner, session_id, storage).map(Some),
        _ => Ok(None),
    }
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateUploadSessionBody {
    file_name: String,
    content_type: String,
    total_bytes: u64,
    #[serde(default)]
    expected_sha256: Option<String>,
}

fn require_upload_user(ctx: &RequestContext) -> Result<&str, ApiError> {
    ctx.auth_user
        .as_ref()
        .map(|u| u.user_id.as_str())
        .ok_or_else(|| ApiError::forbidden("로그인이 필요해요."))
}

fn is_valid_content_type(ct: &str) -> bool {
    if ct.len() < 3 || ct.len() > 160 {
        return false;
    }
    let Some((top, sub)) = ct.split_once('/') else {
        return false;
    };
    !top.is_empty() && !sub.is_empty() && !sub.contains('/') && !ct.chars().any(char::is_whitespace)
}

fn is_valid_sha256_prefixed(val: &str) -> bool {
    let Some(hex) = val.strip_prefix("sha256:") else {
        return false;
    };
    hex.len() == 64 && hex.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

fn map_upload_err(err: StorageError) -> ApiError {
    match err {
        StorageError::NotFound(m) => ApiError::not_found(&m),
        StorageError::Forbidden(m) => ApiError::forbidden(&m),
        StorageError::Conflict {
            code,
            message,
            details,
        } => ApiError::conflict(&code, &message, details),
        StorageError::BadRequest(m) => ApiError::bad_request(&m),
        other => ApiError::new(
            503,
            json!({ "error": "Service Unavailable", "message": other.to_string() }),
        ),
    }
}

fn format_session_response(
    s: &UploadSessionRecord,
    received_indexes: &[u32],
    received_bytes: u64,
) -> Value {
    let next_missing = (0..s.total_chunks).find(|idx| !received_indexes.contains(idx));
    let percent = (received_bytes * 100)
        .checked_div(s.total_bytes)
        .unwrap_or(0);
    json!({
        "sessionId": s.id,
        "fileName": s.file_name,
        "contentType": s.content_type,
        "totalBytes": s.total_bytes,
        "chunkSizeBytes": s.chunk_size_bytes,
        "totalChunks": s.total_chunks,
        "receivedChunkIndexes": received_indexes,
        "receivedBytes": received_bytes,
        "percent": percent,
        "nextMissingChunkIndex": next_missing,
        "state": s.state,
        "expiresAt": format_iso8601_utc(s.expires_at_ms),
    })
}
fn create_session(
    req: &HttpRequest,
    owner: &str,
    storage: &dyn CoreStorage,
) -> Result<HttpResponse, ApiError> {
    let body: CreateUploadSessionBody = serde_json::from_slice(&req.body)
        .map_err(|_| ApiError::bad_request("업로드 세션 생성 본문 형식이 올바르지 않아요."))?;
    let file_name = body.file_name.trim().to_string();
    if file_name.is_empty() || file_name.len() > 255 {
        return Err(ApiError::bad_request("파일 이름이 올바르지 않아요."));
    }
    if !is_valid_content_type(&body.content_type) {
        return Err(ApiError::bad_request(
            "Content-Type 형식이 올바르지 않아요.",
        ));
    }
    if body.total_bytes == 0 || body.total_bytes > STUDIO_CHUNKED_UPLOAD_MAX_TOTAL_BYTES {
        return Err(ApiError::bad_request(
            "이어 올리기는 1바이트 이상 512MB까지 지원해요.",
        ));
    }
    if let Some(ref exp) = body.expected_sha256 {
        if !is_valid_sha256_prefixed(exp) {
            return Err(ApiError::bad_request(
                "expectedSha256 형식이 올바르지 않아요.",
            ));
        }
    }
    let total_chunks = body.total_bytes.div_ceil(STUDIO_CHUNK_SIZE_BYTES) as u32;
    if total_chunks > STUDIO_CHUNKED_UPLOAD_MAX_CHUNKS {
        return Err(ApiError::bad_request("청크 수가 상한을 넘었어요."));
    }
    let now = unix_timestamp_ms();
    let sess = storage
        .create_upload_session(UploadSessionRecord {
            id: random_uuid_v4(),
            owner_user_id: owner.to_string(),
            file_name,
            content_type: body.content_type,
            total_bytes: body.total_bytes,
            chunk_size_bytes: STUDIO_CHUNK_SIZE_BYTES,
            total_chunks,
            expected_sha256: body.expected_sha256,
            state: "uploading".to_string(),
            expires_at_ms: now + STUDIO_CHUNKED_UPLOAD_TTL_MS,
        })
        .map_err(map_upload_err)?;
    Ok(HttpResponse::json(
        201,
        &format_session_response(&sess, &[], 0),
    ))
}

fn get_session(
    owner: &str,
    session_id: &str,
    storage: &dyn CoreStorage,
) -> Result<HttpResponse, ApiError> {
    let (sess, indexes, bytes) = storage
        .get_upload_session(owner, session_id, unix_timestamp_ms())
        .map_err(map_upload_err)?;
    Ok(HttpResponse::json(
        200,
        &format_session_response(&sess, &indexes, bytes),
    ))
}
fn put_chunk(
    req: &HttpRequest,
    owner: &str,
    session_id: &str,
    index_str: &str,
    storage: &dyn CoreStorage,
) -> Result<HttpResponse, ApiError> {
    let chunk_index: u32 = index_str
        .parse()
        .ok()
        .filter(|&i| i < STUDIO_CHUNKED_UPLOAD_MAX_CHUNKS)
        .ok_or_else(|| ApiError::bad_request("청크 번호가 올바르지 않아요."))?;

    let chunk_bytes = if let Some(ct) = req.single_header("content-type") {
        if ct.to_ascii_lowercase().starts_with("multipart/form-data") {
            extract_multipart_chunk(ct, &req.body)
                .ok_or_else(|| ApiError::bad_request("청크 파일을 보내주세요."))?
        } else {
            req.body.clone()
        }
    } else {
        req.body.clone()
    };
    if chunk_bytes.is_empty() {
        return Err(ApiError::bad_request("청크 파일을 보내주세요."));
    }
    let actual_sha = sha256_hex(&chunk_bytes);
    if let Some(client_sha) = req.single_header("x-chunk-sha256") {
        if !client_sha.eq_ignore_ascii_case(&actual_sha) {
            return Err(ApiError::bad_request(
                "청크 해시가 일치하지 않아요. 해당 청크를 다시 보내주세요.",
            ));
        }
    }
    let byte_len = chunk_bytes.len();
    let (already_received, received_chunks, total_chunks, sha256) = storage
        .put_upload_chunk(
            owner,
            session_id,
            chunk_index,
            chunk_bytes,
            unix_timestamp_ms(),
            STUDIO_CHUNKED_UPLOAD_TTL_MS,
        )
        .map_err(map_upload_err)?;
    Ok(HttpResponse::json(
        200,
        &json!({
            "sessionId": session_id,
            "chunkIndex": chunk_index,
            "byteLength": byte_len,
            "sha256": sha256,
            "alreadyReceived": already_received,
            "receivedChunks": received_chunks,
            "totalChunks": total_chunks,
        }),
    ))
}

fn complete_session(
    owner: &str,
    session_id: &str,
    storage: &dyn CoreStorage,
) -> Result<HttpResponse, ApiError> {
    let out = storage
        .complete_upload_session(owner, session_id, unix_timestamp_ms())
        .map_err(map_upload_err)?;
    Ok(HttpResponse::json(200, &out))
}

fn abort_session(
    owner: &str,
    session_id: &str,
    storage: &dyn CoreStorage,
) -> Result<HttpResponse, ApiError> {
    let (sess, indexes, bytes) = storage
        .abort_upload_session(owner, session_id)
        .map_err(map_upload_err)?;
    Ok(HttpResponse::json(
        200,
        &format_session_response(&sess, &indexes, bytes),
    ))
}

pub(super) fn handle_admin_purge(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
) -> Result<Option<HttpResponse>, ApiError> {
    if state.config.is_pg17_domain_enabled(DOMAIN_NAME) {
        return pg17::handle_admin_purge(req, ctx, state);
    }
    if req.method != HttpMethod::Post || req.normalized_lower_path != ADMIN_PURGE_EXPIRED_PATH {
        return Ok(None);
    }
    if ctx.auth_user.is_none() {
        return Err(ApiError::forbidden("로그인이 필요해요."));
    }
    if !state.storage.is_ready() {
        return Err(database_unavailable_503("studio_chunked_upload"));
    }
    let actor = state
        .domain_actor(ctx)?
        .ok_or_else(|| ApiError::forbidden("로그인이 필요해요."))?;
    if !actor.staff() {
        return Err(ApiError::forbidden("관리자 전용 페이지예요."));
    }
    if actor.role != "admin" {
        return Err(ApiError::new(
            403,
            json!({ "error": "이 고위험 변경은 관리자만 실행할 수 있어요." }),
        ));
    }
    let (purged_session_ids, purged_chunk_count) = state
        .storage
        .purge_expired_upload_sessions(unix_timestamp_ms())
        .map_err(map_upload_err)?;
    let mut res = HttpResponse::json(
        201,
        &json!({
            "purgedSessionIds": purged_session_ids,
            "purgedChunkCount": purged_chunk_count,
        }),
    );
    res.set_header("Cache-Control", "private, no-store, max-age=0");
    Ok(Some(res))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::aes_gcm::VerifiedSession;
    use crate::config::ServerConfig;
    use crate::http_types::ResponseBody;
    use crate::storage::InMemoryStorage;
    use crate::storage_types::UserRecord;
    use std::collections::{BTreeSet, HashMap};
    use std::sync::Arc;

    fn seed_user(store: &InMemoryStorage, id: &str, role: &str) {
        store
            .create_user(UserRecord {
                id: id.into(),
                email: format!("{id}@example.test"),
                name: Some(id.into()),
                image: None,
                avatar: "#1F4435".into(),
                role: role.into(),
                password_hash: None,
                email_verified_at: None,
                status: "active".into(),
                session_version: 1,
                linked_providers: BTreeSet::new(),
                created_at: "2026-12-01T00:00:00.000Z".into(),
                bio: None,
                creator_role_profile: None,
                region_settings: None,
                deleted_at: None,
            })
            .unwrap();
    }

    fn mk_req(method: HttpMethod, path: &str, body: &'static [u8]) -> HttpRequest {
        HttpRequest {
            method,
            raw_target: path.into(),
            path: path.into(),
            normalized_lower_path: path.to_ascii_lowercase(),
            raw_query: String::new(),
            query: HashMap::new(),
            headers: Vec::new(),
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

    #[test]
    fn admin_purge_enforces_admin_mutation_guard_and_returns_201() {
        let store = Arc::new(InMemoryStorage::new());
        seed_user(&store, "u-user", "user");
        seed_user(&store, "u-op", "operator");
        seed_user(&store, "u-admin", "admin");
        store
            .create_upload_session(UploadSessionRecord {
                id: "exp-1".into(),
                owner_user_id: "u-user".into(),
                file_name: "p.bin".into(),
                content_type: "application/octet-stream".into(),
                total_bytes: 3,
                chunk_size_bytes: 3,
                total_chunks: 1,
                expected_sha256: None,
                state: "uploading".into(),
                expires_at_ms: 100,
            })
            .unwrap();
        store
            .put_upload_chunk("u-user", "exp-1", 0, bytes::Bytes::from_static(b"abc"), 10, 10)
            .unwrap();

        let state = CoreState::with_storage(
            ServerConfig::from_env_map(|_| None).unwrap(),
            store,
            "in-memory",
        );
        let req = mk_req(HttpMethod::Post, ADMIN_PURGE_EXPIRED_PATH, b"");

        let unauth = handle_admin_purge(&req, &ctx_for(None), &state).err().unwrap();
        assert_eq!(unauth.status, 403);
        assert_eq!(unauth.body["message"], "로그인이 필요해요.");

        let user_err = handle_admin_purge(&req, &ctx_for(Some("u-user")), &state).err().unwrap();
        assert_eq!(user_err.status, 403);

        let op_err = handle_admin_purge(&req, &ctx_for(Some("u-op")), &state).err().unwrap();
        assert_eq!(op_err.status, 403);
        assert_eq!(
            op_err.body["error"],
            "이 고위험 변경은 관리자만 실행할 수 있어요."
        );

        let res = handle_admin_purge(&req, &ctx_for(Some("u-admin")), &state)
            .unwrap()
            .unwrap();
        assert_eq!(res.status, 201);
        assert!(res
            .headers
            .iter()
            .any(|(k, v)| k.eq_ignore_ascii_case("cache-control") && v == "private, no-store, max-age=0"));
        let ResponseBody::Bytes(bytes) = res.body else {
            panic!("expected json bytes");
        };
        let payload: Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(payload["purgedSessionIds"], json!(["exp-1"]));
        assert_eq!(payload["purgedChunkCount"], json!(1));
    }

    #[test]
    fn handle_with_state_keeps_core_storage_path_when_pg17_flag_is_off() {
        let store = Arc::new(InMemoryStorage::new());
        seed_user(&store, "u1", "user");
        let state = CoreState::with_storage(
            ServerConfig::from_env_map(|_| None).unwrap(),
            store,
            "in-memory",
        );
        let body = br#"{"fileName":"a.bin","contentType":"application/octet-stream","totalBytes":3}"#;
        let res = handle_with_state(
            &mk_req(HttpMethod::Post, "/api/creator/uploads", body),
            &ctx_for(Some("u1")),
            &state,
        )
        .unwrap()
        .unwrap();
        assert_eq!(res.status, 201);
        let ResponseBody::Bytes(bytes) = res.body else {
            panic!("expected json bytes");
        };
        let created: Value = serde_json::from_slice(&bytes).unwrap();
        let sid = created["sessionId"].as_str().unwrap();
        let put_path = format!("/api/creator/uploads/{sid}/chunks/0");
        let done = handle_with_state(
            &mk_req(HttpMethod::Put, &put_path, b"abc"),
            &ctx_for(Some("u1")),
            &state,
        )
        .unwrap()
        .unwrap();
        assert_eq!(done.status, 200);
        let complete_path = format!("/api/creator/uploads/{sid}/complete");
        let complete = handle_with_state(
            &mk_req(HttpMethod::Post, &complete_path, b""),
            &ctx_for(Some("u1")),
            &state,
        )
        .unwrap()
        .unwrap();
        assert_eq!(complete.status, 200);
    }
}
