#![forbid(unsafe_code)]
//! 관리자 제작 변경 요청 원장 PG 17 직접 R/W 쿼리 (NestJS `AdminProductionChangesRepository` 패리티).
//!
//! 최소 권한 컬럼 단위 ACL (`0132_admin_production_changes.sql`, RLS 미사용,
//! `scripts/admin-production-changes-database-contract.mjs`):
//! - `public.admin_production_change_request`: `SELECT, INSERT` 및
//!   `UPDATE (version, document, updated_by, updated_at)` 전용 (`DELETE`·`TRUNCATE`·DDL 금지).
//! - `public.admin_production_change_audit`: `SELECT, INSERT` 전용 (append-only 불변 트리거).
//! - `public.admin_production_change_capture`: `SELECT, INSERT` 전용 (append-only 불변 트리거).
//! - `require_actor_tx`가 `SELECT ... FOR SHARE`를 실행하므로 모든 조회·변경은 반드시
//!   `PgRwPool::with_rw_tx` 안에서 연다 (`READ ONLY` 트랜잭션에서는 SQLSTATE `25006`으로 실패).
//! - 런타임 DDL(`CREATE`/`ALTER`/`DROP`/`TRUNCATE`) 금지.
//! - `routes/admin_production_changes/{mod,pg17}.rs` 모두 `CaptureStorageBackend::upload_immutable_v2`를 사용해
//!   TS `PrivateObjectReferenceSchema`와 호환된다.

use serde_json::Value;
use tokio_postgres::Row;

use crate::crypto::{constant_time_eq, random_uuid_v4};
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;
use crate::routes::me_validation::is_valid_uuid;

pub const PRODUCTION_CHANGE_MAX_VERSION: i32 = 2_147_483_647;
pub const PRODUCTION_CHANGE_RECORD_MAX_BYTES: i32 = 2_097_152;
pub const CAPTURE_MAX_BYTES: i32 = 5_242_880;
pub const CAPTURE_REFERENCE_MAX_BYTES: i32 = 16_384;
pub const CAPTURE_ALLOWED_CONTENT_TYPES: [&str; 3] = ["image/png", "image/jpeg", "image/webp"];
pub const STATUSES: [&str; 10] = [
    "draft", "submitted", "analysis", "review", "approved",
    "rejected", "scheduled", "applied", "verified", "closed",
];

pub const LOGIN_REQUIRED_MESSAGE: &str = "로그인이 필요해요.";
pub const FORBIDDEN_ACTOR_MESSAGE: &str =
    "제작 변경 조회는 활성 관리자·운영자, 수정은 관리자 권한이 필요해요.";
pub const INVALID_REQUEST_ID_MESSAGE: &str = "유효한 요청 ID가 필요해요.";
pub const INVALID_INPUT_MESSAGE: &str =
    "제작 변경 요청의 입력 형식·버전·저장 요청 ID를 확인해 주세요.";
pub const INVALID_CAPTURE_MESSAGE: &str =
    "캡처 메타데이터 형식과 용량(5MiB)·참조 크기(16KiB)를 확인해 주세요.";
pub const REQUEST_NOT_FOUND_MESSAGE: &str = "제작 변경 요청을 찾을 수 없어요.";
pub const RECORD_TOO_LARGE_MESSAGE: &str =
    "변경 요청과 이력이 2MiB 저장 한도를 넘어요. 원본을 보존하고 후속 요청을 만들어 주세요.";
pub const MUTATION_DIGEST_CONFLICT_MESSAGE: &str =
    "같은 저장 요청 ID에 다른 내용이 전달됐어요. 입력을 보존하고 새 요청으로 저장해 주세요.";
pub const VERSION_CONFLICT_MESSAGE: &str =
    "다른 관리자가 요청을 변경했어요. 현재 입력을 보존한 뒤 최신 요청을 다시 열어 주세요.";
pub const VERSION_LIMIT_MESSAGE: &str =
    "버전 한도에 도달했어요. 기록을 보존한 뒤 후속 요청을 만들어 주세요.";
pub const UNAVAILABLE_MESSAGE: &str =
    "제작 변경 저장소를 사용할 수 없어요. migration과 서버 연결을 확인해 주세요. 기존 기록은 초기화하지 않아요.";

const REQUIRE_ACTOR_SQL: &str =
    r#"SELECT role::text, name::text FROM "user" WHERE id = $1::text AND status = 'active' FOR SHARE"#;
const READY_SQL: &str = "SELECT request.id, request.version, request.document, audit.request_id, audit.actor_id, audit.mutation_id, audit.request_digest, audit.before_document, audit.after_document, capture.id, capture.object_reference, capture.content_type, capture.byte_length, capture.created_by FROM public.admin_production_change_request request CROSS JOIN public.admin_production_change_audit audit CROSS JOIN public.admin_production_change_capture capture WHERE FALSE";
const LIST_REQUESTS_SQL: &str = "SELECT id::text, version::int4, document FROM public.admin_production_change_request ORDER BY updated_at DESC, id";
const LOAD_REQUEST_SQL: &str = "SELECT id::text, version::int4, document FROM public.admin_production_change_request WHERE id = $1::text::uuid";
const LOAD_REQUEST_FOR_UPDATE_SQL: &str = "SELECT id::text, version::int4, document FROM public.admin_production_change_request WHERE id = $1::text::uuid FOR UPDATE";
const DB_CLOCK_SQL: &str = r#"SELECT to_char((ts AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), (extract(epoch FROM ts) * 1000)::int8 FROM (SELECT date_trunc('milliseconds', clock_timestamp()) AS ts) AS clock"#;
const ADVISORY_LOCK_SQL: &str = "SELECT pg_advisory_xact_lock(hashtextextended('production-change:' || $1::text || ':' || $2::text, 0))";
const SELECT_RECEIPT_SQL: &str = "SELECT request_id::text, request_digest::text FROM public.admin_production_change_audit WHERE actor_id = $1::text AND mutation_id = $2::text::uuid";
const CHECK_JSONB_BYTES_SQL: &str = "SELECT octet_length($1::jsonb::text)::int4";
const INSERT_REQUEST_SQL: &str = "INSERT INTO public.admin_production_change_request (id, version, document, created_by, updated_by, created_at, updated_at) VALUES ($1::text::uuid, $2::int4, $3::jsonb, $4::text, $4::text, $5::text::timestamptz, $5::text::timestamptz)";
const UPDATE_REQUEST_SQL: &str = "UPDATE public.admin_production_change_request SET version = $3::int4, document = $4::jsonb, updated_by = $5::text, updated_at = $6::text::timestamptz WHERE id = $1::text::uuid AND version = $2::int4 RETURNING id::text";
const INSERT_AUDIT_SQL: &str = "INSERT INTO public.admin_production_change_audit (id, request_id, version, actor_id, mutation_id, request_digest, action, before_document, after_document, created_at) VALUES ($1::text::uuid, $2::text::uuid, $3::int4, $4::text, $5::text::uuid, $6::text, $7::text, $8::jsonb, $9::jsonb, $10::text::timestamptz)";
const INSERT_CAPTURE_SQL: &str = "INSERT INTO public.admin_production_change_capture (id, object_reference, content_type, byte_length, created_by) VALUES ($1::text::uuid, $2::jsonb, $3::text, $4::int4, $5::text)";
const SELECT_CAPTURE_SQL: &str = "SELECT object_reference, content_type::text, byte_length::int4 FROM public.admin_production_change_capture WHERE id = $1::text::uuid";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProductionChangeActor {
    pub user_id: String,
    pub display_name: String,
}

fn unavailable() -> PgRwError {
    PgRwError::Unavailable(UNAVAILABLE_MESSAGE.into())
}

fn unavailable_pg(err: tokio_postgres::Error) -> PgRwError {
    PgRwError::Unavailable(redact_pg_error_text(&err.to_string(), ""))
}

fn conflict(message: &str) -> PgRwError {
    PgRwError::Conflict {
        code: Some("production_changes_conflict".into()),
        message: message.into(),
        details: None,
    }
}

fn validate_actor_id(actor_id: &str) -> Result<(), PgRwError> {
    if actor_id.trim().is_empty() || actor_id.encode_utf16().count() > 256 || actor_id.contains('\0') {
        return Err(PgRwError::Unauthorized(LOGIN_REQUIRED_MESSAGE.into()));
    }
    Ok(())
}

fn clip_display_name(raw_name: Option<&str>, fallback_id: &str) -> String {
    raw_name.map(str::trim).filter(|s| !s.is_empty()).unwrap_or(fallback_id).chars().take(240).collect()
}

fn validate_uuid(raw: &str, message: &str) -> Result<String, PgRwError> {
    if !is_valid_uuid(raw) {
        return Err(PgRwError::BadRequest(message.into()));
    }
    Ok(raw.to_ascii_lowercase())
}

fn is_lower_hex64(value: &str) -> bool {
    value.len() == 64 && value.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

fn validate_digest(raw: &str) -> Result<(), PgRwError> {
    if !is_lower_hex64(raw) {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MESSAGE.into()));
    }
    Ok(())
}

fn is_sha256_prefixed_hex64(value: &str) -> bool {
    value.strip_prefix("sha256:").is_some_and(is_lower_hex64)
}

fn check_document_envelope(doc: &Value, expected_id: &str, expected_version: i32) -> bool {
    expected_version > 0
        && doc.is_object()
        && doc.get("id").and_then(Value::as_str) == Some(expected_id)
        && doc.get("version").and_then(Value::as_i64) == Some(i64::from(expected_version))
        && doc.get("data").is_some_and(Value::is_object)
        && doc.get("history").is_some_and(Value::is_array)
        && doc.get("status").and_then(Value::as_str).is_some_and(|s| STATUSES.contains(&s))
}

fn decode_request_row(row: &Row) -> Result<(i32, Value), PgRwError> {
    let id: String = row.try_get(0).map_err(unavailable_pg)?;
    let version: i32 = row.try_get(1).map_err(unavailable_pg)?;
    let document: Value = row.try_get(2).map_err(unavailable_pg)?;
    if !check_document_envelope(&document, &id, version) {
        return Err(unavailable());
    }
    Ok((version, document))
}

fn parse_after_version(doc: &Value, request_id: &str, before_version: i32) -> Result<i32, PgRwError> {
    let invalid = || PgRwError::BadRequest(INVALID_INPUT_MESSAGE.into());
    let raw = doc.get("version").and_then(Value::as_i64).ok_or_else(invalid)?;
    let after_version = i32::try_from(raw)
        .ok()
        .filter(|&v| v == before_version || Some(v) == before_version.checked_add(1))
        .ok_or_else(invalid)?;
    if !check_document_envelope(doc, request_id, after_version) {
        return Err(invalid());
    }
    Ok(after_version)
}

fn validate_capture_input(object_reference: &Value, content_type: &str, byte_length: i32) -> Result<(), PgRwError> {
    let invalid = || PgRwError::BadRequest(INVALID_CAPTURE_MESSAGE.into());
    if !CAPTURE_ALLOWED_CONTENT_TYPES.contains(&content_type) || !(1..=CAPTURE_MAX_BYTES).contains(&byte_length) {
        return Err(invalid());
    }
    let obj = object_reference.as_object().ok_or_else(invalid)?;
    if obj.get("purpose").and_then(Value::as_str) != Some("derived")
        || obj.get("contentType").and_then(Value::as_str) != Some(content_type)
        || obj.get("byteLength").and_then(Value::as_i64) != Some(i64::from(byte_length))
        || !obj.get("digest").and_then(Value::as_str).is_some_and(is_sha256_prefixed_hex64)
    {
        return Err(invalid());
    }
    let compact_len = serde_json::to_vec(object_reference).map_or(usize::MAX, |b| b.len());
    if compact_len > CAPTURE_REFERENCE_MAX_BYTES as usize {
        return Err(invalid());
    }
    Ok(())
}

/// 트랜잭션 내부에서 활성 스태프(조회: `admin`/`operator`, 변경: `admin`)를 `FOR SHARE`로 재검증한다.
pub async fn require_actor_tx(
    tx: &deadpool_postgres::Transaction<'_>,
    actor_id: &str,
    write: bool,
) -> Result<ProductionChangeActor, PgRwError> {
    validate_actor_id(actor_id)?;
    let Some(row) = tx.query_opt(REQUIRE_ACTOR_SQL, &[&actor_id]).await.map_err(unavailable_pg)? else {
        return Err(PgRwError::Forbidden(FORBIDDEN_ACTOR_MESSAGE.into()));
    };
    let role: Option<String> = row.try_get(0).map_err(unavailable_pg)?;
    let raw_name: Option<String> = row.try_get(1).map_err(unavailable_pg)?;
    let Some(role) = role else {
        return Err(PgRwError::Forbidden(FORBIDDEN_ACTOR_MESSAGE.into()));
    };
    if role != "admin" && (write || role != "operator") {
        return Err(PgRwError::Forbidden(FORBIDDEN_ACTOR_MESSAGE.into()));
    }
    Ok(ProductionChangeActor {
        user_id: actor_id.to_owned(),
        display_name: clip_display_name(raw_name.as_deref(), actor_id),
    })
}

async fn ready_tx(tx: &deadpool_postgres::Transaction<'_>) -> Result<(), PgRwError> {
    tx.query(READY_SQL, &[]).await.map_err(unavailable_pg)?;
    Ok(())
}

async fn load_request_tx(
    tx: &deadpool_postgres::Transaction<'_>,
    request_id: &str,
    for_update: bool,
) -> Result<(i32, Value), PgRwError> {
    let sql = if for_update { LOAD_REQUEST_FOR_UPDATE_SQL } else { LOAD_REQUEST_SQL };
    let Some(row) = tx.query_opt(sql, &[&request_id]).await.map_err(unavailable_pg)? else {
        return Err(PgRwError::NotFound(REQUEST_NOT_FOUND_MESSAGE.into()));
    };
    decode_request_row(&row)
}

async fn db_clock_tx(tx: &deadpool_postgres::Transaction<'_>) -> Result<(String, u64), PgRwError> {
    let row = tx.query_opt(DB_CLOCK_SQL, &[]).await.map_err(unavailable_pg)?.ok_or_else(unavailable)?;
    let iso: String = row.try_get(0).map_err(unavailable_pg)?;
    let epoch_ms: i64 = row.try_get(1).map_err(unavailable_pg)?;
    Ok((iso, u64::try_from(epoch_ms).map_err(|_| unavailable())?))
}

async fn check_jsonb_byte_limit_tx(
    tx: &deadpool_postgres::Transaction<'_>,
    doc: &Value,
    max_bytes: i32,
    too_large_message: &str,
) -> Result<(), PgRwError> {
    let row = tx.query_opt(CHECK_JSONB_BYTES_SQL, &[doc]).await.map_err(unavailable_pg)?.ok_or_else(unavailable)?;
    let bytes: i32 = row.try_get(0).map_err(unavailable_pg)?;
    if bytes < 2 {
        return Err(unavailable());
    }
    if bytes > max_bytes {
        return Err(PgRwError::BadRequest(too_large_message.into()));
    }
    Ok(())
}

async fn check_receipt_tx(
    tx: &deadpool_postgres::Transaction<'_>,
    actor_id: &str,
    mutation_id: &str,
    request_digest: &str,
) -> Result<Option<Value>, PgRwError> {
    tx.execute(ADVISORY_LOCK_SQL, &[&actor_id, &mutation_id]).await.map_err(unavailable_pg)?;
    let Some(row) = tx.query_opt(SELECT_RECEIPT_SQL, &[&actor_id, &mutation_id]).await.map_err(unavailable_pg)? else {
        return Ok(None);
    };
    let prior_request_id: String = row.try_get(0).map_err(unavailable_pg)?;
    let prior_digest: String = row.try_get(1).map_err(unavailable_pg)?;
    if !constant_time_eq(prior_digest.as_bytes(), request_digest.as_bytes()) {
        return Err(conflict(MUTATION_DIGEST_CONFLICT_MESSAGE));
    }
    let (_, current_doc) = load_request_tx(tx, &prior_request_id, false).await?;
    Ok(Some(current_doc))
}

#[allow(clippy::too_many_arguments)]
async fn insert_audit_tx(
    tx: &deadpool_postgres::Transaction<'_>,
    request_id: &str,
    version: i32,
    actor_id: &str,
    mutation_id: &str,
    request_digest: &str,
    action: &str,
    before_document: Option<&Value>,
    after_document: &Value,
    created_at_iso: &str,
) -> Result<(), PgRwError> {
    let audit_id = random_uuid_v4();
    tx.execute(
        INSERT_AUDIT_SQL,
        &[&audit_id, &request_id, &version, &actor_id, &mutation_id, &request_digest, &action, &before_document, &after_document, &created_at_iso],
    ).await.map_err(unavailable_pg)?;
    Ok(())
}

/// multipart 파싱 및 비공개 오브젝트 `PUT` 전에 쓰기 권한(관리자)과 3개 원장 테이블 준비 상태를 검증한다.
pub fn assert_write_ready(pool: &PgRwPool, actor_id: &str) -> Result<ProductionChangeActor, PgRwError> {
    validate_actor_id(actor_id)?;
    let actor = actor_id.to_owned();
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let verified = require_actor_tx(tx, &actor, true).await?;
        ready_tx(tx).await?;
        Ok(verified)
    }))
}

/// 활성 관리자·운영자 권한으로 전체 변경 요청 목록(`updated_at DESC, id`)을 조회한다.
pub fn list_requests(pool: &PgRwPool, actor_id: &str) -> Result<Vec<Value>, PgRwError> {
    validate_actor_id(actor_id)?;
    let actor = actor_id.to_owned();
    pool.with_rw_tx(move |tx| Box::pin(async move {
        require_actor_tx(tx, &actor, false).await?;
        ready_tx(tx).await?;
        let rows = tx.query(LIST_REQUESTS_SQL, &[]).await.map_err(unavailable_pg)?;
        let mut items = Vec::with_capacity(rows.len());
        for row in &rows {
            items.push(decode_request_row(row)?.1);
        }
        Ok(items)
    }))
}

/// advisory lock·멱등 영수증·DB `clock_timestamp()`·`octet_length` 가드를 거쳐 요청과 `create` 감사를 생성한다.
pub fn create_request<F>(
    pool: &PgRwPool,
    actor_id: &str,
    request_id: &str,
    mutation_id: &str,
    request_digest: &str,
    build_doc: F,
) -> Result<Value, PgRwError>
where
    F: FnOnce(&ProductionChangeActor, &str, u64) -> Result<Value, PgRwError> + 'static,
{
    validate_actor_id(actor_id)?;
    let req_id = validate_uuid(request_id, INVALID_REQUEST_ID_MESSAGE)?;
    let mut_id = validate_uuid(mutation_id, INVALID_REQUEST_ID_MESSAGE)?;
    validate_digest(request_digest)?;
    let actor_owned = actor_id.to_owned();
    let digest_owned = request_digest.to_owned();
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let actor = require_actor_tx(tx, &actor_owned, true).await?;
        ready_tx(tx).await?;
        if let Some(replayed) = check_receipt_tx(tx, &actor.user_id, &mut_id, &digest_owned).await? {
            return Ok(replayed);
        }
        let (now_iso, now_ms) = db_clock_tx(tx).await?;
        let doc = build_doc(&actor, &now_iso, now_ms)?;
        if !check_document_envelope(&doc, &req_id, 1) {
            return Err(PgRwError::BadRequest(INVALID_INPUT_MESSAGE.into()));
        }
        check_jsonb_byte_limit_tx(tx, &doc, PRODUCTION_CHANGE_RECORD_MAX_BYTES, RECORD_TOO_LARGE_MESSAGE).await?;
        tx.execute(INSERT_REQUEST_SQL, &[&req_id, &1_i32, &doc, &actor.user_id, &now_iso]).await.map_err(unavailable_pg)?;
        insert_audit_tx(tx, &req_id, 1_i32, &actor.user_id, &mut_id, &digest_owned, "create", None, &doc, &now_iso).await?;
        Ok(doc)
    }))
}

/// advisory lock·멱등 영수증·`FOR UPDATE`·버전 대조·지정 가변 열 `UPDATE`·감사 추가를 단일 트랜잭션으로 수행한다.
#[allow(clippy::too_many_arguments)]
pub fn mutate_request<F>(
    pool: &PgRwPool,
    actor_id: &str,
    request_id: &str,
    expected_version: i32,
    mutation_id: &str,
    request_digest: &str,
    action: &str,
    build_doc: F,
) -> Result<Value, PgRwError>
where
    F: FnOnce(&Value, &ProductionChangeActor, &str, u64) -> Result<Value, PgRwError> + 'static,
{
    validate_actor_id(actor_id)?;
    let req_id = validate_uuid(request_id, INVALID_REQUEST_ID_MESSAGE)?;
    if expected_version < 1 || !matches!(action, "save" | "transition") {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MESSAGE.into()));
    }
    let mut_id = validate_uuid(mutation_id, INVALID_REQUEST_ID_MESSAGE)?;
    validate_digest(request_digest)?;
    let actor_owned = actor_id.to_owned();
    let digest_owned = request_digest.to_owned();
    let action_owned = action.to_owned();
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let actor = require_actor_tx(tx, &actor_owned, true).await?;
        ready_tx(tx).await?;
        if let Some(replayed) = check_receipt_tx(tx, &actor.user_id, &mut_id, &digest_owned).await? {
            return Ok(replayed);
        }
        let (before_version, before_doc) = load_request_tx(tx, &req_id, true).await?;
        if before_version != expected_version {
            return Err(conflict(VERSION_CONFLICT_MESSAGE));
        }
        if before_version == PRODUCTION_CHANGE_MAX_VERSION {
            return Err(conflict(VERSION_LIMIT_MESSAGE));
        }
        let (now_iso, now_ms) = db_clock_tx(tx).await?;
        let after_doc = build_doc(&before_doc, &actor, &now_iso, now_ms)?;
        let after_version = parse_after_version(&after_doc, &req_id, before_version)?;
        check_jsonb_byte_limit_tx(tx, &after_doc, PRODUCTION_CHANGE_RECORD_MAX_BYTES, RECORD_TOO_LARGE_MESSAGE).await?;
        let updated = tx.query_opt(
            UPDATE_REQUEST_SQL,
            &[&req_id, &before_version, &after_version, &after_doc, &actor.user_id, &now_iso],
        ).await.map_err(unavailable_pg)?;
        if updated.is_none() {
            return Err(conflict(VERSION_CONFLICT_MESSAGE));
        }
        insert_audit_tx(tx, &req_id, after_version, &actor.user_id, &mut_id, &digest_owned, &action_owned, Some(&before_doc), &after_doc, &now_iso).await?;
        Ok(after_doc)
    }))
}

/// 업로드 완료 후 관리자 권한을 재검증하고 비공개 캡처 참조 행을 append-only로 저장한다.
pub fn save_capture(
    pool: &PgRwPool,
    actor_id: &str,
    capture_id: &str,
    object_reference: &Value,
    content_type: &str,
    byte_length: i32,
) -> Result<(), PgRwError> {
    validate_actor_id(actor_id)?;
    let cap_id = validate_uuid(capture_id, INVALID_REQUEST_ID_MESSAGE)?;
    validate_capture_input(object_reference, content_type, byte_length)?;
    let actor_owned = actor_id.to_owned();
    let obj_owned = object_reference.clone();
    let content_type_owned = content_type.to_owned();
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let actor = require_actor_tx(tx, &actor_owned, true).await?;
        check_jsonb_byte_limit_tx(tx, &obj_owned, CAPTURE_REFERENCE_MAX_BYTES, INVALID_CAPTURE_MESSAGE).await?;
        tx.execute(INSERT_CAPTURE_SQL, &[&cap_id, &obj_owned, &content_type_owned, &byte_length, &actor.user_id]).await.map_err(unavailable_pg)?;
        Ok(())
    }))
}

/// 캡처 참조와 `content_type`·`byte_length`를 반환한다(호출자가 `object_reference` 내부 필드와 교차 검증).
pub fn read_capture(
    pool: &PgRwPool,
    actor_id: &str,
    capture_id: &str,
) -> Result<Option<(Value, String, i32)>, PgRwError> {
    validate_actor_id(actor_id)?;
    let cap_id = validate_uuid(capture_id, INVALID_REQUEST_ID_MESSAGE)?;
    let actor_owned = actor_id.to_owned();
    pool.with_rw_tx(move |tx| Box::pin(async move {
        require_actor_tx(tx, &actor_owned, false).await?;
        let Some(row) = tx.query_opt(SELECT_CAPTURE_SQL, &[&cap_id]).await.map_err(unavailable_pg)? else {
            return Ok(None);
        };
        let object_ref: Value = row.try_get(0).map_err(unavailable_pg)?;
        let content_type: String = row.try_get(1).map_err(unavailable_pg)?;
        let byte_length: i32 = row.try_get(2).map_err(unavailable_pg)?;
        Ok(Some((object_ref, content_type, byte_length)))
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const ALL_SQL: [&str; 14] = [
        REQUIRE_ACTOR_SQL, READY_SQL, LIST_REQUESTS_SQL, LOAD_REQUEST_SQL,
        LOAD_REQUEST_FOR_UPDATE_SQL, DB_CLOCK_SQL, ADVISORY_LOCK_SQL, SELECT_RECEIPT_SQL,
        CHECK_JSONB_BYTES_SQL, INSERT_REQUEST_SQL, UPDATE_REQUEST_SQL, INSERT_AUDIT_SQL,
        INSERT_CAPTURE_SQL, SELECT_CAPTURE_SQL,
    ];

    fn contains_sql_keyword(sql: &str, keyword: &str) -> bool {
        let (upper, needle) = (sql.to_ascii_uppercase(), keyword.to_ascii_uppercase());
        let bytes = upper.as_bytes();
        let is_ident = |b: u8| b.is_ascii_alphanumeric() || b == b'_';
        let mut offset = 0;
        while let Some(pos) = upper[offset..].find(&needle) {
            let (start, end) = (offset + pos, offset + pos + needle.len());
            if (start == 0 || !is_ident(bytes[start - 1])) && (end == bytes.len() || !is_ident(bytes[end])) {
                return true;
            }
            offset = end;
        }
        false
    }

    fn update_set_columns(sql: &str) -> Vec<&str> {
        let (_, after_set) = sql.split_once("SET ").expect("SET clause");
        let (assignments, _) = after_set.split_once(" WHERE ").expect("WHERE clause");
        assignments.split(',').map(|item| item.split('=').next().expect("lhs").trim()).collect()
    }

    #[test]
    fn sql_enforces_strict_column_acl_and_zero_ddl_or_destructive_ops() {
        let forbidden = ["DELETE", "TRUNCATE", "CREATE", "ALTER", "DROP", "GRANT", "REVOKE", "POLICY"];
        for sql in ALL_SQL {
            for kw in forbidden {
                assert!(!contains_sql_keyword(sql, kw), "forbidden {kw} in {sql}");
            }
            let upper = sql.to_ascii_uppercase();
            assert!(!upper.contains("READ ONLY"), "READ ONLY in {sql}");
            let without_for_update = upper.replace("FOR UPDATE", "");
            assert_eq!(contains_sql_keyword(&without_for_update, "UPDATE"), sql == UPDATE_REQUEST_SQL, "UPDATE check failed: {sql}");
        }
        assert!(REQUIRE_ACTOR_SQL.contains(r#"SELECT role::text, name::text FROM "user""#));
        assert!(REQUIRE_ACTOR_SQL.contains("status = 'active' FOR SHARE"));
        assert!(READY_SQL.contains("CROSS JOIN public.admin_production_change_audit"));
        assert!(READY_SQL.contains("CROSS JOIN public.admin_production_change_capture"));
        assert!(READY_SQL.contains("WHERE FALSE"));
        assert!(LIST_REQUESTS_SQL.contains("ORDER BY updated_at DESC, id"));
        assert!(LOAD_REQUEST_FOR_UPDATE_SQL.contains("FOR UPDATE"));
        assert!(ADVISORY_LOCK_SQL.contains("pg_advisory_xact_lock(hashtextextended('production-change:' || $1::text || ':' || $2::text, 0))"));
        assert!(DB_CLOCK_SQL.contains("clock_timestamp()") && !DB_CLOCK_SQL.contains("now()"));
        assert!(CHECK_JSONB_BYTES_SQL.contains("octet_length($1::jsonb::text)::int4"));
        assert!(SELECT_RECEIPT_SQL.contains("actor_id = $1::text AND mutation_id = $2::text::uuid"));
        assert!(UPDATE_REQUEST_SQL.starts_with("UPDATE public.admin_production_change_request "));
        assert_eq!(update_set_columns(UPDATE_REQUEST_SQL), vec!["version", "document", "updated_by", "updated_at"]);
        assert!(UPDATE_REQUEST_SQL.contains("WHERE id = $1::text::uuid AND version = $2::int4 RETURNING id::text"));
        assert!(INSERT_AUDIT_SQL.contains("public.admin_production_change_audit") && INSERT_AUDIT_SQL.contains("$8::jsonb, $9::jsonb"));
        assert!(INSERT_CAPTURE_SQL.contains("public.admin_production_change_capture") && INSERT_CAPTURE_SQL.contains("$2::jsonb"));
    }

    #[test]
    fn validates_actor_uuid_digest_display_name_and_document_envelope() {
        let req_id = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
        for bad in ["", "   ", "u\u{0000}1", &"a".repeat(257)] {
            assert!(matches!(validate_actor_id(bad), Err(PgRwError::Unauthorized(_))));
        }
        assert!(validate_actor_id("admin-1").is_ok());
        assert_eq!(validate_uuid(&req_id.to_ascii_uppercase(), "bad").unwrap(), req_id);
        assert!(matches!(validate_uuid("not-a-uuid", "bad"), Err(PgRwError::BadRequest(_))));
        assert!(validate_digest(&"a".repeat(64)).is_ok());
        assert!(validate_digest(&"A".repeat(64)).is_err() && validate_digest(&"a".repeat(63)).is_err());
        assert_eq!(clip_display_name(Some("  홍길동  "), "u1"), "홍길동");
        assert_eq!(clip_display_name(Some("   "), "u1"), "u1");
        assert_eq!(clip_display_name(None, "u1"), "u1");
        assert_eq!(clip_display_name(Some(&"가".repeat(260)), "u1").chars().count(), 240);

        let doc = json!({ "id": req_id, "version": 1, "status": "draft", "data": {}, "history": [] });
        assert!(check_document_envelope(&doc, req_id, 1));
        assert!(!check_document_envelope(&doc, req_id, 2));
        assert!(!check_document_envelope(&doc, &req_id.to_ascii_uppercase(), 1));
        let mut next = doc.clone();
        next["version"] = json!(2);
        assert_eq!(parse_after_version(&doc, req_id, 1).unwrap(), 1);
        assert_eq!(parse_after_version(&next, req_id, 1).unwrap(), 2);
        assert!(parse_after_version(&next, req_id, 3).is_err());
        let mut overflow = doc;
        overflow["version"] = json!(i64::from(PRODUCTION_CHANGE_MAX_VERSION) + 1);
        assert!(parse_after_version(&overflow, req_id, PRODUCTION_CHANGE_MAX_VERSION).is_err());
    }

    #[test]
    fn validates_capture_constraints_strictly() {
        let digest = format!("sha256:{}", "f".repeat(64));
        let mk_ref = |purpose: &str, ct: &str, len: Value, dig: &str| {
            json!({
                "contractVersion": "toonspectrum.private-object-storage.v2",
                "providerId": "cloudflare-r2",
                "purpose": purpose,
                "contentType": ct,
                "byteLength": len,
                "digest": dig,
                "objectPath": format!("sha256/ff/{}", "f".repeat(64)),
            })
        };
        for ct in CAPTURE_ALLOWED_CONTENT_TYPES {
            assert!(validate_capture_input(&mk_ref("derived", ct, json!(1), &digest), ct, 1).is_ok());
            assert!(validate_capture_input(&mk_ref("derived", ct, json!(CAPTURE_MAX_BYTES), &digest), ct, CAPTURE_MAX_BYTES).is_ok());
        }
        for (purpose, ct, len, arg_ct, arg_len, dig) in [
            ("derived", "image/gif", json!(10), "image/gif", 10, digest.as_str()),
            ("derived", "image/png", json!(0), "image/png", 0, digest.as_str()),
            ("derived", "image/png", json!(CAPTURE_MAX_BYTES + 1), "image/png", CAPTURE_MAX_BYTES + 1, digest.as_str()),
            ("source", "image/png", json!(10), "image/png", 10, digest.as_str()),
            ("derived", "image/png", json!(10), "image/webp", 10, digest.as_str()),
            ("derived", "image/png", json!(10.0), "image/png", 10, digest.as_str()),
        ] {
            assert!(validate_capture_input(&mk_ref(purpose, ct, len, dig), arg_ct, arg_len).is_err());
        }
        assert!(validate_capture_input(&mk_ref("derived", "image/png", json!(10), &"f".repeat(64)), "image/png", 10).is_err());
        assert!(validate_capture_input(&mk_ref("derived", "image/png", json!(10), &format!("sha256:{}", "A".repeat(64))), "image/png", 10).is_err());
        let mut huge = mk_ref("derived", "image/png", json!(10), &digest);
        huge["extra"] = json!("x".repeat(CAPTURE_REFERENCE_MAX_BYTES as usize));
        assert!(validate_capture_input(&huge, "image/png", 10).is_err());
        assert!(validate_capture_input(&json!("not-an-object"), "image/png", 10).is_err());
        assert!(!redact_pg_error_text(concat!("postgres", "://", "u:secretpw@db:5432/app\nline"), "").contains("secretpw"));
    }
}
