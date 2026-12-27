#![forbid(unsafe_code)]
//! `production-collaboration` PG17 직접 읽기/쓰기 통합 라우터 및 fail-closed/오류 변환 경계.
//!
//! - `state.config.is_pg17_domain_enabled("production-collaboration")` 활성 시 `mod.rs`가 이 모듈로 분기한다.
//! - `state.pg_rw`가 비어 있으면 인메모리 원장 폴백 없이 즉시 `503 DATABASE_UNAVAILABLE`
//!   (`Cache-Control: private, no-store, max-age=0`)로 fail-closed 한다.
//! - 고정 경로 키워드는 `//` 병합 후 ASCII 대소문자를 무시하고 ID/키 세그먼트는 원문 대소문자를 보존한다.

use serde::de::DeserializeOwned;
use serde_json::{json, Map, Value};

use crate::http_types::{HttpRequest, HttpResponse};
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

use super::ledger::{is_valid_uuid, no_store_json, require_identity};
use super::{
    pg17_cover_voice, pg17_division_os, pg17_integrations_actions, pg17_integrations_artifacts,
    pg17_orgs_worldviews, pg17_projects_reviews, pg17_workspaces_gates, PresenceRuntime,
};

pub(super) const PG17_DOMAIN: &str = "production-collaboration";
pub(super) const PRIVATE_NO_STORE: &str = "private, no-store, max-age=0";

const SAFE_QUOTA_MESSAGE: &str =
    "이용 한도에 도달했어요. 사용 중인 항목을 정리한 뒤 다시 시도해주세요.";

pub(super) fn private_no_store_err(mut err: ApiError) -> ApiError {
    err.headers
        .retain(|(k, _)| !k.eq_ignore_ascii_case("cache-control"));
    err.headers
        .push(("Cache-Control".to_string(), PRIVATE_NO_STORE.to_string()));
    err
}

pub(super) fn private_no_store_json(status: u16, body: &Value) -> HttpResponse {
    let mut res = no_store_json(status, body);
    res.set_header("Cache-Control", PRIVATE_NO_STORE);
    res
}

pub(super) fn require_pg_pool(state: &CoreState) -> Result<&PgRwPool, ApiError> {
    state
        .pg_rw
        .as_deref()
        .ok_or_else(|| private_no_store_err(database_unavailable_503(PG17_DOMAIN)))
}

pub(super) fn require_actor_id(ctx: &RequestContext, message: &str) -> Result<String, ApiError> {
    let raw = ctx
        .auth_user
        .as_ref()
        .map(|s| s.user_id.as_str())
        .unwrap_or("");
    let trimmed = raw.trim();
    if raw.contains('\0') || trimmed.is_empty() {
        return Err(private_no_store_err(ApiError::forbidden(message)));
    }
    Ok(trimmed.to_string())
}

pub(super) fn require_id_pg(raw: &str, label: &str) -> Result<String, ApiError> {
    require_identity(raw, label).map_err(private_no_store_err)
}

pub(super) fn require_uuid_pg(raw: Option<&Value>, label: &str) -> Result<String, ApiError> {
    let val = raw
        .and_then(Value::as_str)
        .map(|s| s.trim().to_ascii_lowercase())
        .unwrap_or_default();
    if !is_valid_uuid(&val) {
        return Err(private_no_store_err(ApiError::bad_request(&format!(
            "{label}은(는) 유효한 UUID여야 해요."
        ))));
    }
    Ok(val)
}

pub(super) fn parse_strict_json_pg<T: DeserializeOwned>(
    req: &HttpRequest,
    message: &str,
) -> Result<T, ApiError> {
    serde_json::from_slice(&req.body)
        .map_err(|_| private_no_store_err(ApiError::bad_request(message)))
}

pub(super) fn parse_json_object_pg(
    req: &HttpRequest,
    message: &str,
) -> Result<Map<String, Value>, ApiError> {
    let val: Value = serde_json::from_slice(&req.body)
        .map_err(|_| private_no_store_err(ApiError::bad_request(message)))?;
    match val {
        Value::Object(map) => Ok(map),
        _ => Err(private_no_store_err(ApiError::bad_request(message))),
    }
}

fn contains_sensitive_db_text(message: &str) -> bool {
    let lower = message.to_ascii_lowercase();
    [
        "postgres://",
        "postgresql://",
        "sqlstate",
        "tokendigest",
        "token_digest",
        "tokenhash",
        "token_hash",
        "password=",
        "secret=",
        "ciphertext",
        "objectpath",
        "object_path",
        "providerid",
    ]
    .iter()
    .any(|needle| lower.contains(needle))
}

fn safe_public_message(message: &str, fallback: &str) -> String {
    let trimmed = message.trim();
    if trimmed.is_empty() || contains_sensitive_db_text(trimmed) {
        fallback.to_string()
    } else {
        trimmed.to_string()
    }
}

/// `worldviews`/`stage_gates`가 `PgRwError::RateLimited` 문자열 꼬리에 담은
/// `(<resource>: <current>/<limit>)` 메타데이터를 구조화된 429 필드로 분리한다.
pub(super) fn parse_rate_limit_tail(message: &str) -> (String, Option<(String, i64, i64)>) {
    let trimmed = message.trim();
    if let Some(open_idx) = trimmed.rfind(" (") {
        if let Some(inner) = trimmed[open_idx + 2..].strip_suffix(')') {
            if let Some((resource, counts)) = inner.split_once(':') {
                if let Some((cur_s, lim_s)) = counts.trim().split_once('/') {
                    let res = resource.trim();
                    if !res.is_empty()
                        && res
                            .bytes()
                            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-' | b'.'))
                    {
                        if let (Ok(cur), Ok(lim)) =
                            (cur_s.trim().parse::<i64>(), lim_s.trim().parse::<i64>())
                        {
                            let clean = safe_public_message(
                                trimmed[..open_idx].trim(),
                                SAFE_QUOTA_MESSAGE,
                            );
                            return (clean, Some((res.to_string(), cur, lim)));
                        }
                    }
                }
            }
        }
    }
    (safe_public_message(trimmed, SAFE_QUOTA_MESSAGE), None)
}

pub(super) fn map_pg_rw_err(err: PgRwError) -> ApiError {
    let api_err = match err {
        PgRwError::BadRequest(msg) => {
            for (prefix, code) in [
                ("rights_bom_approval_blocked:", "rights_bom_approval_blocked"),
                ("reason-required:", "reason-required"),
                ("conditions-required:", "conditions-required"),
            ] {
                if let Some(rest) = msg.strip_prefix(prefix) {
                    let clean = safe_public_message(rest, "요청 형식이 올바르지 않아요.");
                    return private_no_store_err(ApiError::new(
                        400,
                        json!({
                            "statusCode": 400,
                            "error": "Bad Request",
                            "code": code,
                            "message": clean,
                        }),
                    ));
                }
            }
            ApiError::bad_request(&safe_public_message(&msg, "요청 형식이 올바르지 않아요."))
        }
        PgRwError::Unauthorized(msg) => {
            ApiError::unauthorized(None, &safe_public_message(&msg, "로그인이 필요해요."))
        }
        PgRwError::Forbidden(msg) => {
            ApiError::forbidden(&safe_public_message(&msg, "접근 권한이 없어요."))
        }
        PgRwError::NotFound(msg) => {
            ApiError::not_found(&safe_public_message(&msg, "요청한 항목을 찾을 수 없어요."))
        }
        PgRwError::Conflict {
            code,
            message,
            details,
        } => {
            let safe_code = code
                .as_deref()
                .filter(|c| !c.is_empty() && !contains_sensitive_db_text(c))
                .unwrap_or("conflict");
            let safe_msg = safe_public_message(
                &message,
                "요청 상태가 충돌했어요. 새로고침 후 다시 확인해주세요.",
            );
            ApiError::conflict(safe_code, &safe_msg, details)
        }
        PgRwError::RateLimited(msg) => {
            let (clean_msg, parsed) = parse_rate_limit_tail(&msg);
            let mut body = json!({
                "statusCode": 429,
                "error": "Too Many Requests",
                "code": "usage_limit_reached",
                "message": clean_msg,
            });
            if let (Some(obj), Some((resource, current, limit))) = (body.as_object_mut(), parsed) {
                obj.insert("resource".to_string(), json!(resource));
                obj.insert("current".to_string(), json!(current));
                obj.insert("limit".to_string(), json!(limit));
            }
            ApiError::new(429, body)
        }
        PgRwError::Unavailable(_) | PgRwError::InvalidConfig(_) => {
            database_unavailable_503(PG17_DOMAIN)
        }
    };
    private_no_store_err(api_err)
}

/// `/api/production/*`에서 `//` 연속 슬래시를 병합한 뒤 대소문자 보존 세그먼트를 반환한다.
pub(super) fn collapse_api_production_segs(raw_path: &str) -> Vec<&str> {
    let clean = raw_path.split('?').next().unwrap_or(raw_path);
    let parts: Vec<&str> = clean.split('/').filter(|s| !s.is_empty()).collect();
    if parts.len() < 2
        || !parts[0].eq_ignore_ascii_case("api")
        || !parts[1].eq_ignore_ascii_case("production")
    {
        return Vec::new();
    }
    parts[2..].to_vec()
}

pub(super) fn handle(
    state: &CoreState,
    presence: &PresenceRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    let segs = collapse_api_production_segs(&req.path);
    if segs.is_empty() {
        return Ok(None);
    }

    if let Some(res) = pg17_orgs_worldviews::handle(state, req, ctx, &segs)? {
        return Ok(Some(res));
    }
    if let Some(res) = pg17_workspaces_gates::handle(state, presence, req, ctx, &segs)? {
        return Ok(Some(res));
    }
    if let Some(res) = pg17_division_os::handle(state, req, ctx, &segs)? {
        return Ok(Some(res));
    }
    if let Some(res) = pg17_cover_voice::handle(state, req, ctx, &segs)? {
        return Ok(Some(res));
    }
    if let Some(res) = pg17_integrations_actions::handle(state, req, ctx, &segs)? {
        return Ok(Some(res));
    }
    if let Some(res) = pg17_integrations_artifacts::handle(state, req, ctx, &segs)? {
        return Ok(Some(res));
    }
    if let Some(res) = pg17_projects_reviews::handle(state, req, ctx, &segs)? {
        return Ok(Some(res));
    }

    Ok(None)
}
