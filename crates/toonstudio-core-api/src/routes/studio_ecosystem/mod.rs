#![forbid(unsafe_code)]
//! 스튜디오 생태계(`/api/studio-ecosystem/*` 37개 엔드포인트: HTTP 36 + SSE 1) 통합 라우터.

mod academy_and_tools;
mod handoff_and_byok;
mod plaza_cafes;
mod plaza_preflight;
mod rbac_and_plaza;
mod rbac_catalog;
mod skill_router;
mod skill_router_catalog;
mod skill_router_plan;
mod sse_runtime;
mod types;

#[cfg(test)]
mod tests;
#[cfg(test)]
mod tests_handoff;
#[cfg(test)]
mod tests_ops;

use std::sync::Mutex;

use serde_json::{json, Map, Value};

use super::domain_store::Ledger;
use super::CoreState;
use crate::crypto::{format_iso8601_utc, hex_encode, random_bytes, random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

pub use sse_runtime::StudioEcosystemRuntime;
pub use types::StudioEcosystemLedger;

const ROOT_PATH: &str = "/api/studio-ecosystem";
const PUBLIC_ROLES_CACHE_CONTROL: &str =
    "public, max-age=300, s-maxage=1800, stale-while-revalidate=3600, stale-if-error=86400";
const PUBLIC_PLAZA_CACHE_CONTROL: &str =
    "public, max-age=15, s-maxage=60, stale-while-revalidate=300, stale-if-error=3600";
const CACHE_CONTROL_NO_STORE: &str = "private, no-store";
const CACHE_CONTROL_PRIVATE_NO_STORE_MAX_AGE_ZERO: &str = "private, no-store, max-age=0";

pub fn matches_path(path: &str) -> bool {
    let trimmed = path.trim_end_matches('/');
    let bytes = trimmed.as_bytes();
    let root = ROOT_PATH.as_bytes();
    if bytes.len() < root.len() {
        return false;
    }
    bytes[..root.len()].eq_ignore_ascii_case(root)
        && (bytes.len() == root.len() || bytes[root.len()] == b'/')
}

pub fn has_auth_headers(req: &HttpRequest) -> bool {
    crate::routes::native_dispatch::has_sensitive_auth_headers(req)
}

/// 혼합 모드·단독 모드 공용 비인증 정적 RBAC 역할 카탈로그 패스트패스.
pub fn handle_public_stateless_catalog(req: &HttpRequest) -> Option<HttpResponse> {
    if !matches!(req.method, HttpMethod::Get | HttpMethod::Head) || has_auth_headers(req) {
        return None;
    }
    let trimmed = req.normalized_lower_path.trim_end_matches('/');
    if trimmed == "/api/studio-ecosystem/rbac/roles" {
        let mut res = HttpResponse::json(200, &rbac_catalog::roles_catalog_json());
        res.set_header("Cache-Control", PUBLIC_ROLES_CACHE_CONTROL);
        res.set_header("Vary", "Authorization, Cookie");
        return Some(res);
    }
    None
}

/// 37개 스튜디오 생태계 라우트 진입점 (36 HTTP + 1 SSE).
pub(in crate::routes) fn handle(
    state: &CoreState,
    ledger: &Mutex<StudioEcosystemLedger>,
    runtime: &StudioEcosystemRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    if !matches_path(&req.normalized_lower_path) {
        return Ok(None);
    }
    let lower: Vec<&str> = req
        .normalized_lower_path
        .trim_end_matches('/')
        .split('/')
        .filter(|s| !s.is_empty())
        .collect();
    let orig: Vec<&str> = req
        .path
        .trim_end_matches('/')
        .split('/')
        .filter(|s| !s.is_empty())
        .collect();
    let sub_lower = lower.get(2..).unwrap_or(&[]);
    let sub_orig = orig.get(2..).unwrap_or(&[]);

    match (&req.method, sub_lower) {
        // 1. 실시간 SSE · 최근 이벤트 (원장·저널 락 미점유)
        (HttpMethod::Get, ["events", "stream"]) => {
            sse_runtime::handle_events_stream(runtime, req, ctx).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["events", "recent"]) => {
            sse_runtime::handle_events_recent(runtime, ctx).map(Some)
        }

        // 2. RBAC 역할·평가·배정·감사
        (HttpMethod::Get | HttpMethod::Head, ["rbac", "roles"]) => {
            Ok(Some(rbac_and_plaza::handle_rbac_roles(req, ctx)))
        }
        (HttpMethod::Post, ["rbac", "evaluate"]) => {
            rbac_and_plaza::handle_rbac_evaluate(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Post, ["rbac", "assign"]) => {
            rbac_and_plaza::handle_rbac_assign(state, ledger, runtime, req, ctx).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["rbac", "audit-logs"]) => {
            rbac_and_plaza::handle_rbac_audit_logs(state, ledger, ctx).map(Some)
        }

        // 3. 구인 광장 (파티·슬롯·메시지·프레즌스·이모트)
        (HttpMethod::Get | HttpMethod::Head, ["plaza", "parties"]) => {
            rbac_and_plaza::handle_list_plaza_parties(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Post, ["plaza", "parties"]) => {
            rbac_and_plaza::handle_create_plaza_party(state, ledger, runtime, req, ctx).map(Some)
        }
        (HttpMethod::Post, ["plaza", "parties", _, "slots", _, "assign"]) => {
            rbac_and_plaza::handle_assign_plaza_slot(
                state,
                ledger,
                runtime,
                req,
                ctx,
                sub_orig.get(2).copied().unwrap_or(""),
                sub_orig.get(4).copied().unwrap_or(""),
            )
            .map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["plaza", "messages"]) => {
            rbac_and_plaza::handle_list_plaza_messages(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Post, ["plaza", "messages"]) => {
            rbac_and_plaza::handle_post_plaza_message(state, ledger, runtime, req, ctx).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["plaza", "presence"]) => {
            rbac_and_plaza::handle_list_plaza_presence(state, ledger).map(Some)
        }
        (HttpMethod::Post, ["plaza", "presence"]) => {
            rbac_and_plaza::handle_upsert_plaza_presence(state, ledger, runtime, req, ctx).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["plaza", "emotes"]) => {
            plaza_cafes::handle_list_plaza_emotes(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Post, ["plaza", "emotes"]) => {
            plaza_cafes::handle_trigger_plaza_emote(state, ledger, runtime, req, ctx).map(Some)
        }

        // 4. 스튜디오 카페
        (HttpMethod::Get | HttpMethod::Head, ["cafes", "posts"]) => {
            plaza_cafes::handle_list_cafe_posts(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Post, ["cafes", _, "posts"]) => plaza_cafes::handle_create_cafe_post(
            state,
            ledger,
            runtime,
            req,
            ctx,
            sub_orig.get(1).copied().unwrap_or(""),
        )
        .map(Some),

        // 5. 모델러·IP·고객지원·스킬 라우터
        (HttpMethod::Post, ["modeler", "compile"]) => {
            academy_and_tools::handle_compile_modeler_cut(req, ctx).map(Some)
        }
        (HttpMethod::Post, ["ip", "evaluate"]) => {
            academy_and_tools::handle_evaluate_ip_readiness(req, ctx).map(Some)
        }
        (HttpMethod::Post, ["support", "triage"]) => {
            academy_and_tools::handle_triage_support(req, ctx).map(Some)
        }
        (HttpMethod::Post, ["skills", "route"]) => {
            academy_and_tools::handle_route_skills(req, ctx).map(Some)
        }

        // 6. 광장 신뢰 배지·인계 팩·프리플라이트·아카데미 합평
        (HttpMethod::Get | HttpMethod::Head, ["plaza", "trust-badges"]) => {
            academy_and_tools::handle_list_trust_badges(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Post, ["plaza", "trust-badges", "record"]) => {
            academy_and_tools::handle_record_verified_handoff(state, ledger, runtime, req, ctx)
                .map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["plaza", "parties", _, "starter-kit"]) => {
            plaza_preflight::handle_get_starter_kit(
                state,
                ledger,
                ctx,
                sub_orig.get(2).copied().unwrap_or(""),
            )
            .map(Some)
        }
        (HttpMethod::Post, ["plaza", "parties", _, "starter-kit"]) => {
            plaza_preflight::handle_save_starter_kit(
                state,
                ledger,
                runtime,
                req,
                ctx,
                sub_orig.get(2).copied().unwrap_or(""),
            )
            .map(Some)
        }
        (HttpMethod::Post, ["plaza", "preflight-check"]) => {
            plaza_preflight::handle_preflight_check(state, ledger, runtime, req, ctx).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["academy", "classrooms"]) => {
            academy_and_tools::handle_list_academy_classrooms(state, ledger, ctx).map(Some)
        }
        (HttpMethod::Post, ["academy", "classrooms"]) => {
            academy_and_tools::handle_create_academy_classroom(state, ledger, runtime, req, ctx)
                .map(Some)
        }
        (HttpMethod::Post, ["academy", "classrooms", _, "submissions"]) => {
            academy_and_tools::handle_submit_classroom_cut(
                state,
                ledger,
                req,
                ctx,
                sub_orig.get(2).copied().unwrap_or(""),
            )
            .map(Some)
        }

        // 7. 납품 권리 확인서·외부 검수 링크·BYOK
        (HttpMethod::Post, ["handoff", "rights-certificate"]) => {
            handoff_and_byok::handle_issue_rights_certificate(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Post, ["handoff", "rights-certificate", "verify"]) => {
            handoff_and_byok::handle_verify_rights_certificate(state, ledger, req).map(Some)
        }
        (HttpMethod::Post, ["handoff", "guest-links"]) => {
            handoff_and_byok::handle_create_guest_link(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Post, ["handoff", "guest-links", "session"]) => {
            handoff_and_byok::handle_get_guest_session(state, ledger, req).map(Some)
        }
        (HttpMethod::Post, ["handoff", "guest-links", "pins"]) => {
            handoff_and_byok::handle_submit_guest_pin(state, ledger, req).map(Some)
        }
        (HttpMethod::Post, ["handoff", "guest-links", "revoke"]) => {
            handoff_and_byok::handle_revoke_guest_link(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["handoff", "byok", _]) => {
            handoff_and_byok::handle_get_byok_policy(
                state,
                ledger,
                ctx,
                sub_orig.get(2).copied().unwrap_or(""),
            )
            .map(Some)
        }
        (HttpMethod::Post, ["handoff", "byok", _]) => {
            handoff_and_byok::handle_configure_byok_policy(
                state,
                ledger,
                req,
                ctx,
                sub_orig.get(2).copied().unwrap_or(""),
            )
            .map(Some)
        }

        _ => Ok(None),
    }
}

/// 단일 인스턴스 인메모리 패리티(BYOK 워크스페이스 소유권 검증만 PG17) 또는 `rust-standalone` WAL 저널 경유.
/// - `rust-pg17-runtime`(또는 PG17 활성 모드)에서는 NestJS `StudioEcosystemService`의 인메모리 `Map`과 동일하게
///   `state.journal.run`을 거치지 않고 프로세스 로컬 `Mutex`만 사용한다(가짜 PG 영속성/임의 DDL 없음).
/// - `rust-standalone`에서는 기존 `state.journal.run` WAL 영속성을 그대로 유지한다.
pub(super) fn with_ledger<R>(
    state: &CoreState,
    ledger: &Mutex<StudioEcosystemLedger>,
    read: bool,
    op: impl FnOnce(&mut StudioEcosystemLedger) -> Result<R, ApiError>,
) -> Result<R, ApiError> {
    if state.config.runtime_mode == crate::config::CoreRuntimeMode::RustPg17Runtime
        || state.config.is_pg17_domain_enabled("studio-ecosystem")
    {
        let mut data = ledger
            .lock()
            .map_err(|_| database_unavailable_503(StudioEcosystemLedger::NAME))?;
        return op(&mut data);
    }
    state.journal.run(state, ledger, read, || {
        let mut data = ledger
            .lock()
            .map_err(|_| database_unavailable_503(StudioEcosystemLedger::NAME))?;
        op(&mut data)
    })
}

pub(super) fn require_actor(ctx: &RequestContext) -> Result<String, ApiError> {
    let actor = ctx
        .auth_user
        .as_ref()
        .map(|u| u.user_id.trim())
        .unwrap_or("");
    if actor.is_empty() || actor.chars().count() > 128 {
        return Err(ApiError::unauthorized(None, "로그인이 필요해요."));
    }
    Ok(actor.to_string())
}

pub(super) fn parse_json_object(req: &HttpRequest) -> Result<Map<String, Value>, ApiError> {
    if req.body.is_empty() {
        return Ok(Map::new());
    }
    let val: Value = serde_json::from_slice(&req.body)
        .map_err(|_| ApiError::bad_request("요청 본문 JSON 형식이 올바르지 않아요."))?;
    match val {
        Value::Object(map) => Ok(map),
        _ => Ok(Map::new()),
    }
}

pub(super) fn bounded_text(
    value: Option<&Value>,
    label: &str,
    max_len: usize,
    required: bool,
) -> Result<String, ApiError> {
    let Some(raw) = value.and_then(Value::as_str) else {
        if required {
            return Err(ApiError::bad_request(&format!("{label} 정보가 필요해요.")));
        }
        return Ok(String::new());
    };
    let trimmed = raw.trim();
    if required && trimmed.is_empty() {
        return Err(ApiError::bad_request(&format!("{label} 정보가 필요해요.")));
    }
    if trimmed.chars().count() > max_len {
        return Err(ApiError::bad_request(&format!(
            "{label}은(는) {max_len}자 이내로 입력해 주세요."
        )));
    }
    Ok(trimmed.to_string())
}

pub(super) fn optional_text(
    value: Option<&Value>,
    label: &str,
    max_len: usize,
) -> Result<String, ApiError> {
    match value {
        None | Some(Value::Null) => Ok(String::new()),
        Some(Value::String(_)) => bounded_text(value, label, max_len, false),
        Some(_) => Err(ApiError::bad_request(&format!("{label} 정보가 필요해요."))),
    }
}

pub(super) fn optional_bool(
    value: Option<&Value>,
    label: &str,
) -> Result<Option<bool>, ApiError> {
    match value {
        None | Some(Value::Null) => Ok(None),
        Some(Value::Bool(b)) => Ok(Some(*b)),
        Some(_) => Err(ApiError::bad_request(&format!("{label} 값을 확인해 주세요."))),
    }
}

pub(super) fn enum_value<'a>(
    value: Option<&'a Value>,
    label: &str,
    allowed: &[&str],
) -> Result<&'a str, ApiError> {
    match value.and_then(Value::as_str) {
        Some(s) if allowed.contains(&s) => Ok(s),
        _ => Err(ApiError::bad_request(&format!("{label} 값을 확인해 주세요."))),
    }
}

pub(super) fn bounded_integer(
    value: Option<&Value>,
    label: &str,
    min: i64,
    max: i64,
) -> Result<i64, ApiError> {
    let Some(num) = value
        .and_then(Value::as_f64)
        .filter(|x| x.is_finite())
    else {
        return Err(ApiError::bad_request(&format!(
            "{label} 값을 숫자로 입력해 주세요."
        )));
    };
    let rounded = num.round();
    if rounded < min as f64 || rounded > max as f64 {
        return Err(ApiError::bad_request(&format!(
            "{label}은(는) {min}~{max} 범위여야 해요."
        )));
    }
    Ok(rounded as i64)
}

pub(super) fn no_store_json(status: u16, value: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, value);
    res.set_header("Cache-Control", CACHE_CONTROL_NO_STORE);
    res
}

pub(super) fn plaza_public_read_json(
    req: &HttpRequest,
    ctx: &RequestContext,
    value: &Value,
) -> HttpResponse {
    let mut res = HttpResponse::json(200, value);
    if ctx.auth_user.is_none() && !has_auth_headers(req) {
        res.set_header("Cache-Control", PUBLIC_PLAZA_CACHE_CONTROL);
    } else {
        res.set_header("Cache-Control", CACHE_CONTROL_PRIVATE_NO_STORE_MAX_AGE_ZERO);
    }
    res.set_header("Vary", "Authorization, Cookie, X-User-Id");
    res
}

pub(super) fn conflict_error(message: &str) -> ApiError {
    ApiError::new(
        409,
        json!({
            "statusCode": 409,
            "error": "Conflict",
            "message": message,
        }),
    )
}

pub(super) fn service_unavailable(message: &str) -> ApiError {
    ApiError::new(
        503,
        json!({
            "statusCode": 503,
            "error": "Service Unavailable",
            "message": message,
        }),
    )
}

pub(super) fn now_iso() -> String {
    format_iso8601_utc(unix_timestamp_ms())
}

pub(super) fn new_id(prefix: &str) -> String {
    format!("{prefix}-{}", random_uuid_v4())
}

pub(super) fn random_hex(num_bytes: usize) -> String {
    match random_bytes(num_bytes) {
        Ok(b) => hex_encode(&b),
        Err(_) => random_uuid_v4().replace('-', "")[..num_bytes * 2].to_string(),
    }
}
